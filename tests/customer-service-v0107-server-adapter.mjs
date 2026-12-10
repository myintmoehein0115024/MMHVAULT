// Draft-only server adapter contract; no HTTP, DB connection, or production auth. Trusted SHA-256 and atomic transaction provided by host.
export function adapterFactory({catalogPin,evidencePin,sourceCommit,hash,transaction,evidenceText}){
 const err=x=>{throw Error(x)},clone=x=>JSON.parse(JSON.stringify(x)),hex=(x,n)=>typeof x==="string"&&new RegExp("^[0-9a-f]{"+n+"}$").test(x);
 // Trusted server configuration: caller cannot supply or replace the evidence manifest.
 const digest=s=>hash(s);
 if(digest(evidenceText)!==evidencePin)err("evidence-digest");
 const evidence=JSON.parse(evidenceText);
 if(evidence.source_commit!==sourceCommit||evidence.catalog_sha256!==catalogPin||evidence.mode!=="draft-only"||evidence.article_count!==24||evidence.anchor_count!==98||evidence.sources.length!==8)err("evidence-policy");
 const ranges=new Map(),fingerprints=new Set(),paths=new Set();
 for(const f of evidence.sources){if(paths.has(f.path)||!hex(f.git_blob,40)||!hex(f.sha256,64)||!Number.isSafeInteger(f.bytes)||f.bytes<1)err("evidence-source");paths.add(f.path);fingerprints.add(f.sha256);for(const r of f.ranges){if(ranges.has(r.id))err("evidence-duplicate");ranges.set(r.id,{...r,path:f.path,blob:f.git_blob,fingerprint:f.sha256})}}
 if(ranges.size!==24)err("evidence-count");
 function batch(raw){
  if(typeof raw!=="string"||raw.length<1||raw.length>200000||digest(raw)!==catalogPin)err("catalog-digest");
  // Exact pinned bytes are the only admitted content; arbitrary JSON cannot be enrolled here.
  const d=JSON.parse(raw);if(d.mode!=="draft-only"||d.schema_version!==1||d.source_commit!==sourceCommit||!Array.isArray(d.articles)||d.articles.length!==24)err("catalog-policy");
  const ids=new Set(),rows=[];
  for(const a of d.articles){const s=a.source,r=ranges.get(a.id);if(ids.has(a.id)||!r||a.state!=="draft"||a.publication_allowed!==false||a.review_required!==true||s.commit!==sourceCommit||s.path!==r.path||s.git_blob!==r.blob||s.line_start!==r.line_start||s.line_end!==r.line_end||s.anchors.length!==r.anchors||Object.keys(a.content).sort().join()!=="en,my,zh"||["en","zh","my"].some(l=>typeof a.content[l].title!=="string"||!a.content[l].title.trim()||typeof a.content[l].answer!=="string"||!a.content[l].answer.trim()))err("article-policy");ids.add(a.id);rows.push({id:a.id,category:a.category,content:clone(a.content),source:clone(s),source_sha256:r.fingerprint,state:"draft",publication_allowed:false,review_required:true})}
  return rows;
 }
 // tx contract: all reads/writes, role resolution, lifecycle locks and audit are in one transaction.
 // In production tx must be implemented by an authorized service with actual DB locks and verified session identity.
 function authorize(tx,session){const s=tx.session(session);if(!s||s.active!==true||s.role!=="admin"||s.aal!==2||s.epoch!==s.actorEpoch||s.expiresAt<=tx.now())err("denied");return s.actor}
 function importDrafts(session,request){
  if(!request||Object.keys(request).sort().join()!=="confirm,expectedRevision,generation,raw"||request.confirm!==true||!Number.isSafeInteger(request.expectedRevision)||request.expectedRevision<0||!Number.isSafeInteger(request.generation)||request.generation<1)err("request");
  return transaction(tx=>{
   const actor=authorize(tx,session),state=tx.state();
   if(state.release!==sourceCommit||state.generation!==request.generation||state.generation!==1)err("source-stale");
   if(state.revision!==request.expectedRevision)err("conflict");
   const rows=batch(request.raw);
   if(rows.some(r=>tx.isRetired(r.source_sha256)))err("source-retired");
   const old=tx.receipt(catalogPin);
   if(old){if(old.generation!==state.generation||old.count!==rows.length)err("receipt-conflict");return {status:"duplicate",revision:state.revision,count:old.count}}
   for(const r of rows)tx.insertDraft({...r,generation:state.generation,author:actor});
   tx.insertReceipt({digest:catalogPin,generation:state.generation,count:rows.length,author:actor});
   tx.advance(state.revision,state.revision+1);
   tx.audit({actor,action:"draft-import",digest:catalogPin,count:rows.length,revision:state.revision+1});
   return {status:"saved-drafts",revision:state.revision+1,count:rows.length};
  });
 }
 return {importDrafts,memberLookup:()=>null};
}
export const PINNED_CONFIG = Object.freeze({
  "catalogPin": "f3538e45a60599ea8b5b8bc4b63bb27b834446f67740a3593d36a94484e7cff7",
  "evidencePin": "ae356fd8251a9d2958d03e4114c21a977cb30a60d61af32292ff8ff9c9e96d30",
  "sourceCommit": "50febe9d891888988039a30d3260ee438db84b0f"
});

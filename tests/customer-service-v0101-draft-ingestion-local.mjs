// V0.10.1 isolated draft import model. No persistence, no runtime integration. The trust boundary is an independent pinned Git read, not the import client. A claimed blob string alone is not cryptographic verification.
function createDraftGate(trustedRaw, trustedBlob){
  // trustedRaw and trustedBlob must come from an independently verified pinned Git read, not the caller's import payload.
  const fail=code=>{throw Error(code)};
  const exact=(o,k)=>o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).sort().join("|")===k.slice().sort().join("|");
  const nonempty=(v,n)=>typeof v==="string"&&v.trim().length>0&&v.length<=n;
  const sha=v=>typeof v==="string"&&/^[0-9a-f]{40}$/.test(v);
  const pinned="50febe9d891888988039a30d3260ee438db84b0f";
  if(trustedBlob!=="c15d5273f830b3baf5c90d69e0ba9698190b02e6")fail("untrusted-blob");
  const paths=new Set(["app.html","business.html","business-legacy.html","business-v2/index.html","register/index.html","login.html","security.html","privacy.html"]);
  function validate(raw){
    if(typeof raw!=="string"||raw.length>200000)fail("size");
    let d;try{d=JSON.parse(raw)}catch{fail("json")}
    if(!exact(d,["schema_version","mode","source_commit","prior_catalog_blob","verification","articles"])||d.schema_version!==1||d.mode!=="draft-only"||d.source_commit!==pinned||!sha(d.prior_catalog_blob)||!nonempty(d.verification,2000)||!Array.isArray(d.articles)||d.articles.length<1||d.articles.length>100)fail("schema");
    const ids=new Set(),sources=new Set();
    for(const a of d.articles){
      if(!exact(a,["id","category","state","publication_allowed","review_required","validation","source","content"])||typeof a.id!=="string"||!/^[a-z][a-z0-9-]{0,79}$/.test(a.id)||!nonempty(a.category,120)||a.state!=="draft"||a.publication_allowed!==false||a.review_required!==true||a.validation!=="source-markup-only")fail("draft-policy");
      if(ids.has(a.id))fail("duplicate-id");ids.add(a.id);
      const s=a.source;
      if(!exact(s,["commit","path","git_blob","line_start","line_end","anchors"])||s.commit!==pinned||!paths.has(s.path)||!sha(s.git_blob)||!Number.isSafeInteger(s.line_start)||!Number.isSafeInteger(s.line_end)||s.line_start<1||s.line_end<s.line_start||s.line_end-s.line_start>1000||!Array.isArray(s.anchors)||s.anchors.length<1||s.anchors.length>20||s.anchors.some(x=>!nonempty(x,500))||new Set(s.anchors).size!==s.anchors.length)fail("source-schema");
      const key=JSON.stringify([s.commit,s.path,s.git_blob,s.line_start,s.line_end,[...s.anchors].sort()]);
      if(sources.has(key))fail("duplicate-source");sources.add(key);
      if(!exact(a.content,["en","zh","my"]))fail("language");
      for(const l of ["en","zh","my"]){const t=a.content[l];if(!exact(t,["title","answer"])||!nonempty(t.title,300)||!nonempty(t.answer,5000))fail("translation")}
    }
    return d;
  }
  const baseline=validate(trustedRaw);
  if(baseline.articles.length!==24||baseline.articles.reduce((n,a)=>n+a.source.anchors.length,0)!==98)fail("baseline");
  let state={revision:0,versions:[]};
  function ingest(raw,expectedRevision,simulateAbort=false){
    if(!Number.isSafeInteger(expectedRevision)||expectedRevision!==state.revision)fail("conflict");
    const d=validate(raw);
    if(raw!==trustedRaw)fail("untrusted-bytes");
    if(state.versions.some(v=>v.raw===raw))return {status:"duplicate",revision:state.revision};
    const next={revision:state.revision+1,versions:[...state.versions,{revision:state.revision+1,raw,source_commit:d.source_commit,article_count:d.articles.length,mode:"draft-only",publication_allowed:false}]};
    if(simulateAbort)fail("abort");
    state=next;return {status:"stored-draft",revision:state.revision};
  }
  return Object.freeze({ingest,snapshot:()=>JSON.parse(JSON.stringify(state))});
}

function regression(createDraftGate,raw,blob){
  const results=[];const t=(name,fn)=>{try{results.push({name,pass:fn()===true})}catch(e){results.push({name,pass:false,error:e.message})}};
  const gate=()=>createDraftGate(raw,blob);
  const rejects=(fn,code)=>{try{fn();return false}catch(e){return e.message===code}};
  const bad=(edit,code)=>{const d=JSON.parse(raw);edit(d);return rejects(()=>gate().ingest(JSON.stringify(d),0),code)};
  t("accept 24 drafts",()=>{const g=gate();return g.ingest(raw,0).status==="stored-draft"&&g.snapshot().versions[0].article_count===24});
  t("no publication",()=>{const g=gate();g.ingest(raw,0);return g.snapshot().versions[0].publication_allowed===false});
  t("duplicate no-op",()=>{const g=gate();g.ingest(raw,0);return g.ingest(raw,1).status==="duplicate"&&g.snapshot().versions.length===1});
  t("stale revision",()=>{const g=gate();g.ingest(raw,0);return rejects(()=>g.ingest(raw,0),"conflict")});
  t("atomic simulated abort",()=>{const g=gate();return rejects(()=>g.ingest(raw,0,true),"abort")&&g.snapshot().revision===0&&g.snapshot().versions.length===0});
  t("retry after abort",()=>{const g=gate();rejects(()=>g.ingest(raw,0,true),"abort");return g.ingest(raw,0).revision===1});
  t("detached snapshot",()=>{const g=gate();g.ingest(raw,0);g.snapshot().versions[0].publication_allowed=true;return g.snapshot().versions[0].publication_allowed===false});
  t("wrong blob",()=>rejects(()=>createDraftGate(raw,"0".repeat(40)),"untrusted-blob"));
  t("publish bypass",()=>bad(d=>d.articles[0].publication_allowed=true,"draft-policy"));
  t("review bypass",()=>bad(d=>d.articles[0].review_required=false,"draft-policy"));
  t("state bypass",()=>bad(d=>d.articles[0].state="published","draft-policy"));
  t("duplicate ID",()=>bad(d=>d.articles.push(d.articles[0]),"duplicate-id"));
  t("duplicate source",()=>bad(d=>d.articles.push({...d.articles[0],id:"other-draft"}),"duplicate-source"));
  t("missing language",()=>bad(d=>delete d.articles[0].content.my,"language"));
  t("empty translation",()=>bad(d=>d.articles[0].content.zh.answer=" ","translation"));
  t("changed answer",()=>bad(d=>d.articles[0].content.en.answer+=" Changed.","untrusted-bytes"));
  t("unknown field",()=>bad(d=>d.articles[0].role="admin","draft-policy"));
  t("wrong source commit",()=>bad(d=>d.source_commit="0".repeat(40),"schema"));
  t("changed source blob",()=>bad(d=>d.articles[0].source.git_blob="0".repeat(40),"untrusted-bytes"));
  t("path traversal",()=>bad(d=>d.articles[0].source.path="../secret","source-schema"));
  t("changed source range",()=>bad(d=>d.articles[0].source.line_end++,"untrusted-bytes"));
  t("changed source anchor",()=>bad(d=>d.articles[0].source.anchors[0]="different-anchor","untrusted-bytes"));
  t("malformed JSON",()=>rejects(()=>gate().ingest("{",0),"json"));
  t("oversized",()=>rejects(()=>gate().ingest(" ".repeat(200001),0),"size"));
  t("invalid revision",()=>rejects(()=>gate().ingest(raw,"0"),"conflict"));
  t("reformatted bytes",()=>rejects(()=>gate().ingest(raw+"\n",0),"untrusted-bytes"));
  t("invalid source range",()=>bad(d=>d.articles[0].source.line_start=0,"source-schema"));
  return results;
}

export { createDraftGate, regression };

// Isolated candidate: native HTTP transport for the existing V0.10.24 operation protocol.
// No hosted handler, credential, DB, token verification implementation, or enabled runtime.
// Only server-owned composition may supply verifyAuthority and dispatch.
// dispatch MUST revalidate live principal/epoch, enforce role/ownership/assignment, quota,
// operation binding and commit atomically. This transport is defense in depth, not that authority.
const obj=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const exact=(x,keys)=>obj(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const id=x=>typeof x==="string"&&/^[a-z][a-z0-9-]{0,63}$/.test(x)&&!["constructor","prototype","__proto__"].includes(x);
const op=x=>typeof x==="string"&&/^op-[a-f0-9]{32}$/.test(x);
const nonce=x=>typeof x==="string"&&/^req-[a-f0-9]{32}$/.test(x);
const grant=x=>typeof x==="string"&&/^grant-[a-f0-9]{64}$/.test(x);
const uint=(x,min=0)=>Number.isSafeInteger(x)&&x>=min;
const str=(x,max)=>typeof x==="string"&&x.trim().length>0&&x.length<=max;
const languages=["zh","en","my"];
const states=["draft","in-review","reviewed"];
const operationStates=["issued","pending","expired","committed","closed","unknown"];
const actions=["create","edit","submit","approve","return"];
const maxBytes=65536, maxResponseBytes=1048576;
const fail=()=>{throw Error("invalid_gateway_result")};
const response=(status,data)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store, private","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","Vary":"Origin, Authorization"}});
const unavailable=()=>response(503,{ok:false,code:"unavailable"});
const denied=()=>response(403,{ok:false,code:"denied"});
const invalid=()=>response(400,{ok:false,code:"invalid"});
function validBody(x){
 return exact(x,languages)&&languages.every(l=>exact(x[l],["title","answer"])&&str(x[l].title,160)&&str(x[l].answer,4000));
}
function mutation(r) {
 if(!obj(r)||!actions.includes(r.action)||!id(r.id)||!op(r.op)||!uint(r.expected,r.action==="create"?0:1)||!uint(r.generation,1)||r.confirm!==true)return false;
 const write=["create","edit"].includes(r.action),review=["approve","return"].includes(r.action);
 const ks=["action","id","op","expected","generation","confirm",...(write?["body"]:[]),...(r.action==="create"?["source","category"]:[]),...(review?["reason"]:[])];
 return exact(r,ks)&&(!write||validBody(r.body))&&(r.action!=="create"||r.expected===0&&id(r.source)&&str(r.category,80))&&(!review||str(r.reason,1000));
}
function validPacket(p) {
 if(!obj(p)||typeof p.kind!=="string")return false;
 switch(p.kind){
  case "view":case "list":return exact(p,["kind"]);
  case "mint":return exact(p,["kind","intent","confirm"])&&p.confirm===true&&typeof p.intent==="string"&&/^intent-[a-f0-9]{32}$/.test(p.intent);
  case "prepare":return exact(p,["kind","grantId","confirm"])&&grant(p.grantId)&&p.confirm===true;
  case "issue":case "cancelTicket":return exact(p,["kind","nonce","confirm"])&&nonce(p.nonce)&&p.confirm===true;
  case "ticketStatus":return exact(p,["kind","nonce"])&&nonce(p.nonce);
  case "status":return exact(p,["kind","op"])&&op(p.op);
  case "close":return exact(p,["kind","op","confirm"])&&op(p.op)&&p.confirm===true;
  case "register":case "request":case "recover":return exact(p,["kind","request"])&&mutation(p.request);
  default:return false; // no publish, retire, delete, member-search or AI routes
 }
}
function checkedPrincipal(a){
 if(!obj(a)||a.verified!==true||a.active!==true||a.aal!==2||!uuid(a.actorId)||!uuid(a.sessionId)||!uint(a.epoch,1)||!["author","reviewer"].includes(a.role))return null;
 if(!Array.isArray(a.reviewScope)||a.reviewScope.length>200||!a.reviewScope.every(id)||new Set(a.reviewScope).size!==a.reviewScope.length)return null;
 return Object.freeze({actorId:a.actorId,sessionId:a.sessionId,epoch:a.epoch,role:a.role,reviewScope:Object.freeze([...a.reviewScope])});
}
function routeAllowed(p,a){
 if(!["register","request","recover"].includes(p.kind))return true;
 const r=p.request,review=["approve","return"].includes(r.action);
 return review?a.role==="reviewer"&&a.reviewScope.includes(r.id):a.role==="author";
}
async function input(request) {
 const sizeHeader=request.headers.get("Content-Length");
 if(sizeHeader!==null&&(!/^\d{1,6}$/.test(sizeHeader)||Number(sizeHeader)>maxBytes))throw Error("length");
 if(!request.body||request.bodyUsed)throw Error("body");
 const reader=request.body.getReader(),chunks=[];let size=0,timer;
 try{
  const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("timeout")),2000)});
  while(true){const item=await Promise.race([reader.read(),deadline]);if(item.done)break;if(!(item.value instanceof Uint8Array))throw Error("body");size+=item.value.byteLength;if(size>maxBytes)throw Error("size");chunks.push(item.value)}
  if(sizeHeader!==null&&Number(sizeHeader)!==size)throw Error("length");
  const bytes=new Uint8Array(size);let n=0;for(const c of chunks){bytes.set(c,n);n+=c.byteLength}
  try{return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes))}finally{bytes.fill(0)}
 }finally{clearTimeout(timer);void reader.cancel().catch(()=>{});reader.releaseLock()}
}
// Only return explicitly reviewed fields, never raw gateway result/identity/session/token/audit.
function projectedVersion(v,a){
 if(!obj(v)||!uint(v.version,1)||!validBody(v.body)||v.generation!==a.generation||v.source!==a.source||v.fingerprint!==a.fingerprint)fail();
 return {version:v.version,body:v.body,generation:v.generation,source:v.source,fingerprint:v.fingerprint};
}
function projectedView(d,p){
 if(!obj(d)||d.actor!==p.actorId||d.role!==p.role||!uint(d.generation,1)||!uint(d.revision)||!Array.isArray(d.articles)||d.articles.length>200)fail();
 const seen=new Set(),articles=[];
 for(const a of d.articles){
  if(!obj(a)||!id(a.id)||seen.has(a.id)||a.publicationAllowed!==false||typeof a.sourceActive!=="boolean"||!uuid(a.author))fail();
  seen.add(a.id);
  // Reject broad server result rather than silently masking a broken ownership/assignment query.
  if(p.role==="author"?a.author!==p.actorId:!p.reviewScope.includes(a.id)||a.author===p.actorId)fail();
  if(!a.sourceActive)continue; // retired source never reaches active draft editor
  if(a.generation!==d.generation||!id(a.source)||!str(a.fingerprint,128)||!str(a.category,80)||!states.includes(a.state)||!uint(a.head,1)||!uint(a.revision,1)||a.head>a.revision||!Array.isArray(a.versions)||!a.versions.length||a.versions.length>100)fail();
  const versions=a.versions.map(v=>projectedVersion(v,a));
  if(new Set(versions.map(v=>v.version)).size!==versions.length||versions.at(-1).version!==a.head||versions.some((v,i)=>v.version!==i+1))fail();
  // Explicitly omit unscoped audit and review reason history; review history read is a separate scoped contract.
  articles.push({id:a.id,category:a.category,source:a.source,fingerprint:a.fingerprint,generation:a.generation,author:a.author,revision:a.revision,head:a.head,state:a.state,sourceActive:true,publicationAllowed:false,versions});
 }
 return {actor:d.actor,role:d.role,generation:d.generation,revision:d.revision,articles,publicationAllowed:false};
}
function projectList(d){
 if(!obj(d)||!Array.isArray(d.pending)||!Array.isArray(d.recent)||d.pending.length>1||d.recent.length>20)fail();
 const pick=(a,allowed)=>{if(!obj(a)||!op(a.op)||!allowed.includes(a.status))fail();return {op:a.op,status:a.status}};
 let ticket=null;if(d.ticket!==null){if(!obj(d.ticket)||!nonce(d.ticket.nonce)||d.ticket.status!=="prepared")fail();ticket={nonce:d.ticket.nonce,status:"prepared"}}
 return {ticket,pending:d.pending.map(a=>pick(a,["issued","pending","expired"])),recent:d.recent.map(a=>pick(a,["committed","closed"]))};
}
function project(k,d,p,a){
 if(!obj(d))fail();
 switch(k){
  case "view":return projectedView(d,a);
  case "list":return projectList(d);
  case "mint":if(!grant(d.grantId)||!["granted","expired"].includes(d.status))fail();return {grantId:d.grantId,status:d.status};
  case "prepare":
   if(d.status==="prepared"&&nonce(d.nonce))return {status:d.status,nonce:d.nonce};
   if(d.status==="pending-exists"&&op(d.op))return {status:d.status,op:d.op};
   if(d.status==="ticket-expired")return {status:d.status};fail();break;
  case "issue":
   if(operationStates.includes(d.status)&&op(d.op))return {status:d.status,op:d.op};
   if(["ticket-expired","pending-exists","cancelled"].includes(d.status))return {status:d.status};fail();break;
  case "ticketStatus":case "cancelTicket":
   if(d.nonce!==p.nonce||![...operationStates,"prepared","ticket-expired","cancelled","pending-exists"].includes(d.status))fail();
   if(d.op!==undefined&&!op(d.op))fail();return {nonce:d.nonce,status:d.status,...(d.op?{op:d.op}:{})};
  case "status":case "close":
   if(d.op!==p.op||!operationStates.includes(d.status))fail();return {op:d.op,status:d.status};
  case "register":
   if(d.op!==p.request.op||!operationStates.includes(d.status))fail();return {op:d.op,status:d.status};
  case "request":case "recover":{
   const r=p.request;
   if(k==="recover"&&d.status==="not-found")return {status:"not-found",op:r.op};
   const wanted=r.action==="submit"?"in-review":r.action==="approve"?"reviewed":"draft";
   if(!(k==="request"?["saved","duplicate"]:["duplicate"]).includes(d.status)||d.id!==r.id||d.revision!==r.expected+1||d.generation!==r.generation||d.state!==wanted||!uint(d.version,1))fail();
   return {status:d.status,op:r.op,id:d.id,revision:d.revision,generation:d.generation,version:d.version,state:d.state,publicationAllowed:false};
  }
  default:fail();
 }
}
const errors=new Set(["invalid","request","request-fields","languages","content","review-reason","source-category","generation-conflict","source-stale","receipt-conflict","revision-conflict","owner-conflict","state-conflict","review-conflict","review-binding","operation-closed","confirmation","epoch-conflict","pending-exists","unregistered","admission-expired","limited","denied","unavailable"]);
export function createKnowledgeHttpBoundary({enabled=false,approvedRuntime=false,reviewedIsolation=false,approvedAdmin=false,origin,verifyAuthority,dispatch}={}){
 const ready=enabled===true&&approvedRuntime===true&&reviewedIsolation===true&&approvedAdmin===true&&typeof origin==="string"&&/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(origin)&&typeof verifyAuthority==="function"&&typeof dispatch==="function";
 return async function handle(request){
  if(!ready)return unavailable();
  if(!(request instanceof Request)||request.url!==origin+"/staff/admin/knowledge")return response(404,{ok:false,code:"not_found"});
  if(request.method!=="POST"||request.headers.get("Origin")!==origin||request.headers.has("Content-Encoding")||!/^application\/json(?:;\s*charset=utf-8)?$/i.test(request.headers.get("Content-Type")||""))return denied();
  const fetchSite=request.headers.get("Sec-Fetch-Site");
  if(fetchSite!==null&&fetchSite!=="same-origin")return denied();
  const auth=request.headers.get("Authorization")||"";
  if(auth.length>8199||!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(auth))return denied();
  let p;try{p=await input(request)}catch{return invalid()}
  if(!validPacket(p))return invalid();
  try{
   const principal=checkedPrincipal(await verifyAuthority(Object.freeze({trustedBoundary:true,accessToken:auth.slice(7)})));
   if(!principal||!routeAllowed(p,principal))return denied();
   // No browser identity, secret or token forwarded. Gateway must use its own live authority recheck.
   const result=await dispatch(Object.freeze({principal,packet:p}));
   if(result?.ok===false){
    const code=errors.has(result.code)?result.code:"unavailable";
    return response(code==="denied"?403:code==="limited"?429:code==="unavailable"?503:409,{ok:false,code});
   }
   if(result?.ok!==true)return unavailable();
   const data=project(p.kind,result.data,p,principal);
   if(new TextEncoder().encode(JSON.stringify(data)).byteLength>maxResponseBytes)return unavailable();
   return response(200,{ok:true,data});
  }catch{return unavailable()} // unknown outcome, never fabricate receipt or retry
 };
}
export {validPacket};

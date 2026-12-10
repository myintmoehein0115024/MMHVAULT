// V0.10.9 offline-only transactional host and draft service. No network, live auth, or persistent database.
function createFixtureHost(serialized){
 const copy=x=>JSON.parse(JSON.stringify(x));
 let db=serialized?JSON.parse(serialized):{generation:1,release:"demo-release",revision:0,sources:{guide:{fingerprint:"demo-source-1",retired:false}},articles:{},receipts:{},audit:[],actors:{author:{role:"author",epoch:1,active:true},reviewer:{role:"reviewer",epoch:1,active:true},member:{role:"member",epoch:1,active:true},other:{role:"author",epoch:1,active:true}},sessions:{author:{actor:"author",epoch:1,aal:2,active:true,expires:999999},reviewer:{actor:"reviewer",epoch:1,aal:2,active:true,expires:999999},member:{actor:"member",epoch:1,aal:2,active:true,expires:999999},other:{actor:"other",epoch:1,aal:2,active:true,expires:999999},low:{actor:"author",epoch:1,aal:1,active:true,expires:999999},expired:{actor:"author",epoch:1,aal:2,active:true,expires:0}}};
 let fail=false,busy=false,now=100;
 return {transaction(fn){if(busy)throw Error("busy");busy=true;try{const next=copy(db);const result=fn(next,now);if(fail){fail=false;throw Error("simulated-storage-failure")}db=next;return copy(result)}finally{busy=false}},snapshot(){return JSON.stringify(db)},failNext(){fail=true},setNow(n){now=n},revoke(id){db.sessions[id].active=false},retire(id){db.sources[id].retired=true;db.revision++},advance(){db.generation++;db.revision++}};
}

function createDraftService(host){
 const copy=x=>JSON.parse(JSON.stringify(x)),fail=s=>{throw Error(s)},safeId=x=>typeof x==="string"&&/^[a-z][a-z0-9-]{0,63}$/.test(x)&&!["constructor","prototype","__proto__"].includes(x),own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k),exact=(o,ks)=>o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).sort().join(",")===ks.slice().sort().join(",");
 const keys=["en","zh","my"],validText=(s,n)=>typeof s==="string"&&s.trim().length>0&&s.length<=n;
 function identity(db,sid,now,roles){const s=typeof sid==="string"&&own(db.sessions,sid)?db.sessions[sid]:null;const a=s&&own(db.actors,s.actor)?db.actors[s.actor]:null;if(!s||!a||s.active!==true||a.active!==true||s.aal!==2||s.epoch!==a.epoch||s.expires<=now||!roles.includes(a.role))fail("denied");return {id:s.actor,role:a.role}}
 function body(input){if(!exact(input,keys))fail("languages");const result={};for(const k of keys){const x=input[k];if(!exact(x,["title","answer"])||!validText(x.title,200)||!validText(x.answer,4000))fail("content");result[k]={title:x.title.trim(),answer:x.answer.trim()}}return result}
 function activeSource(db,a){const s=own(db.sources,a.source)?db.sources[a.source]:null;if(!s||s.retired||a.generation!==db.generation||a.release!==db.release||a.fingerprint!==s.fingerprint)fail("source-stale");return s}
 function request(sid,r,recoverOnly=false){
  if(!r||!["create","edit","submit","approve","return"].includes(r.action)||!safeId(r.id)||!safeId(r.op)||!Number.isSafeInteger(r.expected)||r.expected<0||!Number.isSafeInteger(r.generation)||r.generation<1||r.confirm!==true)fail("request");
  const writes=r.action==="create"||r.action==="edit",fields=["action","id","op","expected","generation","confirm",...(writes?["body"]:[]),...(r.action==="create"?["source","category"]:[]),...(["approve","return"].includes(r.action)?["reason"]:[])];
  if(!exact(r,fields))fail("request-fields");
  const b=writes?body(r.body):null;
  if(["approve","return"].includes(r.action)&&!validText(r.reason,1000))fail("review-reason");
  if(r.action==="create"&&(!safeId(r.source)||!validText(r.category,80)))fail("source-category");
  const canonical=JSON.stringify([r.action,r.id,r.expected,r.generation,b,r.source??null,r.category??null,r.reason?.trim()??null]);
  return host.transaction((db,now)=>{
   const actor=identity(db,sid,now,["approve","return"].includes(r.action)?["reviewer"]:["author"]);
   if(db.generation!==r.generation)fail("generation-conflict");
   let a=own(db.articles,r.id)?db.articles[r.id]:null;
   if(a)activeSource(db,a);
   const receiptKey=actor.id+":"+r.op;
   if(own(db.receipts,receiptKey)){const old=db.receipts[receiptKey];if(old.request!==canonical)fail("receipt-conflict");return {...old.result,status:"duplicate"}}
   if(recoverOnly)return {status:"not-found"};
   if(r.action==="create"){
    if(a||r.expected!==0)fail("revision-conflict");
    const s=own(db.sources,r.source)?db.sources[r.source]:null;if(!s||s.retired)fail("source-stale");
    a={id:r.id,category:r.category.trim(),source:r.source,fingerprint:s.fingerprint,release:db.release,generation:db.generation,author:actor.id,revision:0,head:0,state:"draft",versions:[],submissions:[],decisions:[],review:null,publicationAllowed:false};
    db.articles[a.id]=a;
   }else{
    if(!a||a.revision!==r.expected)fail("revision-conflict");
    if(writes||r.action==="submit"){if(a.author!==actor.id)fail("owner-conflict");if(a.state!=="draft")fail("state-conflict")}
    else if(a.state!=="in-review"||a.author===actor.id)fail("review-conflict");
   }
   if(writes){a.head++;a.versions.push({version:a.head,body:b,author:actor.id,source:a.source,fingerprint:a.fingerprint,generation:a.generation});a.state="draft";a.review=null}
   if(r.action==="submit"){a.submissions.push({round:a.submissions.length+1,version:a.head,revision:a.revision+1,author:actor.id,fingerprint:a.fingerprint,generation:a.generation});a.state="in-review";a.review=null}
   if(["approve","return"].includes(r.action)){const sub=a.submissions.at(-1);if(!sub||sub.version!==a.head||sub.revision!==a.revision||sub.fingerprint!==a.fingerprint||sub.generation!==a.generation||a.decisions.some(d=>d.round===sub.round))fail("review-binding");a.review={reviewer:actor.id,version:a.head,outcome:r.action==="approve"?"approved":"returned",round:sub.round,submissionRevision:sub.revision,decisionRevision:a.revision+1,reason:r.reason.trim(),fingerprint:sub.fingerprint,generation:sub.generation};a.decisions.push(copy(a.review));a.state=r.action==="approve"?"reviewed":"draft"}
   a.revision++;db.revision++;const result={status:"saved",id:a.id,revision:a.revision,version:a.head,state:a.state,generation:a.generation};
   db.receipts[receiptKey]={request:canonical,result};db.audit.push({seq:db.revision,actor:actor.id,action:r.action,id:a.id,revision:a.revision,version:a.head,op:r.op});return result;
  })
 }
 function view(sid){return host.transaction((db,now)=>{const actor=identity(db,sid,now,["author","reviewer"]);return {actor:actor.id,role:actor.role,generation:db.generation,revision:db.revision,articles:Object.values(db.articles).map(a=>({...copy(a),sourceActive:!!db.sources[a.source]&&!db.sources[a.source].retired&&a.generation===db.generation&&a.release===db.release&&a.fingerprint===db.sources[a.source].fingerprint})),sources:Object.entries(db.sources).map(([id,s])=>({id,retired:s.retired})),audit:db.audit.map(x=>copy(x))}})}
 return {request:(sid,r)=>request(sid,r,false),recover:(sid,r)=>request(sid,r,true),view,memberLookup:()=>null};
}



function createServer(service,resolveSession){
 const known=new Set(["request","recover","view"]),copy=x=>JSON.parse(JSON.stringify(x)),denied=()=>({ok:false,code:"denied"});
 const safe=new Set(["request","request-fields","languages","content","review-reason","source-category","generation-conflict","source-stale","receipt-conflict","revision-conflict","owner-conflict","state-conflict","review-conflict","review-binding"]);
 return {handle(context,packet){
  // resolveSession represents trusted server authentication middleware, never a client header/body claim.
  const sid=resolveSession(context);if(typeof sid!=="string"||!sid)return denied();
  try{if(!packet||typeof packet!=="object"||Array.isArray(packet)||!known.has(packet.kind))return {ok:false,code:"invalid"};
   const keys=Object.keys(packet).sort().join(",");if(keys!==(packet.kind==="view"?"kind":"kind,request"))return {ok:false,code:"invalid"};
   const v=packet.kind==="view"?service.view(sid):service[packet.kind](sid,copy(packet.request));return {ok:true,data:v};
  }catch(e){return e.message==="denied"?denied():{ok:false,code:safe.has(e.message)?e.message:"unavailable"}}
 }};
}

function createAsyncClient(send,makeOp){
 const copy=x=>JSON.parse(JSON.stringify(x));let epoch=0,scope=null,token=0,active=null,uncertain=null,view=null,notice="",selected=null;
 function clear(){epoch++;token++;scope=null;active=null;uncertain=null;view=null;selected=null;notice="";}
 function establish(trustedScope){clear();if(typeof trustedScope==="string"&&trustedScope)scope=trustedScope}
 function invalidate(){clear();notice="session-ended"}
 function select(id){if(!scope||active||uncertain)return false;selected=id;token++;return true}
 function matches(g,t,s){return epoch===g&&token===t&&scope===s&&!!scope}
 async function load(){if(!scope||active||uncertain)return {status:"blocked"};const g=epoch,t=++token,s=scope;active={kind:"view"};try{const res=await send(s,{kind:"view"});if(!matches(g,t,s))return {status:"discarded"};if(res?.ok===false&&res.code==="denied"){invalidate();return {status:"denied"}}if(!res?.ok||!res.data||!Array.isArray(res.data.articles)){view=null;notice="unavailable";return {status:"unavailable"}}view=copy(res.data);return {status:"loaded"}}catch{if(!matches(g,t,s))return {status:"discarded"};view=null;notice="unavailable";return {status:"unavailable"}}finally{if(matches(g,t,s))active=null}}
 function validResult(v,p){return v&&["saved","duplicate"].includes(v.status)&&v.id===p.id&&v.generation===p.generation&&v.revision===p.expected+1&&Number.isSafeInteger(v.version)&&v.version>0&&["draft","in-review","reviewed"].includes(v.state)}
 async function run(kind,p){const g=epoch,t=++token,s=scope;active={kind};try{const res=await send(s,{kind,request:copy(p)});if(!matches(g,t,s))return {status:"discarded"};if(res?.ok===false&&res.code==="denied"){invalidate();return {status:"denied"}}if(res?.ok&&validResult(res.data,p)){uncertain=null;view=null;notice="refresh-required";return {status:res.data.status,result:copy(res.data)}}if(kind==="recover"&&res?.ok&&res.data?.status==="not-found"){notice="receipt-not-found";return {status:"not-found"}}if(kind==="request"&&res?.ok===false&&["revision-conflict","generation-conflict","source-stale","receipt-conflict","owner-conflict","state-conflict","review-conflict","review-binding","request","request-fields","languages","content","review-reason","source-category","invalid"].includes(res.code)){uncertain=null;view=null;notice=res.code;return {status:res.code}}uncertain=p;view=null;notice="outcome-unknown";return {status:"unknown"}}catch{if(!matches(g,t,s))return {status:"discarded"};uncertain=p;view=null;notice="outcome-unknown";return {status:"unknown"}}finally{if(matches(g,t,s))active=null}}
 function save(input){if(!scope||active||uncertain||!view||!input||input.id!==selected||input.generation!==view.generation||Object.prototype.hasOwnProperty.call(input,"op"))return Promise.resolve({status:"blocked"});const a=view.articles.find(x=>x.id===selected);if(input.expected!==(a?.revision??0))return Promise.resolve({status:"local-conflict"});const p={...copy(input),op:makeOp()};return run("request",p)}
 function recover(){if(!scope||active||!uncertain)return Promise.resolve({status:"blocked"});return run("recover",uncertain)}
 function state(){return copy({signedIn:!!scope,active:active?.kind??null,uncertain:!!uncertain,view,selected,notice})}
 return {establish,invalidate,select,load,save,recover,state};
}

async function regression1012(coreFactory,serviceFactory,serverFactory,clientFactory){
 const h=coreFactory(),svc=serviceFactory(h),contexts=new Map([["A","author"],["B","reviewer"],["C","other"],["M","member"]]),server=serverFactory(svc,c=>contexts.get(c)),pending=[],pass=[],fail=[];
 let seq=0;const client=clientFactory((scope,packet)=>new Promise((resolve,reject)=>pending.push({scope,packet,resolve,reject})),()=>`op-${++seq}`);
 const b={en:{title:"Demo",answer:"First"},zh:{title:"测试",answer:"模拟"},my:{title:"စမ်းသပ်",answer:"စမ်းသပ်ချက်"}},req=(action,id,expected,extra={})=>({action,id,expected,generation:1,confirm:true,...extra});
 const check=(name,cond)=>{if(cond)pass.push(name);else fail.push(name)},respond=(mode="normal")=>{const p=pending.shift();if(!p)throw Error("no pending");if(mode==="drop-before"){p.reject(Error("network"));return}const res=server.handle(p.scope,p.packet);if(mode==="drop-after")p.reject(Error("network"));else p.resolve(res);return res},load=async()=>{const p=client.load();respond();return await p},save=async(x,mode)=>{const p=client.save(x);respond(mode);return await p};
 check("untrusted context denied",server.handle({sid:"author"},{kind:"view"}).code==="denied");
 check("injected session rejected",server.handle("A",{kind:"view",sid:"reviewer"}).code==="invalid");
 check("member view denied",server.handle("M",{kind:"view"}).code==="denied");
 check("unknown endpoint denied",server.handle("A",{kind:"publish"}).code==="invalid");
 client.establish("A");check("author load",(await load()).status==="loaded");check("select draft",client.select("demo"));
 const create=req("create","demo",0,{body:b,source:"guide",category:"General"});
 const p=client.save(create);check("single flight",(await client.save(create)).status==="blocked"&&pending.length===1);check("selection blocked while saving",!client.select("other"));
 respond("drop-after");check("lost committed response",(await p).status==="unknown"&&client.state().uncertain&&client.state().view===null);
 check("new write blocked after uncertainty",(await client.save(create)).status==="blocked");check("load blocked after uncertainty",(await client.load()).status==="blocked");
 const recovery=client.recover();check("read-only recovery endpoint",pending[0].packet.kind==="recover"&&pending[0].packet.request.op==="op-1");respond();const rr=await recovery;check("committed receipt recovered",rr.status==="duplicate"&&rr.result.revision===1&&!client.state().uncertain);
 check("no duplicate audit",svc.view("author").audit.length===1);check("refresh required before mutation",(await client.save(create)).status==="blocked");
 await load();check("loaded committed version",client.state().view.articles[0].revision===1);check("stale local revision",(await client.save(req("edit","demo",0,{body:b}))).status==="local-conflict");
 const edit=req("edit","demo",1,{body:{...b,en:{title:"Demo",answer:"Second"}}});
 check("lost before server",(await save(edit,"drop-before")).status==="unknown");const lookup=client.recover();respond();check("missing receipt stays uncertain",(await lookup).status==="not-found"&&client.state().uncertain);check("lookup creates no writes",svc.view("author").audit.length===1);
 client.invalidate();check("invalidate clears all state",!client.state().signedIn&&!client.state().uncertain&&client.state().selected===null&&client.state().view===null);
 client.establish("A");await load();client.select("demo");const old=client.load();client.establish("B");const fresh=client.load();respond();check("old role load discarded",(await old).status==="discarded"&&client.state().active==="view");respond();check("new role load preserved",(await fresh).status==="loaded"&&client.state().view.role==="reviewer");
 client.establish("A");await load();client.select("demo");const late=client.save(edit);const lateRes=server.handle(pending[0].scope,pending[0].packet);check("old request can commit before signout",lateRes.ok&&lateRes.data.revision===2);client.invalidate();pending.shift().resolve(lateRes);check("late commit response discarded",(await late).status==="discarded"&&client.state().view===null&&!client.state().signedIn);
 client.establish("A");await load();client.select("demo");check("refresh sees latest revision",client.state().view.articles[0].revision===2);
 const stale=req("edit","demo",2,{body:b});const competing=client.save(stale);const other=server.handle("A",{kind:"request",request:{...stale,op:"external-change"}});check("competing save committed",other.ok&&other.data.revision===3);respond();check("server conflict clears stale snapshot",(await competing).status==="revision-conflict"&&client.state().view===null);
 await load();client.select("demo");const invalid=client.save(req("edit","demo",3,{body:b}));pending.shift().resolve({ok:true,data:{status:"saved",id:"wrong",revision:4,generation:1,version:4,state:"draft"}});check("wrong receipt rejected",(await invalid).status==="unknown"&&client.state().uncertain);
 client.invalidate();client.establish("A");await load();client.select("demo");const denied=client.save(req("edit","demo",3,{body:b}));h.revoke("author");respond();check("server revoked session forces clear",(await denied).status==="denied"&&!client.state().signedIn&&client.state().view===null);
 client.establish("B");await load();const expired=client.load();h.setNow(999999);respond();check("server expiry forces clear",(await expired).status==="denied"&&!client.state().signedIn);
 h.setNow(100);const rec=server.handle("C",{kind:"recover",request:{...create,op:"op-1"}});check("other actor receipt invisible",rec.ok&&rec.data.status==="not-found");check("other actor cannot recover by supplying role",server.handle("C",{kind:"recover",request:{...create,op:"op-1",actor:"author"}}).code==="request-fields");
 check("recovery does not mutate",svc.view("reviewer").audit.length===3);
 h.retire("guide");check("retired receipt denied",server.handle("C",{kind:"recover",request:{...create,op:"op-1"}}).code==="source-stale");
 return {passed:pass.length,pass,fail};
}
export {createFixtureHost,createDraftService,createServer,createAsyncClient,regression1012};

// V0.10.9 offline-only transactional host and draft service. No network, live auth, or persistent database.
function createFixtureHost(serialized){
 const copy=x=>JSON.parse(JSON.stringify(x));
 let db=serialized?JSON.parse(serialized):{generation:1,release:"demo-release",revision:0,sources:{guide:{fingerprint:"demo-source-1",retired:false}},articles:{},receipts:{},closed:{},audit:[],actors:{author:{role:"author",epoch:1,active:true},reviewer:{role:"reviewer",epoch:1,active:true},member:{role:"member",epoch:1,active:true},other:{role:"author",epoch:1,active:true}},sessions:{author:{actor:"author",epoch:1,aal:2,active:true,expires:999999},reviewer:{actor:"reviewer",epoch:1,aal:2,active:true,expires:999999},member:{actor:"member",epoch:1,aal:2,active:true,expires:999999},other:{actor:"other",epoch:1,aal:2,active:true,expires:999999},low:{actor:"author",epoch:1,aal:1,active:true,expires:999999},expired:{actor:"author",epoch:1,aal:2,active:true,expires:0}}};
 if(!db.closed)db.closed={};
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
   const receiptKey=actor.id+":"+r.op;
   if(own(db.closed,receiptKey))fail("operation-closed");
   if(db.generation!==r.generation)fail("generation-conflict");
   let a=own(db.articles,r.id)?db.articles[r.id]:null;
   if(a)activeSource(db,a);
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
 function operation(sid,op,close=false){
  if(!safeId(op))fail("request");
  return host.transaction((db,now)=>{
   const actor=identity(db,sid,now,["author","reviewer"]),key=actor.id+":"+op;
   if(own(db.receipts,key))return {status:"committed",op};
   if(own(db.closed,key))return {status:"closed",op};
   if(!close)return {status:"unknown",op};
   // Atomic terminal fence under the same transaction lock as mutations.
   db.closed[key]={actor:actor.id,op,closedAt:now};
   return {status:"closed",op};
  });
 }
 return {request:(sid,r)=>request(sid,r,false),recover:(sid,r)=>request(sid,r,true),view,status:(sid,op)=>operation(sid,op),close:(sid,op,confirm)=>{if(confirm!==true)fail("confirmation");return operation(sid,op,true)},memberLookup:()=>null};
}




function createOperationServer(service,resolve){
 const allowed=new Set(["request","recover","view","status","close"]),known=new Set(["request","request-fields","languages","content","review-reason","source-category","generation-conflict","source-stale","receipt-conflict","revision-conflict","owner-conflict","state-conflict","review-conflict","review-binding","operation-closed","confirmation"]);
 return {handle(context,p){try{
  const sid=resolve(context);if(typeof sid!=="string"||!sid)return {ok:false,code:"denied"};
  if(!p||typeof p!=="object"||Array.isArray(p)||!allowed.has(p.kind))return {ok:false,code:"invalid"};
  const key=Object.keys(p).sort().join(","),want={view:"kind",request:"kind,request",recover:"kind,request",status:"kind,op",close:"confirm,kind,op"}[p.kind];if(key!==want)return {ok:false,code:"invalid"};
  const data=p.kind==="view"?service.view(sid):p.kind==="status"?service.status(sid,p.op):p.kind==="close"?service.close(sid,p.op,p.confirm):service[p.kind](sid,JSON.parse(JSON.stringify(p.request)));
  return {ok:true,data};
 }catch(e){return {ok:false,code:e.message==="denied"?"denied":known.has(e.message)?e.message:"unavailable"}}}};
}

function createReconciliationClient(send){
 let epoch=0,scope=null,pending=null,busy=false;
 function invalidate(){epoch++;scope=null;pending=null;busy=false}
 function establish(s){invalidate();if(typeof s==="string"&&s)scope=s}
 function track(op){if(!scope||pending||busy||typeof op!=="string"||!/^[a-z][a-z0-9-]{0,63}$/.test(op))return false;pending=op;return true}
 async function resolve(kind,confirm){
  if(!scope||!pending||busy||kind==="close"&&confirm!==true)return {status:"blocked"};
  const g=epoch,s=scope,op=pending;busy=true;
  try{const response=await send(s,kind==="close"?{kind,op,confirm:true}:{kind,op});if(g!==epoch||s!==scope||op!==pending)return {status:"discarded"};
   if(response?.ok===false&&response.code==="denied"){invalidate();return {status:"denied"}}
   const data=response?.data;if(response?.ok!==true||data?.op!==op||!["committed","closed","unknown"].includes(data.status))return {status:"unknown"};
   if(data.status==="committed"||data.status==="closed"){pending=null;return {status:data.status,refreshRequired:true}}
   return {status:"unknown"};
  }catch{return {status:g===epoch&&s===scope?"unknown":"discarded"}}finally{if(g===epoch&&s===scope)busy=false}
 }
 return {establish,invalidate,track,status:()=>resolve("status"),close:c=>resolve("close",c),state:()=>({signedIn:!!scope,pending:!!pending,busy})};
}

async function regression1013(hostFactory,serviceFactory,serverFactory,clientFactory){
 let h=hostFactory(),svc=serviceFactory(h);const ctx=new Map([["A","author"],["B","other"],["R","reviewer"],["M","member"]]),server=()=>serverFactory(svc,c=>ctx.get(c));let api=server();const pass=[],fail=[];const check=(n,b)=>{(b?pass:fail).push(n)},send=(s,p)=>api.handle(s,p),op=(kind,id,extra={})=>({kind,op:id,...extra});
 const b={en:{title:"Demo",answer:"First"},zh:{title:"测试",answer:"模拟"},my:{title:"စမ်းသပ်",answer:"စမ်းသပ်ချက်"}},request=(id,key,action="create",expected=0,extra={})=>({kind:"request",request:{id,op:key,action,expected,generation:1,confirm:true,...(action==="create"?{source:"guide",category:"Demo",body:b}:{}),...extra}});
 const state=()=>JSON.parse(h.snapshot()),out=(s,p)=>send(s,p).data?.status,err=(s,p)=>send(s,p).code;
 check("missing receipt unknown",out("A",op("status","late"))==="unknown");check("status leaves database unchanged",Object.keys(state().closed).length===0&&state().audit.length===0);
 check("missing close confirmation denied",err("A",op("close","late",{confirm:false}))==="confirmation");check("member cannot close",err("M",op("close","late",{confirm:true}))==="denied");check("client actor injection denied",err("A",op("status","late",{actor:"other"}))==="invalid");check("bad ID denied",err("A",op("status","constructor"))==="request");
 const snap=h.snapshot();h.failNext();check("fence failure rolled back",err("A",op("close","late",{confirm:true}))==="unavailable"&&h.snapshot()===snap);
 check("close missing operation",out("A",op("close","late",{confirm:true}))==="closed");check("close idempotent",out("A",op("close","late",{confirm:true}))==="closed"&&Object.keys(state().closed).length===1);
 check("delayed write after close blocked",err("A",request("demo","late"))==="operation-closed");check("fenced write no audit",state().audit.length===0);
 check("different actor sees unknown",out("B",op("status","late"))==="unknown");check("different actor can use own op",out("B",request("other-demo","late"))==="saved");check("actor scopes separate",out("A",op("status","late"))==="closed"&&out("B",op("status","late"))==="committed");
 check("write wins before close",out("A",request("demo","first"))==="saved");check("close committed returns committed",out("A",op("close","first",{confirm:true}))==="committed");check("committed never fenced",!state().closed["author:first"]);
 check("status minimal payload",JSON.stringify(send("A",op("status","first")).data)===JSON.stringify({status:"committed",op:"first"}));
 check("exact read receipt",out("A",{...request("demo","first"),kind:"recover"})==="duplicate");
 check("modified receipt blocked",err("A",{...request("demo","first","create",0,{category:"Changed"}),kind:"recover"})==="receipt-conflict");
 check("new write after closed uses different op",out("A",request("demo","second","edit",1,{body:b}))==="saved");
 check("stale revision still denied",err("A",request("demo","stale","edit",1,{body:b}))==="revision-conflict");
 const before=h.snapshot();check("unknown status read only",out("A",op("status","unused"))==="unknown"&&h.snapshot()===before);
 h=hostFactory(h.snapshot());svc=serviceFactory(h);api=server();check("restart retains terminal fence",out("A",op("status","late"))==="closed"&&err("A",request("demo","late"))==="operation-closed");check("restart retains committed receipt",out("A",op("status","second"))==="committed");
 const queue=[],client=clientFactory((s,p)=>new Promise((resolve,reject)=>queue.push({s,p,resolve,reject}))),deliver=()=>{const x=queue.shift();x.resolve(send(x.s,x.p))};
 client.establish("A");check("track uncertain op",client.track("never"));const query=client.status();check("single flight reconciliation",(await client.close(true)).status==="blocked");deliver();check("unknown keeps pending",(await query).status==="unknown"&&client.state().pending);check("close requires explicit confirmation",(await client.close(false)).status==="blocked");const close=client.close(true);deliver();check("terminal close permits refresh",(await close).status==="closed"&&!client.state().pending);check("late original write remains fenced",err("A",request("new-demo","never"))==="operation-closed");
 client.track("first");const committed=client.status();deliver();check("committed status permits refresh",(await committed).status==="committed"&&!client.state().pending);
 client.track("late");const dropped=client.status();queue.shift().reject(Error("transport"));check("transport loss stays pending",(await dropped).status==="unknown"&&client.state().pending);
 const wrong=client.status();queue.shift().resolve({ok:true,data:{status:"closed",op:"different"}});check("wrong status rejected",(await wrong).status==="unknown"&&client.state().pending);
 const obsolete=client.status();client.establish("R");deliver();check("old status discarded",(await obsolete).status==="discarded"&&!client.state().pending);
 h.retire("guide");check("retired exact receipt denied",err("A",{...request("demo","first"),kind:"recover"})==="source-stale");check("minimal committed status survives retirement",out("A",op("status","first"))==="committed");h.advance();check("minimal terminal status survives generation",out("A",op("status","late"))==="closed");
 client.establish("A");client.track("first");const revoked=client.status();h.revoke("author");deliver();check("revoked session clears client",(await revoked).status==="denied"&&!client.state().signedIn&&!client.state().pending);check("member status denied",err("M",op("status","first"))==="denied");check("no extra knowledge writes",state().audit.length===3);
 return {passed:pass.length,pass,fail};
}
export {createFixtureHost,createDraftService,createOperationServer,createReconciliationClient,regression1013};

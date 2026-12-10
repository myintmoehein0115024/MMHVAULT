// V0.10.9 offline-only transactional host and draft service. No network, live auth, or persistent database.
function createFixtureHost(serialized){
 const copy=x=>JSON.parse(JSON.stringify(x));
 let db=serialized?JSON.parse(serialized):{generation:1,release:"demo-release",revision:0,sources:{guide:{fingerprint:"demo-source-1",retired:false}},articles:{},receipts:{},closed:{},audit:[],actors:{author:{role:"author",epoch:1,active:true},reviewer:{role:"reviewer",epoch:1,active:true},member:{role:"member",epoch:1,active:true},other:{role:"author",epoch:1,active:true}},sessions:{author:{actor:"author",epoch:1,aal:2,active:true,expires:999999},reviewer:{actor:"reviewer",epoch:1,aal:2,active:true,expires:999999},member:{actor:"member",epoch:1,aal:2,active:true,expires:999999},other:{actor:"other",epoch:1,aal:2,active:true,expires:999999},low:{actor:"author",epoch:1,aal:1,active:true,expires:999999},expired:{actor:"author",epoch:1,aal:2,active:true,expires:0}}};
 if(!db.closed)db.closed={};
 if(!db.admissions)db.admissions={};
 if(!db.sessions.author2)db.sessions.author2={...db.sessions.author};
 if(!db.sessions.reviewer2)db.sessions.reviewer2={...db.sessions.reviewer};
 let fail=false,busy=false,now=100;
 return {transaction(fn){if(busy)throw Error("busy");busy=true;try{const next=copy(db);const result=fn(next,now);if(fail){fail=false;throw Error("simulated-storage-failure")}db=next;return copy(result)}finally{busy=false}},snapshot(){return JSON.stringify(db)},failNext(){fail=true},setNow(n){now=n},revoke(id){db.sessions[id].active=false},retire(id){db.sources[id].retired=true;db.revision++},advance(){db.generation++;db.revision++}};
}

function createDraftService(host,digest){
 const copy=x=>JSON.parse(JSON.stringify(x)),fail=s=>{throw Error(s)},safeId=x=>typeof x==="string"&&/^[a-z][a-z0-9-]{0,63}$/.test(x)&&!["constructor","prototype","__proto__"].includes(x),own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k),exact=(o,ks)=>o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).sort().join(",")===ks.slice().sort().join(",");
 const keys=["en","zh","my"],validText=(s,n)=>typeof s==="string"&&s.trim().length>0&&s.length<=n;
 function identity(db,sid,now,roles){const s=typeof sid==="string"&&own(db.sessions,sid)?db.sessions[sid]:null;const a=s&&own(db.actors,s.actor)?db.actors[s.actor]:null;if(!s||!a||s.active!==true||a.active!==true||s.aal!==2||s.epoch!==a.epoch||s.expires<=now||!roles.includes(a.role))fail("denied");return {id:s.actor,role:a.role,epoch:a.epoch}}
 function body(input){if(!exact(input,keys))fail("languages");const result={};for(const k of keys){const x=input[k];if(!exact(x,["title","answer"])||!validText(x.title,200)||!validText(x.answer,4000))fail("content");result[k]={title:x.title.trim(),answer:x.answer.trim()}}return result}
 function activeSource(db,a){const s=own(db.sources,a.source)?db.sources[a.source]:null;if(!s||s.retired||a.generation!==db.generation||a.release!==db.release||a.fingerprint!==s.fingerprint)fail("source-stale");return s}
 function request(sid,r,recoverOnly=false,registerOnly=false){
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
   const binding=digest(canonical),ad=db.admissions[receiptKey];
   if(typeof binding!=="string"||!/^[a-f0-9]{64}$/.test(binding))fail("request");
   if(registerOnly){
    if(own(db.closed,receiptKey))return {op:r.op,status:"closed"};
    if(ad){if(ad.binding!==binding)fail("receipt-conflict");if(ad.epoch!==actor.epoch)fail("epoch-conflict");return {op:r.op,status:ad.state==="pending"&&ad.deadline<=now?"expired":ad.state}}
    if(db.generation!==r.generation)fail("generation-conflict");
    if(Object.values(db.admissions).some(x=>x.actor===actor.id&&x.state==="pending"))fail("pending-exists");
    db.admissions[receiptKey]={actor:actor.id,epoch:actor.epoch,op:r.op,binding,state:"pending",deadline:now+60};
    return {op:r.op,status:"pending"};
   }
   if(own(db.closed,receiptKey))fail("operation-closed");
   if(!ad){if(recoverOnly)return {status:"not-found"};fail("unregistered")}
   if(ad.epoch!==actor.epoch)fail("epoch-conflict");if(ad.binding!==binding)fail("receipt-conflict");
   if(db.generation!==r.generation)fail("generation-conflict");
   let a=own(db.articles,r.id)?db.articles[r.id]:null;
   if(a)activeSource(db,a);
   if(own(db.receipts,receiptKey)){const old=db.receipts[receiptKey];if(old.binding!==binding)fail("receipt-conflict");return {...old.result,status:"duplicate"}}
   if(recoverOnly)return {status:"not-found"};
   if(ad.state!=="pending"||ad.deadline<=now)fail("admission-expired");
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
   ad.state="committed";db.receipts[receiptKey]={binding,result};db.audit.push({seq:db.revision,actor:actor.id,action:r.action,id:a.id,revision:a.revision,version:a.head,op:r.op});return result;
  })
 }
 function view(sid){return host.transaction((db,now)=>{const actor=identity(db,sid,now,["author","reviewer"]);return {actor:actor.id,role:actor.role,generation:db.generation,revision:db.revision,articles:Object.values(db.articles).map(a=>({...copy(a),sourceActive:!!db.sources[a.source]&&!db.sources[a.source].retired&&a.generation===db.generation&&a.release===db.release&&a.fingerprint===db.sources[a.source].fingerprint})),sources:Object.entries(db.sources).map(([id,s])=>({id,retired:s.retired})),audit:db.audit.map(x=>copy(x))}})}
 function operation(sid,op,close=false){
  if(!safeId(op))fail("request");
  return host.transaction((db,now)=>{
   const actor=identity(db,sid,now,["author","reviewer"]),key=actor.id+":"+op;
   if(own(db.receipts,key))return {status:"committed",op};
   if(own(db.closed,key))return {status:"closed",op};
   const ad=db.admissions[key];
   if(!close)return {status:ad?ad.deadline<=now?"expired":"pending":"unknown",op};
   // Atomic terminal fence under the same transaction lock as mutations.
   db.closed[key]={actor:actor.id,op,closedAt:now};if(ad)ad.state="closed";
   return {status:"closed",op};
  });
 }
 function list(sid){return host.transaction((db,now)=>{const actor=identity(db,sid,now,["author","reviewer"]);const rows=Object.values(db.admissions).filter(x=>x.actor===actor.id&&x.state==="pending");return {pending:rows.map(x=>({op:x.op,status:x.deadline<=now?"expired":"pending"}))}})}
 return {register:(sid,r)=>request(sid,r,false,true),request:(sid,r)=>request(sid,r,false),recover:(sid,r)=>request(sid,r,true),view,list,status:(sid,op)=>operation(sid,op),close:(sid,op,confirm)=>{if(confirm!==true)fail("confirmation");return operation(sid,op,true)},memberLookup:()=>null};
}




function createOperationServer(service,resolve){
 const allowed=new Set(["register","request","recover","view","list","status","close"]),known=new Set(["request","request-fields","languages","content","review-reason","source-category","generation-conflict","source-stale","receipt-conflict","revision-conflict","owner-conflict","state-conflict","review-conflict","review-binding","operation-closed","confirmation","epoch-conflict","pending-exists","unregistered","admission-expired"]);
 return {handle(context,p){try{
  const sid=resolve(context);if(typeof sid!=="string"||!sid)return {ok:false,code:"denied"};
  if(!p||typeof p!=="object"||Array.isArray(p)||!allowed.has(p.kind))return {ok:false,code:"invalid"};
  const key=Object.keys(p).sort().join(","),want={view:"kind",list:"kind",register:"kind,request",request:"kind,request",recover:"kind,request",status:"kind,op",close:"confirm,kind,op"}[p.kind];if(key!==want)return {ok:false,code:"invalid"};
  const data=p.kind==="view"?service.view(sid):p.kind==="list"?service.list(sid):p.kind==="status"?service.status(sid,p.op):p.kind==="close"?service.close(sid,p.op,p.confirm):service[p.kind](sid,JSON.parse(JSON.stringify(p.request)));
  return {ok:true,data};
 }catch(e){return {ok:false,code:e.message==="denied"?"denied":known.has(e.message)?e.message:"unavailable"}}}};
}


function fixtureDigest(){const labels=new Map();return s=>{if(!labels.has(s))labels.set(s,(labels.size+1).toString(16).padStart(64,"0"));return labels.get(s)}}

function regression1017(hostFactory,serviceFactory,serverFactory,digestFactory){
 const h=hostFactory(),digest=digestFactory(),service=serviceFactory(h,digest),api=serverFactory(service,s=>s),pass=[],fail=[],check=(n,b)=>(b?pass:fail).push(n);
 const b={en:{title:"Demo",answer:"First"},zh:{title:"测试",answer:"模拟"},my:{title:"စမ်းသပ်",answer:"စမ်းသပ်ချက်"}},q=(action,op,expected,extra={})=>({action,op,id:"demo",expected,generation:1,confirm:true,...extra}),call=(sid,kind,request)=>api.handle(sid,{kind,request}),status=(sid,op)=>api.handle(sid,{kind:"status",op}),close=(sid,op)=>api.handle(sid,{kind:"close",op,confirm:true}),list=sid=>api.handle(sid,{kind:"list"}),st=x=>x.data?.status??x.code,db=()=>JSON.parse(h.snapshot());
 const create=q("create","create",0,{body:b,source:"guide",category:"General"});check("unregistered mutation denied",st(call("author","request",create))==="unregistered");
 check("member admission denied",st(call("member","register",create))==="denied");check("reviewer cannot create",st(call("reviewer","register",create))==="denied");
 check("status before arrival unknown",st(status("author","create"))==="unknown");check("close before delayed registration",st(close("author","late"))==="closed");check("late registration fenced",st(call("author","register",{...create,op:"late"}))==="closed");
 h.failNext();check("registration atomic rollback",st(call("author","register",create))==="unavailable"&&list("author").data.pending.length===0);
 check("register create",st(call("author","register",create))==="pending");check("second session discovery",list("author2").data.pending[0].op==="create");check("other actor isolated",list("other").data.pending.length===0&&st(status("other","create"))==="unknown");
 check("registration replay",st(call("author2","register",create))==="pending");check("changed registration denied",st(call("author","register",{...create,category:"Other"}))==="receipt-conflict");check("single pending",st(call("author","register",{...create,op:"second"}))==="pending-exists");
 check("register no raw content",!JSON.stringify(db().admissions).includes("First"));h.failNext();check("mutation rollback",st(call("author","request",create))==="unavailable"&&db().audit.length===0&&st(status("author","create"))==="pending");
 check("create executes",st(call("author2","request",create))==="saved");check("create replay duplicate",st(call("author","request",create))==="duplicate");check("exact recover duplicate",st(call("author","recover",create))==="duplicate");check("committed close no undo",st(close("author","create"))==="committed");
 const edit=q("edit","edit",1,{body:{...b,en:{title:"Demo",answer:"Second"}}});check("edit registration",st(call("author","register",edit))==="pending");check("edit execute",st(call("author","request",edit))==="saved");
 const submit=q("submit","submit",2);check("submit registration",st(call("author","register",submit))==="pending");check("submit execute",st(call("author","request",submit))==="saved");
 const ret=q("return","return",3,{reason:"Clarify"});check("author cannot register review",st(call("author","register",ret))==="denied");check("return register",st(call("reviewer","register",ret))==="pending");check("reviewer second session discovery",list("reviewer2").data.pending[0].op==="return");check("review reason bound",st(call("reviewer","request",{...ret,reason:"Changed"}))==="receipt-conflict");check("return execute",st(call("reviewer2","request",ret))==="saved");
 const edit2=q("edit","edit-two",4,{body:b});call("author","register",edit2);call("author","request",edit2);const submit2=q("submit","submit-two",5);call("author","register",submit2);call("author","request",submit2);
 const approve=q("approve","approve",6,{reason:"Reviewed"});check("approve register",st(call("reviewer","register",approve))==="pending");h.failNext();check("review rollback",st(call("reviewer","request",approve))==="unavailable"&&db().articles.demo.decisions.length===1&&st(status("reviewer","approve"))==="pending");
 check("approve executes",st(call("reviewer2","request",approve))==="saved");const a=db().articles.demo;check("two complete rounds",a.submissions.length===2&&a.decisions.length===2&&a.decisions[0].reason==="Clarify"&&a.decisions[1].reason==="Reviewed");check("no publication",a.state==="reviewed"&&!a.publicationAllowed);check("seven unique writes",db().audit.length===7);check("receipt no raw canonical body",!JSON.stringify(db().receipts).includes("Clarify")&&!JSON.stringify(db().receipts).includes("First"));
 const next={...create,id:"next",op:"next"};call("author","register",next);h.setNow(160);check("deadline expired",st(status("author","next"))==="expired");check("expired execute denied",st(call("author","request",next))==="admission-expired");check("expired close",st(close("author2","next"))==="closed");check("late save blocked",st(call("author","request",next))==="operation-closed");check("other role cannot see operation",list("reviewer").data.pending.length===0);
 const h2=hostFactory(h.snapshot()),s2=serviceFactory(h2,digest);check("snapshot restores closed fence",s2.status("author","next").status==="closed");check("snapshot restores review",s2.view("reviewer").articles[0].decisions.length===2);
 return {passed:pass.length,pass,fail};
}
export {createFixtureHost,createDraftService,createOperationServer,fixtureDigest,regression1017};

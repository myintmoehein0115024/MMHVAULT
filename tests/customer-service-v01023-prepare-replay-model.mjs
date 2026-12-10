// V0.10.9 offline-only transactional host and draft service. No network, live auth, or persistent database.
function createFixtureHost(serialized){
 const copy=x=>JSON.parse(JSON.stringify(x));
 let db=serialized?JSON.parse(serialized):{generation:1,release:"demo-release",revision:0,sources:{guide:{fingerprint:"demo-source-1",retired:false}},articles:{},receipts:{},closed:{},audit:[],actors:{author:{role:"author",epoch:1,active:true},reviewer:{role:"reviewer",epoch:1,active:true},member:{role:"member",epoch:1,active:true},other:{role:"author",epoch:1,active:true}},sessions:{author:{actor:"author",epoch:1,aal:2,active:true,expires:999999},reviewer:{actor:"reviewer",epoch:1,aal:2,active:true,expires:999999},member:{actor:"member",epoch:1,aal:2,active:true,expires:999999},other:{actor:"other",epoch:1,aal:2,active:true,expires:999999},low:{actor:"author",epoch:1,aal:1,active:true,expires:999999},expired:{actor:"author",epoch:1,aal:2,active:true,expires:0}}};
 if(!db.closed)db.closed={};
 if(!db.admissions)db.admissions={};
 if(!db.issuance)db.issuance={};if(!db.tickets)db.tickets={};if(!db.preparations)db.preparations={};if(!db.quota)db.quota={};if(!db.closureAudit)db.closureAudit=[];if(!Number.isSafeInteger(db.tick))db.tick=100;
 if(!db.sessions.author2)db.sessions.author2={...db.sessions.author};
 if(!db.sessions.reviewer2)db.sessions.reviewer2={...db.sessions.reviewer};
 let fail=false,busy=false;
 return {transaction(fn){if(busy)throw Error("busy");busy=true;try{const next=copy(db);const result=fn(next,db.tick);if(fail){fail=false;throw Error("simulated-storage-failure")}db=next;return copy(result)}finally{busy=false}},read(fn){return copy(fn(copy(db),db.tick))},charge(fn){if(busy)throw Error('busy');const n=copy(db);const result=fn(n,db.tick);db=n;return copy(result)},snapshot(){return JSON.stringify(db)},failNext(){fail=true},setNow(n){if(!Number.isSafeInteger(n)||n<db.tick)throw Error('clock');db.tick=n},rotate(id,sid){db.actors[id].epoch++;db.sessions[sid].epoch=db.actors[id].epoch},revoke(id){db.sessions[id].active=false},retire(id){db.sources[id].retired=true;db.revision++},advance(){db.generation++;db.revision++}};
}

function createDraftService(host,digest,randomId,randomNonce){
 const copy=x=>JSON.parse(JSON.stringify(x)),fail=s=>{throw Error(s)},safeId=x=>typeof x==="string"&&/^[a-z][a-z0-9-]{0,63}$/.test(x)&&!["constructor","prototype","__proto__"].includes(x),own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k),exact=(o,ks)=>o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).sort().join(",")===ks.slice().sort().join(",");
 const keys=["en","zh","my"],validText=(s,n)=>typeof s==="string"&&s.trim().length>0&&s.length<=n;
 function identity(db,sid,now,roles){const s=typeof sid==="string"&&own(db.sessions,sid)?db.sessions[sid]:null;const a=s&&own(db.actors,s.actor)?db.actors[s.actor]:null;if(!s||!a||s.active!==true||a.active!==true||s.aal!==2||s.epoch!==a.epoch||s.expires<=now||!roles.includes(a.role))fail("denied");return {id:s.actor,role:a.role,epoch:a.epoch}}
 function body(input){if(!exact(input,keys))fail("languages");const result={};for(const k of keys){const x=input[k];if(!exact(x,["title","answer"])||!validText(x.title,200)||!validText(x.answer,4000))fail("content");result[k]={title:x.title.trim(),answer:x.answer.trim()}}return result}
 const operationId=x=>typeof x==="string"&&/^op-[a-f0-9]{32}$/.test(x),nonceId=x=>typeof x==="string"&&/^req-[a-f0-9]{32}$/.test(x);
 function statusOf(a,now){return ["issued","pending"].includes(a.state)&&a.deadline<=now?"expired":a.state}
 function charge(sid,bucket){return host.charge((db,now)=>{const a=identity(db,sid,now,["author","reviewer"]);const key=a.id+":"+bucket,w=Math.floor(now/60),cap={write:6,read:12,close:4}[bucket];let q=db.quota[key];if(!q||q.window!==w)q=db.quota[key]={window:w,count:0};if(q.count>=cap)return false;q.count++;return true})}
 function prepare(sid,confirm,requestId,window){
  if(!charge(sid,"write"))fail("limited");if(confirm!==true||typeof requestId!=="string"||!/^prep-[a-f0-9]{32}$/.test(requestId)||!Number.isSafeInteger(window)||window<0)fail("request");
  return host.transaction((db,now)=>{const a=identity(db,sid,now,["author","reviewer"]),w=Math.floor(now/60),key=a.id+":"+requestId,old=db.preparations[key];
   if(old){if(old.epoch!==a.epoch)fail("epoch-conflict");if(old.window!==window)fail("receipt-conflict");return copy(old.result)}
   if(window!==w)return {status:"ticket-expired"};
   const remember=result=>{db.preparations[key]={epoch:a.epoch,window,result};return result};
   const op=Object.values(db.admissions).find(x=>x.actor===a.id&&["issued","pending"].includes(x.state));if(op)return remember({status:"pending-exists",op:op.op});
   const t=Object.values(db.tickets).find(t=>t.actor===a.id&&t.epoch===a.epoch&&t.window===w&&!own(db.issuance,a.id+":"+t.nonce));if(t)return remember({status:"prepared",nonce:t.nonce});
   const nonce=randomNonce();if(!nonceId(nonce)||Object.values(db.tickets).some(t=>t.nonce===nonce))fail("unavailable");
   db.tickets[a.id+":"+nonce]={actor:a.id,epoch:a.epoch,nonce,window:w};return remember({status:"prepared",nonce});
  })
 }
 function ticketStatus(sid,nonce,close=false,confirm=false){
  if(!charge(sid,close?"close":"read"))fail("limited");if(!nonceId(nonce)||close&&confirm!==true)fail("request");
  return (close?host.transaction:host.read)((db,now)=>{const a=identity(db,sid,now,["author","reviewer"]),k=a.id+":"+nonce,t=db.tickets[k],i=db.issuance[k];if(!t)return {status:"unknown",nonce};
   if(i){if(i.rejection)return {status:i.rejection,nonce};const op=db.admissions[a.id+":"+i.op];if(!op)fail("unavailable");return {nonce,op:op.op,status:statusOf(op,now)}}
   if(close){db.issuance[k]={op:null,epoch:t.epoch,window:t.window,rejection:"cancelled"};return {status:"cancelled",nonce}}
   return {status:t.epoch!==a.epoch||t.window!==Math.floor(now/60)?"ticket-expired":"prepared",nonce};
  })
 }
 function issue(sid,nonce,confirm){
  if(!nonceId(nonce)||confirm!==true)fail("request");
  const pre=host.read((db,now)=>{const actor=identity(db,sid,now,["author","reviewer"]);const ticket=db.tickets[actor.id+":"+nonce];if(!ticket||ticket.actor!==actor.id||ticket.epoch!==actor.epoch||ticket.nonce!==nonce||!Number.isSafeInteger(ticket.window)||ticket.window<0)fail("denied");const prior=db.issuance[actor.id+":"+nonce];if(prior&&prior.epoch!==actor.epoch)fail("epoch-conflict");return {prior:!!prior,window:Math.floor(now/60)}});
  if(!charge(sid,pre.prior?"read":"write"))fail("limited");
  return (pre.prior?host.read:host.transaction)((db,now)=>{const actor=identity(db,sid,now,["author","reviewer"]),k=actor.id+":"+nonce,ticket=db.tickets[k];if(!ticket||ticket.epoch!==actor.epoch)fail("denied");
   const prior=db.issuance[k];if(prior){if(prior.epoch!==actor.epoch)fail("epoch-conflict");if(prior.window!==ticket.window)fail("receipt-conflict");if(prior.rejection)return {status:prior.rejection};const a=db.admissions[actor.id+":"+prior.op];if(!a)fail("unavailable");return {op:a.op,status:statusOf(a,now)}}
   if(ticket.window!==Math.floor(now/60))return {status:"ticket-expired"};
   if(Object.values(db.admissions).some(x=>x.actor===actor.id&&["issued","pending"].includes(x.state))){db.issuance[k]={op:null,epoch:actor.epoch,window:ticket.window,rejection:"pending-exists"};return {status:"pending-exists"}}
   const op=randomId();if(!operationId(op)||Object.values(db.admissions).some(x=>x.op===op))fail("unavailable");
   db.admissions[actor.id+":"+op]={actor:actor.id,epoch:actor.epoch,op,binding:null,state:"issued",deadline:now+60};db.issuance[k]={op,epoch:actor.epoch,window:ticket.window,rejection:null};return {op,status:"issued"};
  })
 }
 function activeSource(db,a){const s=own(db.sources,a.source)?db.sources[a.source]:null;if(!s||s.retired||a.generation!==db.generation||a.release!==db.release||a.fingerprint!==s.fingerprint)fail("source-stale");return s}
 function request(sid,r,recoverOnly=false,registerOnly=false){
  if(!charge(sid,recoverOnly?"read":"write"))fail("limited");
  if(!r||!["create","edit","submit","approve","return"].includes(r.action)||!safeId(r.id)||!operationId(r.op)||!Number.isSafeInteger(r.expected)||r.expected<0||!Number.isSafeInteger(r.generation)||r.generation<1||r.confirm!==true)fail("request");
  const writes=r.action==="create"||r.action==="edit",fields=["action","id","op","expected","generation","confirm",...(writes?["body"]:[]),...(r.action==="create"?["source","category"]:[]),...(["approve","return"].includes(r.action)?["reason"]:[])];
  if(!exact(r,fields))fail("request-fields");
  const b=writes?body(r.body):null;
  if(["approve","return"].includes(r.action)&&!validText(r.reason,1000))fail("review-reason");
  if(r.action==="create"&&(!safeId(r.source)||!validText(r.category,80)))fail("source-category");
  const canonical=JSON.stringify([r.action,r.id,r.expected,r.generation,b,r.source??null,r.category??null,r.reason?.trim()??null]);
  return (recoverOnly?host.read:host.transaction)((db,now)=>{
   const actor=identity(db,sid,now,["approve","return"].includes(r.action)?["reviewer"]:["author"]);
   const receiptKey=actor.id+":"+r.op;
   const binding=digest(canonical),ad=db.admissions[receiptKey];
   if(typeof binding!=="string"||!/^[a-f0-9]{64}$/.test(binding))fail("request");
   if(!ad){if(recoverOnly)return {status:"not-found"};fail("unregistered")}
   if(ad.state==="closed"){if(registerOnly)return {op:r.op,status:"closed"};fail("operation-closed")}
   if(ad.epoch!==actor.epoch)fail("epoch-conflict");
   if(ad.binding!==null&&ad.binding!==binding)fail("receipt-conflict");
   if(registerOnly){
    if(ad.state==="issued"){if(ad.deadline<=now)fail("admission-expired");if(db.generation!==r.generation)fail("generation-conflict");ad.binding=binding;ad.state="pending"}
    return {op:r.op,status:statusOf(ad,now)};
   }
   if(ad.state==="issued"){if(recoverOnly)return {status:"not-found"};fail("unregistered")}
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
 function view(sid){if(!charge(sid,'read'))fail('limited');return host.read((db,now)=>{const actor=identity(db,sid,now,["author","reviewer"]);return {actor:actor.id,role:actor.role,generation:db.generation,revision:db.revision,articles:Object.values(db.articles).map(a=>({...copy(a),sourceActive:!!db.sources[a.source]&&!db.sources[a.source].retired&&a.generation===db.generation&&a.release===db.release&&a.fingerprint===db.sources[a.source].fingerprint})),sources:Object.entries(db.sources).map(([id,s])=>({id,retired:s.retired})),audit:db.audit.map(x=>copy(x))}})}
 function operation(sid,op,close=false,confirm=false){
  if(!charge(sid,close?"close":"read"))fail("limited");if(!operationId(op))fail("request");if(close&&confirm!==true)fail("confirmation");
  return (close?host.transaction:host.read)((db,now)=>{const actor=identity(db,sid,now,["author","reviewer"]),key=actor.id+":"+op,ad=db.admissions[key];
   if(!ad)return {status:"unknown",op};
   if(close&&["issued","pending"].includes(ad.state)){ad.state="closed";db.closureAudit.push({actor:actor.id,op,event:"closed",tick:now,epoch:actor.epoch})}
   return {status:statusOf(ad,now),op};
  })
 }
 function list(sid){if(!charge(sid,"read"))fail("limited");return host.read((db,now)=>{const actor=identity(db,sid,now,["author","reviewer"]);const rows=Object.values(db.admissions).filter(x=>x.actor===actor.id);return {ticket:Object.values(db.tickets).filter(t=>t.actor===actor.id&&t.epoch===actor.epoch&&t.window===Math.floor(now/60)&&!own(db.issuance,actor.id+":"+t.nonce)).map(t=>({nonce:t.nonce,status:"prepared"}))[0]??null,pending:rows.filter(x=>["issued","pending"].includes(x.state)).map(x=>({op:x.op,status:statusOf(x,now)})),recent:rows.filter(x=>["committed","closed"].includes(x.state)).slice(-20).reverse().map(x=>({op:x.op,status:x.state}))}})}
 return {prepare,issue,ticketStatus:(sid,n)=>ticketStatus(sid,n),cancelTicket:(sid,n,c)=>ticketStatus(sid,n,true,c),register:(sid,r)=>request(sid,r,false,true),request:(sid,r)=>request(sid,r,false),recover:(sid,r)=>request(sid,r,true),view,list,status:(sid,op)=>operation(sid,op),close:(sid,op,confirm)=>operation(sid,op,true,confirm),memberLookup:()=>null};

}




function createOperationServer(service,resolve){
 const allowed=new Set(["prepare","issue","ticketStatus","cancelTicket","register","request","recover","view","list","status","close"]),known=new Set(["request","request-fields","languages","content","review-reason","source-category","generation-conflict","source-stale","receipt-conflict","revision-conflict","owner-conflict","state-conflict","review-conflict","review-binding","operation-closed","confirmation","epoch-conflict","pending-exists","unregistered","admission-expired","limited"]);
 return {handle(context,p){try{
  const sid=resolve(context);if(typeof sid!=="string"||!sid)return {ok:false,code:"denied"};
  if(!p||typeof p!=="object"||Array.isArray(p)||!allowed.has(p.kind))return {ok:false,code:"invalid"};
  const key=Object.keys(p).sort().join(","),want={prepare:"confirm,kind,requestId,window",ticketStatus:"kind,nonce",cancelTicket:"confirm,kind,nonce",issue:"confirm,kind,nonce",view:"kind",list:"kind",register:"kind,request",request:"kind,request",recover:"kind,request",status:"kind,op",close:"confirm,kind,op"}[p.kind];if(key!==want)return {ok:false,code:"invalid"};
  const data=p.kind==="prepare"?service.prepare(sid,p.confirm,p.requestId,p.window):p.kind==="ticketStatus"?service.ticketStatus(sid,p.nonce):p.kind==="cancelTicket"?service.cancelTicket(sid,p.nonce,p.confirm):p.kind==="issue"?service.issue(sid,p.nonce,p.confirm):p.kind==="view"?service.view(sid):p.kind==="list"?service.list(sid):p.kind==="status"?service.status(sid,p.op):p.kind==="close"?service.close(sid,p.op,p.confirm):service[p.kind](sid,JSON.parse(JSON.stringify(p.request)));
  return {ok:true,data};
 }catch(e){return e.message==="limited"?{ok:false,code:"limited",retry:"next-window"}:{ok:false,code:e.message==="denied"?"denied":known.has(e.message)?e.message:"unavailable"}}}};
}


function fixtureDigest(){const labels=new Map();return s=>{if(!labels.has(s))labels.set(s,(labels.size+1).toString(16).padStart(64,"0"));return labels.get(s)}}



function createGatewayFixture(host,digest,opGenerator,nonceGenerator,resolve){const service=createDraftService(host,digest,opGenerator,nonceGenerator),api=createOperationServer(service,resolve);return Object.freeze({handle:(context,packet)=>api.handle(context,packet)})}
function regression1023(H,G,D){
 let op=0,nonce=0,t=100;const h=H(),g=G(h,D(),()=>"op-"+(++op).toString(16).padStart(32,"0"),()=>"req-"+(++nonce).toString(16).padStart(32,"0"),x=>x);
 const pass=[],fail=[],check=(n,v)=>(v?pass:fail).push(n),call=(sid,kind,f={})=>g.handle(sid,{kind,...f}),st=x=>x.data?.status??x.code,prep=(sid,n,w=Math.floor(t/60))=>call(sid,"prepare",{confirm:true,requestId:"prep-"+n.toString(16).padStart(32,"0"),window:w}),issue=(sid,n)=>call(sid,"issue",{nonce:n,confirm:true}),cancel=(sid,n)=>call(sid,"cancelTicket",{nonce:n,confirm:true}),close=(sid,o)=>call(sid,"close",{op:o,confirm:true}),db=()=>JSON.parse(h.snapshot()),next=()=>{t+=60;h.setNow(t)};
 check("member denied",st(prep("member",1))==="denied");check("missing stable key rejected",st(call("author","prepare",{confirm:true}))==="invalid");
 const a=prep("author",1).data.nonce;check("prepare returns nonce",!!a);check("same request from second session",prep("author2",1).data.nonce===a);check("cancel prepared",st(cancel("author",a))==="cancelled");check("late prepare no allocation",prep("author2",1).data.nonce===a&&nonce===1);check("late issue cancelled",st(issue("author",a))==="cancelled");
 const b=prep("author",2).data.nonce;const o=issue("author",b).data.op;check("new key fresh issuance",!!o&&b!==a);check("sixth attempt replay",prep("author",2).data.nonce===b);check("write limit includes replay",st(prep("author",3))==="limited");check("retry hint",prep("author",3).retry==="next-window");check("close at cap",st(close("author2",o))==="closed");
 next();check("old unseen request expired",st(prep("author",3,1))==="ticket-expired");check("old accepted receipt same nonce",prep("author",2,1).data.nonce===b);check("same key changed window denied",st(prep("author",2))==="receipt-conflict");check("late issue committed/closed no new",st(issue("author",b))==="closed"&&op===1);
 const c=prep("author",4).data.nonce;const o2=issue("author",c).data.op;check("new operation",!!o2);check("active rejection persisted",st(prep("author",5))==="pending-exists");check("close second",st(close("author",o2))==="closed");
 next();check("busy replay after terminal cannot allocate",st(prep("author",5,2))==="pending-exists"&&nonce===3);check("actor isolation",prep("other",1).data.nonce!==a);
 h.failNext();const before=Object.keys(db().preparations).length;check("prepare failure rolls back receipt",st(prep("author",6))==="unavailable"&&Object.keys(db().preparations).length===before);const d=prep("author",6).data.nonce;check("retry same uncommitted key",!!d);check("second session sees prepared",call("author2","list").data.ticket.nonce===d);
 for(let i=0;i<12;i++)call("author","list");check("read limited",st(call("author2","list"))==="limited");check("close available at read cap",st(cancel("author2",d))==="cancelled");next();check("read reset",call("author","list").ok===true);
 h.rotate("author","author2");check("old epoch denied",st(prep("author",1,1))==="denied");check("old receipt cannot allocate under new epoch",st(prep("author2",1,1))==="epoch-conflict");return {passed:pass.length,pass,fail};
}
export {createFixtureHost,createGatewayFixture,fixtureDigest,regression1023};

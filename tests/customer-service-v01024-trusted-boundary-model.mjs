// V0.10.9 offline-only transactional host and draft service. No network, live auth, or persistent database.
function createFixtureHost(serialized){
 const copy=x=>JSON.parse(JSON.stringify(x));
 let db=serialized?JSON.parse(serialized):{generation:1,release:"demo-release",revision:0,sources:{guide:{fingerprint:"demo-source-1",retired:false}},articles:{},receipts:{},closed:{},audit:[],actors:{author:{role:"author",epoch:1,active:true},reviewer:{role:"reviewer",epoch:1,active:true},member:{role:"member",epoch:1,active:true},other:{role:"author",epoch:1,active:true}},sessions:{author:{actor:"author",epoch:1,aal:2,active:true,expires:999999},reviewer:{actor:"reviewer",epoch:1,aal:2,active:true,expires:999999},member:{actor:"member",epoch:1,aal:2,active:true,expires:999999},other:{actor:"other",epoch:1,aal:2,active:true,expires:999999},low:{actor:"author",epoch:1,aal:1,active:true,expires:999999},expired:{actor:"author",epoch:1,aal:2,active:true,expires:0}}};
 if(!db.closed)db.closed={};
 if(!db.admissions)db.admissions={};
 if(!db.issuance)db.issuance={};if(!db.tickets)db.tickets={};if(!db.preparations)db.preparations={};if(!db.grants)db.grants={};if(!db.intents)db.intents={};if(!db.quota)db.quota={};if(!db.closureAudit)db.closureAudit=[];if(!Number.isSafeInteger(db.tick))db.tick=100;
 if(!db.sessions.author2)db.sessions.author2={...db.sessions.author};
 if(!db.sessions.reviewer2)db.sessions.reviewer2={...db.sessions.reviewer};
 let fail=false,busy=false,failQuota=false;
 return {transaction(fn){if(busy)throw Error("busy");busy=true;try{const next=copy(db);const result=fn(next,db.tick);if(fail){fail=false;throw Error("simulated-storage-failure")}db=next;return copy(result)}finally{busy=false}},read(fn){return copy(fn(copy(db),db.tick))},charge(fn){if(busy)throw Error('busy');const n=copy(db);const result=fn(n,db.tick);if(failQuota){failQuota=false;throw Error('quota-store-unavailable')}db=n;return copy(result)},snapshot(){return JSON.stringify(db)},failNext(){fail=true},failQuotaNext(){failQuota=true},setNow(n){if(!Number.isSafeInteger(n)||n<db.tick)throw Error('clock');db.tick=n},rotate(id,sid){db.actors[id].epoch++;db.sessions[sid].epoch=db.actors[id].epoch},revoke(id){db.sessions[id].active=false},retire(id){db.sources[id].retired=true;db.revision++},advance(){db.generation++;db.revision++}};
}

function createDraftService(host,digest,randomId,randomNonce,authorize){
 const copy=x=>JSON.parse(JSON.stringify(x)),fail=s=>{throw Error(s)},safeId=x=>typeof x==="string"&&/^[a-z][a-z0-9-]{0,63}$/.test(x)&&!["constructor","prototype","__proto__"].includes(x),own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k),exact=(o,ks)=>o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).sort().join(",")===ks.slice().sort().join(",");
 const keys=["en","zh","my"],validText=(s,n)=>typeof s==="string"&&s.trim().length>0&&s.length<=n;
 function identity(db,sid,now,roles){const s=typeof sid==="string"&&own(db.sessions,sid)?db.sessions[sid]:null;const a=s&&own(db.actors,s.actor)?db.actors[s.actor]:null;if(!s||!a||s.active!==true||a.active!==true||s.aal!==2||s.epoch!==a.epoch||s.expires<=now||!roles.includes(a.role))fail("denied");return {id:s.actor,role:a.role,epoch:a.epoch}}
 function body(input){if(!exact(input,keys))fail("languages");const result={};for(const k of keys){const x=input[k];if(!exact(x,["title","answer"])||!validText(x.title,200)||!validText(x.answer,4000))fail("content");result[k]={title:x.title.trim(),answer:x.answer.trim()}}return result}
 const operationId=x=>typeof x==="string"&&/^op-[a-f0-9]{32}$/.test(x),nonceId=x=>typeof x==="string"&&/^req-[a-f0-9]{32}$/.test(x);
 function statusOf(a,now){return ["issued","pending"].includes(a.state)&&a.deadline<=now?"expired":a.state}
 function charge(sid,bucket){return authorize(sid,bucket)}
 function prepare(sid,confirm,grantId){
  if(!charge(sid,"write"))fail("limited");if(confirm!==true||typeof grantId!=="string"||!/^grant-[a-f0-9]{64}$/.test(grantId))fail("request");
  return host.transaction((db,now)=>{const a=identity(db,sid,now,["author","reviewer"]),w=Math.floor(now/60),grant=db.grants[grantId];if(!grant||grant.actor!==a.id)fail("denied");if(grant.epoch!==a.epoch)fail("epoch-conflict");const window=grant.window,key=a.id+":"+grantId,old=db.preparations[key];
   if(old){if(old.epoch!==a.epoch)fail("epoch-conflict");if(old.window!==window)fail("receipt-conflict");return copy(old.result)}
   if(window!==w||grant.expires<=now)return {status:"ticket-expired"};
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
  if(!charge(sid,"write"))fail("limited");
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
  const key=Object.keys(p).sort().join(","),want={prepare:"confirm,grantId,kind",ticketStatus:"kind,nonce",cancelTicket:"confirm,kind,nonce",issue:"confirm,kind,nonce",view:"kind",list:"kind",register:"kind,request",request:"kind,request",recover:"kind,request",status:"kind,op",close:"confirm,kind,op"}[p.kind];if(key!==want)return {ok:false,code:"invalid"};
  const data=p.kind==="prepare"?service.prepare(sid,p.confirm,p.grantId):p.kind==="ticketStatus"?service.ticketStatus(sid,p.nonce):p.kind==="cancelTicket"?service.cancelTicket(sid,p.nonce,p.confirm):p.kind==="issue"?service.issue(sid,p.nonce,p.confirm):p.kind==="view"?service.view(sid):p.kind==="list"?service.list(sid):p.kind==="status"?service.status(sid,p.op):p.kind==="close"?service.close(sid,p.op,p.confirm):service[p.kind](sid,JSON.parse(JSON.stringify(p.request)));
  return {ok:true,data};
 }catch(e){return e.message==="limited"?{ok:false,code:"limited",retry:"next-window"}:{ok:false,code:e.message==="denied"?"denied":known.has(e.message)?e.message:"unavailable"}}}};
}


function fixtureDigest(){const labels=new Map();return s=>{if(!labels.has(s))labels.set(s,(labels.size+1).toString(16).padStart(64,"0"));return labels.get(s)}}



function createTrustedBoundary(host,digest,opGenerator,nonceGenerator,grantGenerator,resolve,afterCharge=()=>{}){
 const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k),deny=()=>{throw Error("denied")},copy=x=>JSON.parse(JSON.stringify(x));
 function actor(db,sid,now){const z=typeof sid==="string"&&own(db.sessions,sid)?db.sessions[sid]:null,a=z&&own(db.actors,z.actor)?db.actors[z.actor]:null;if(!z||!a||!z.active||!a.active||z.aal!==2||z.epoch!==a.epoch||z.expires<=now||!["author","reviewer"].includes(a.role))deny();return {id:z.actor,epoch:a.epoch}}
 const routes=Object.freeze({mint:"write",prepare:"write",issue:"write",register:"write",request:"write",recover:"read",view:"read",list:"read",status:"read",ticketStatus:"read",close:"close",cancelTicket:"close"});
 let active=null,busy=false;
 const authorize=(sid,bucket)=>{if(!active||active.sid!==sid||active.bucket!==bucket||active.used)deny();active.used=true;return true};
 const service=createDraftService(host,digest,opGenerator,nonceGenerator,authorize),server=createOperationServer(service,x=>x);
 function mint(sid,p){
  authorize(sid,"write");
  if(Object.keys(p).sort().join(",")!=="confirm,intent,kind"||p.confirm!==true||typeof p.intent!=="string"||!/^intent-[a-f0-9]{32}$/.test(p.intent))return {ok:false,code:"invalid"};
  return {ok:true,data:host.transaction((db,now)=>{const a=actor(db,sid,now),key=a.id+":"+p.intent,old=db.intents[key];if(old){const g=db.grants[old];if(!g)throw Error("unavailable");if(g.epoch!==a.epoch)throw Error("epoch-conflict");return {grantId:old,status:g.expires<=now?"expired":"granted"}}
   const id=grantGenerator();if(typeof id!=="string"||!/^grant-[a-f0-9]{64}$/.test(id)||own(db.grants,id))throw Error("unavailable");
   const window=Math.floor(now/60),expires=Math.min(now+30,(window+1)*60);db.grants[id]={actor:a.id,epoch:a.epoch,window,expires};db.intents[key]=id;return {grantId:id,status:"granted"};})};
 }
 function handle(context,p){
  if(busy)return {ok:false,code:"unavailable"};busy=true;
  try{
   const sid=resolve(context);const initial=host.read((db,now)=>actor(db,sid,now));
   if(!p||typeof p!=="object"||Array.isArray(p)||!own(routes,p.kind))return {ok:false,code:"invalid"};
   const packet=copy(p),bucket=routes[packet.kind];if(!bucket)return {ok:false,code:"invalid"};
   const allowed=host.charge((db,now)=>{const a=actor(db,sid,now);if(a.id!==initial.id||a.epoch!==initial.epoch)deny();const key=a.id+":"+bucket,w=Math.floor(now/60),cap={write:6,read:12,close:4}[bucket];let q=db.quota[key];if(!q||q.window!==w)q=db.quota[key]={window:w,count:0};if(q.count>=cap)return false;q.count++;return true});
   if(!allowed)return {ok:false,code:"limited",retry:"next-window"};
   afterCharge(packet.kind,sid);
   // Revalidate even if session was revoked between separate simulated commits.
   const fresh=host.read((db,now)=>actor(db,sid,now));if(fresh.id!==initial.id||fresh.epoch!==initial.epoch)deny();
   active={sid,bucket,used:false};
   return packet.kind==="mint"?mint(sid,packet):server.handle(sid,packet);
  }catch(e){return {ok:false,code:["denied","epoch-conflict"].includes(e.message)?e.message:"unavailable"}}
  finally{active=null;busy=false}
 }
 return Object.freeze({handle});
}

function regression1024(H,G,D){
 let tick=100,op=0,nonce=0,gr=0,hook=null;const h=H(),g=G(h,D(),()=>"op-"+(++op).toString(16).padStart(32,"0"),()=>"req-"+(++nonce).toString(16).padStart(32,"0"),()=>"grant-"+(++gr).toString(16).padStart(64,"0"),x=>x,(kind,sid)=>{if(hook){const f=hook;hook=null;f(kind,sid)}});
 const pass=[],fail=[],check=(n,v)=>(v?pass:fail).push(n),call=(sid,kind,f={})=>g.handle(sid,{kind,...f}),st=x=>x.data?.status??x.code,mint=(sid,i)=>call(sid,"mint",{confirm:true,intent:"intent-"+i.toString(16).padStart(32,"0")}),prep=(sid,id)=>call(sid,"prepare",{confirm:true,grantId:id}),issue=(sid,n)=>call(sid,"issue",{nonce:n,confirm:true}),close=(sid,o)=>call(sid,"close",{op:o,confirm:true}),db=()=>JSON.parse(h.snapshot()),next=()=>{tick+=60;h.setNow(tick)},q=(a,b)=>db().quota[a+":"+b]?.count??0;
 check("only gateway handle exposed",Object.keys(g).join(",")==="handle"&&Object.isFrozen(g));
 check("member denied before charge",st(mint("member",1))==="denied"&&q("member","write")===0);
 check("low AAL denied",st(mint("low",1))==="denied");check("expired session denied",st(mint("expired",1))==="denied");
 check("direct charge route rejected",st(call("author","charge"))==="invalid");check("direct internal request route rejected",st(call("author","issued_change"))==="invalid");
 h.failQuotaNext();check("quota store failure no grant",st(mint("author",1))==="unavailable"&&gr===0&&q("author","write")===0);
 h.failNext();check("business failure retains charge",st(mint("author",1))==="unavailable"&&q("author","write")===1&&Object.keys(db().grants).length===0);
 const a=mint("author",1).data.grantId;check("trusted server grants ID",/^grant-[a-f0-9]{64}$/.test(a));check("mint replay stable across session",mint("author2",1).data.grantId===a);
 check("cross actor grant denied",st(prep("other",a))==="denied"&&q("other","write")===1);check("fabricated grant denied",st(prep("author","grant-"+"f".repeat(64)))==="denied");
 check("client window override denied and charged",st(call("author","prepare",{confirm:true,grantId:a,window:1}))==="invalid"&&q("author","write")===5);
 const n=prep("author2",a).data.nonce;check("grant prepares same actor ticket",!!n&&q("author","write")===6);check("write cap blocks issuance",st(issue("author",n))==="limited");check("read works at write cap",call("author","list").data.ticket.nonce===n);check("cancel works independently",st(call("author2","cancelTicket",{nonce:n,confirm:true}))==="cancelled");
 next();check("accepted grant replay no new ticket",prep("author",a).data.nonce===n);check("late issue cannot revive cancelled ticket",st(issue("author",n))==="cancelled");const b=mint("author",2).data.grantId;
 next();check("unconsumed grant expires",st(prep("author",b))==="ticket-expired");check("same intent cannot mint fresh token",mint("author",2).data.grantId===b&&st(mint("author2",2))==="expired");
 const c=mint("author",3).data.grantId;const n2=prep("author",c).data.nonce;const o=issue("author",n2).data.op;check("new intent fresh operation",!!o);check("issued discovery",call("author2","list").data.pending[0].op===o);
 next();const body={en:{title:"QA",answer:"First"},zh:{title:"测试",answer:"模拟"},my:{title:"စမ်းသပ်",answer:"စမ်းသပ်ချက်"}};
 // Use a fresh operation because the previous one expired at the boundary.
 check("expired operation closure",st(close("author",o))==="closed");const d=mint("author",4).data.grantId;const nn=prep("author",d).data.nonce;const oo=issue("author",nn).data.op;
 const request={action:"create",id:"demo",op:oo,expected:0,generation:1,confirm:true,body,source:"guide",category:"General"};
 check("register via charged gateway",st(call("author","register",{request}))==="pending");h.failNext();check("failed save still charged",st(call("author","request",{request}))==="unavailable"&&q("author","write")===5&&Object.keys(db().articles).length===0);
 check("sixth request commits",st(call("author2","request",{request}))==="saved");check("exact receipt read at cap",st(call("author","recover",{request}))==="duplicate");check("committed cannot close",st(close("author",oo))==="committed");check("no duplicate audit",db().audit.length===1);
 next();hook=()=>h.revoke("author");const before=q("author","write");check("revoked after quota before dispatch",st(mint("author",5))==="denied"&&q("author","write")===1&&gr===5);check("second session remains valid",call("author2","list").ok===true);check("revoked session cannot read",st(call("author","list"))==="denied");
 const e=mint("author2",6).data.grantId;hook=()=>h.rotate("author","author2");check("epoch change after quota blocks dispatch",st(prep("author2",e))==="denied");check("old epoch credential denied",st(prep("author2",e))==="epoch-conflict");
 check("read business unchanged",(()=>{const v=JSON.stringify([db().articles,db().audit,db().receipts]);call("author2","list");return JSON.stringify([db().articles,db().audit,db().receipts])===v})());
 check("no raw grant in article or audit",!JSON.stringify([db().articles,db().audit]).includes("grant-"));
 return {passed:pass.length,pass,fail};
}
export {createFixtureHost,createTrustedBoundary,fixtureDigest,regression1024};

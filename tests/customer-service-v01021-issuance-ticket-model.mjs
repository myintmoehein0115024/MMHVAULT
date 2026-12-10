// V0.10.9 offline-only transactional host and draft service. No network, live auth, or persistent database.
function createFixtureHost(serialized){
 const copy=x=>JSON.parse(JSON.stringify(x));
 let db=serialized?JSON.parse(serialized):{generation:1,release:"demo-release",revision:0,sources:{guide:{fingerprint:"demo-source-1",retired:false}},articles:{},receipts:{},closed:{},audit:[],actors:{author:{role:"author",epoch:1,active:true},reviewer:{role:"reviewer",epoch:1,active:true},member:{role:"member",epoch:1,active:true},other:{role:"author",epoch:1,active:true}},sessions:{author:{actor:"author",epoch:1,aal:2,active:true,expires:999999},reviewer:{actor:"reviewer",epoch:1,aal:2,active:true,expires:999999},member:{actor:"member",epoch:1,aal:2,active:true,expires:999999},other:{actor:"other",epoch:1,aal:2,active:true,expires:999999},low:{actor:"author",epoch:1,aal:1,active:true,expires:999999},expired:{actor:"author",epoch:1,aal:2,active:true,expires:0}}};
 if(!db.closed)db.closed={};
 if(!db.admissions)db.admissions={};
 if(!db.issuance)db.issuance={};if(!db.quota)db.quota={};if(!db.closureAudit)db.closureAudit=[];if(!Number.isSafeInteger(db.tick))db.tick=100;
 if(!db.sessions.author2)db.sessions.author2={...db.sessions.author};
 if(!db.sessions.reviewer2)db.sessions.reviewer2={...db.sessions.reviewer};
 let fail=false,busy=false;
 return {transaction(fn){if(busy)throw Error("busy");busy=true;try{const next=copy(db);const result=fn(next,db.tick);if(fail){fail=false;throw Error("simulated-storage-failure")}db=next;return copy(result)}finally{busy=false}},read(fn){return copy(fn(copy(db),db.tick))},charge(fn){if(busy)throw Error('busy');const n=copy(db);const result=fn(n,db.tick);db=n;return copy(result)},snapshot(){return JSON.stringify(db)},failNext(){fail=true},setNow(n){if(!Number.isSafeInteger(n)||n<db.tick)throw Error('clock');db.tick=n},rotate(id,sid){db.actors[id].epoch++;db.sessions[sid].epoch=db.actors[id].epoch},revoke(id){db.sessions[id].active=false},retire(id){db.sources[id].retired=true;db.revision++},advance(){db.generation++;db.revision++}};
}

function createDraftService(host,digest,randomId){
 const copy=x=>JSON.parse(JSON.stringify(x)),fail=s=>{throw Error(s)},safeId=x=>typeof x==="string"&&/^[a-z][a-z0-9-]{0,63}$/.test(x)&&!["constructor","prototype","__proto__"].includes(x),own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k),exact=(o,ks)=>o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).sort().join(",")===ks.slice().sort().join(",");
 const keys=["en","zh","my"],validText=(s,n)=>typeof s==="string"&&s.trim().length>0&&s.length<=n;
 function identity(db,sid,now,roles){const s=typeof sid==="string"&&own(db.sessions,sid)?db.sessions[sid]:null;const a=s&&own(db.actors,s.actor)?db.actors[s.actor]:null;if(!s||!a||s.active!==true||a.active!==true||s.aal!==2||s.epoch!==a.epoch||s.expires<=now||!roles.includes(a.role))fail("denied");return {id:s.actor,role:a.role,epoch:a.epoch}}
 function body(input){if(!exact(input,keys))fail("languages");const result={};for(const k of keys){const x=input[k];if(!exact(x,["title","answer"])||!validText(x.title,200)||!validText(x.answer,4000))fail("content");result[k]={title:x.title.trim(),answer:x.answer.trim()}}return result}
 const operationId=x=>typeof x==="string"&&/^op-[a-f0-9]{32}$/.test(x),nonceId=x=>typeof x==="string"&&/^req-[a-f0-9]{32}$/.test(x);
 function statusOf(a,now){return ["issued","pending"].includes(a.state)&&a.deadline<=now?"expired":a.state}
 function charge(sid,bucket){return host.charge((db,now)=>{const a=identity(db,sid,now,["author","reviewer"]);const key=a.id+":"+bucket,w=Math.floor(now/60),cap={write:6,read:12,close:4}[bucket];let q=db.quota[key];if(!q||q.window!==w)q=db.quota[key]={window:w,count:0};if(q.count>=cap)return false;q.count++;return true})}
 function issue(sid,nonce,confirm,ticket){
  if(!nonceId(nonce)||confirm!==true)fail("request");
  const pre=host.read((db,now)=>{const actor=identity(db,sid,now,["author","reviewer"]);if(!ticket||ticket.actor!==actor.id||ticket.epoch!==actor.epoch||ticket.nonce!==nonce||!Number.isSafeInteger(ticket.window)||ticket.window<0)fail("denied");const prior=db.issuance[actor.id+":"+nonce];if(prior&&prior.epoch!==actor.epoch)fail("epoch-conflict");return {prior:!!prior,window:Math.floor(now/60)}});
  if(!charge(sid,pre.prior?"read":"write"))fail("limited");
  return host.transaction((db,now)=>{const actor=identity(db,sid,now,["author","reviewer"]),k=actor.id+":"+nonce;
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
 function list(sid){if(!charge(sid,"read"))fail("limited");return host.read((db,now)=>{const actor=identity(db,sid,now,["author","reviewer"]);const rows=Object.values(db.admissions).filter(x=>x.actor===actor.id);return {pending:rows.filter(x=>["issued","pending"].includes(x.state)).map(x=>({op:x.op,status:statusOf(x,now)})),recent:rows.filter(x=>["committed","closed"].includes(x.state)).slice(-20).reverse().map(x=>({op:x.op,status:x.state}))}})}
 return {issue,register:(sid,r)=>request(sid,r,false,true),request:(sid,r)=>request(sid,r,false),recover:(sid,r)=>request(sid,r,true),view,list,status:(sid,op)=>operation(sid,op),close:(sid,op,confirm)=>operation(sid,op,true,confirm),memberLookup:()=>null};

}




function createOperationServer(service,resolve,resolveTicket){
 const allowed=new Set(["issue","register","request","recover","view","list","status","close"]),known=new Set(["request","request-fields","languages","content","review-reason","source-category","generation-conflict","source-stale","receipt-conflict","revision-conflict","owner-conflict","state-conflict","review-conflict","review-binding","operation-closed","confirmation","epoch-conflict","pending-exists","unregistered","admission-expired","limited"]);
 return {handle(context,p){try{
  const sid=resolve(context);if(typeof sid!=="string"||!sid)return {ok:false,code:"denied"};
  if(!p||typeof p!=="object"||Array.isArray(p)||!allowed.has(p.kind))return {ok:false,code:"invalid"};
  const key=Object.keys(p).sort().join(","),want={issue:"confirm,kind,nonce",view:"kind",list:"kind",register:"kind,request",request:"kind,request",recover:"kind,request",status:"kind,op",close:"confirm,kind,op"}[p.kind];if(key!==want)return {ok:false,code:"invalid"};
  const data=p.kind==="issue"?service.issue(sid,p.nonce,p.confirm,resolveTicket(context,p.nonce)):p.kind==="view"?service.view(sid):p.kind==="list"?service.list(sid):p.kind==="status"?service.status(sid,p.op):p.kind==="close"?service.close(sid,p.op,p.confirm):service[p.kind](sid,JSON.parse(JSON.stringify(p.request)));
  return {ok:true,data};
 }catch(e){return {ok:false,code:e.message==="denied"?"denied":known.has(e.message)?e.message:"unavailable"}}}};
}


function fixtureDigest(){const labels=new Map();return s=>{if(!labels.has(s))labels.set(s,(labels.size+1).toString(16).padStart(64,"0"));return labels.get(s)}}



function regression1021(H,S,A,D){
 let seq=0,tick=100;const h=H(),s=S(h,D(),()=>"op-"+(++seq).toString(16).padStart(32,"0"));const tickets=new Map(),nonce=i=>"req-"+i.toString(16).padStart(32,"0"),actor=sid=>sid==="author2"?"author":sid;
 const mint=(sid,i)=>{const n=nonce(i),a=actor(sid);tickets.set(a+":"+n,{actor:a,epoch:1,nonce:n,window:Math.floor(tick/60)});return n};
 const api=A(s,x=>x,(sid,n)=>tickets.get(actor(sid)+":"+n));const issue=(sid,n)=>api.handle(sid,{kind:"issue",nonce:n,confirm:true}),close=(sid,op)=>api.handle(sid,{kind:"close",op,confirm:true}),st=x=>x.data?.status??x.code,db=()=>JSON.parse(h.snapshot()),pass=[],fail=[],check=(n,v)=>(v?pass:fail).push(n),next=()=>{tick+=60;h.setNow(tick)};
 const n1=mint("author",1),n2=mint("author",2),n3=mint("author",3);check("untrusted nonce denied",st(issue("author",nonce(99)))==="denied");const id=issue("author",n1).data.op;
 check("first issued",typeof id==="string");check("replay cross session",issue("author2",n1).data.op===id);check("other actor cannot use ticket",st(issue("other",n1))==="denied");
 check("busy rejection persisted",st(issue("author",n2))==="pending-exists"&&db().issuance["author:"+n2].rejection==="pending-exists");check("close issued",st(close("author",id))==="closed");check("busy replay after close no issuance",st(issue("author2",n2))==="pending-exists"&&seq===1);
 next();check("old rejected nonce after reset",st(issue("author",n2))==="pending-exists");check("old successful nonce after reset",issue("author",n1).data.op===id);check("unseen expired ticket cannot issue",st(issue("author",n3))==="ticket-expired");
 const n4=mint("author",4),id2=issue("author",n4).data.op;check("fresh ticket issues",id2!==id);check("changed ticket window conflicts",(()=>{tickets.get("author:"+n4).window--;const res=st(issue("author",n4));tickets.get("author:"+n4).window++;return res==="receipt-conflict"})());check("close new",st(close("author",id2))==="closed");
 // Consume remaining write quota; no allocation for denied attempts.
 for(let i=10;i<14;i++){const n=mint("author",i),res=issue("author",n);if(res.data?.op)close("author",res.data.op)}
 const limited=mint("author",15);issue("author",limited);const n16=mint("author",16);check("write quota exhaustion",st(issue("author",n16))==="limited");
 next();check("limited old ticket expires across window",st(issue("author",n16))==="ticket-expired");
 const n17=mint("reviewer",17);h.failNext();check("issue failure rolls back receipt",st(issue("reviewer",n17))==="unavailable"&&!db().issuance["reviewer:"+n17]);check("exact retry within same window",st(issue("reviewer",n17))==="issued");
 check("no untrusted envelope fields",st(api.handle("author",{kind:"issue",nonce:n1,confirm:true,window:0}))==="invalid");check("rejection receipt contains no operation",db().issuance["author:"+n2].op===null);
 return {passed:pass.length,pass,fail};
}
export {createFixtureHost,createDraftService,createOperationServer,fixtureDigest,regression1021};

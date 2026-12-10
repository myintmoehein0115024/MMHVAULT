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
 function issue(sid,nonce,confirm){if(!charge(sid,"write"))fail("limited");if(!nonceId(nonce)||confirm!==true)fail("request");
  return host.transaction((db,now)=>{const actor=identity(db,sid,now,["author","reviewer"]),k=actor.id+":"+nonce;
   const prior=db.issuance[k];if(prior){const a=db.admissions[actor.id+":"+prior.op];if(!a)fail("unavailable");if(prior.epoch!==actor.epoch)fail("epoch-conflict");return {op:a.op,status:statusOf(a,now)}}
   if(Object.values(db.admissions).some(x=>x.actor===actor.id&&["issued","pending"].includes(x.state)))fail("pending-exists");
   const op=randomId();if(!operationId(op)||Object.values(db.admissions).some(x=>x.op===op))fail("unavailable");
   db.admissions[actor.id+":"+op]={actor:actor.id,epoch:actor.epoch,op,binding:null,state:"issued",deadline:now+60};db.issuance[k]={op,epoch:actor.epoch};return {op,status:"issued"};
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




function createOperationServer(service,resolve){
 const allowed=new Set(["issue","register","request","recover","view","list","status","close"]),known=new Set(["request","request-fields","languages","content","review-reason","source-category","generation-conflict","source-stale","receipt-conflict","revision-conflict","owner-conflict","state-conflict","review-conflict","review-binding","operation-closed","confirmation","epoch-conflict","pending-exists","unregistered","admission-expired","limited"]);
 return {handle(context,p){try{
  const sid=resolve(context);if(typeof sid!=="string"||!sid)return {ok:false,code:"denied"};
  if(!p||typeof p!=="object"||Array.isArray(p)||!allowed.has(p.kind))return {ok:false,code:"invalid"};
  const key=Object.keys(p).sort().join(","),want={issue:"confirm,kind,nonce",view:"kind",list:"kind",register:"kind,request",request:"kind,request",recover:"kind,request",status:"kind,op",close:"confirm,kind,op"}[p.kind];if(key!==want)return {ok:false,code:"invalid"};
  const data=p.kind==="issue"?service.issue(sid,p.nonce,p.confirm):p.kind==="view"?service.view(sid):p.kind==="list"?service.list(sid):p.kind==="status"?service.status(sid,p.op):p.kind==="close"?service.close(sid,p.op,p.confirm):service[p.kind](sid,JSON.parse(JSON.stringify(p.request)));
  return {ok:true,data};
 }catch(e){return {ok:false,code:e.message==="denied"?"denied":known.has(e.message)?e.message:"unavailable"}}}};
}


function fixtureDigest(){const labels=new Map();return s=>{if(!labels.has(s))labels.set(s,(labels.size+1).toString(16).padStart(64,"0"));return labels.get(s)}}


function regression1020(hostFactory,serviceFactory,serverFactory,digestFactory){
 let seq=0;const gen=()=>"op-"+(++seq).toString(16).padStart(32,"0"),nonce=n=>"req-"+n.toString(16).padStart(32,"0"),fake="op-"+"f".repeat(32),digest=digestFactory();let host=hostFactory(),service=serviceFactory(host,digest,gen),api=serverFactory(service,s=>s),tick=100;
 const pass=[],fail=[],check=(n,v)=>(v?pass:fail).push(n),st=x=>x.data?.status??x.code,db=()=>JSON.parse(host.snapshot()),send=(sid,p)=>api.handle(sid,p),issue=(sid,n,confirm=true)=>send(sid,{kind:"issue",nonce:nonce(n),confirm}),status=(sid,op)=>send(sid,{kind:"status",op}),close=(sid,op,confirm=true)=>send(sid,{kind:"close",op,confirm}),list=sid=>send(sid,{kind:"list"}),call=(sid,kind,request)=>send(sid,{kind,request});
 function next(){tick+=60;host.setNow(tick)}
 const b={en:{title:"Demo",answer:"First"},zh:{title:"测试",answer:"模拟"},my:{title:"စမ်းသပ်",answer:"စမ်းသပ်ချက်"}},q=(action,op,expected,extra={})=>({action,op,id:"demo",expected,generation:1,confirm:true,...extra}),create=op=>q("create",op,0,{body:b,source:"guide",category:"General"});
 check("member cannot issue",st(issue("member",1))==="denied");check("low assurance cannot issue",st(issue("low",1))==="denied");check("arbitrary closure denied",st(close("author",fake))==="unknown"&&Object.keys(db().admissions).length===0);
 check("unknown mutation denied",st(call("author","request",create(fake)))==="unregistered");check("issue needs confirmation",st(issue("author",1,false))==="request");host.failNext();check("issue atomic rollback",st(issue("author",1))==="unavailable"&&Object.keys(db().issuance).length===0);
 const id=issue("author",1).data?.op;check("server issues ID",!!id&&st(status("author",id))==="issued");check("same nonce second session",issue("author2",1).data?.op===id);
 check("another nonce cannot issue while unresolved",st(issue("author",2))==="pending-exists");check("read still available",list("author2").data.pending[0].op===id);
 check("write quota across sessions",st(call("author2","register",create(id)))==="limited");check("other actor cannot see ID",st(status("other",id))==="unknown");check("other actor cannot close ID",st(close("other",id))==="unknown");
 next();check("unregistered issued ID blocked",st(call("author","request",create(id)))==="unregistered");check("issued ID expires at deadline",st(status("author",id))==="expired");
 check("expired issuance not replaced",st(issue("author",1))==="expired");check("expired registration denied",st(call("author","register",create(id)))==="admission-expired");
 check("confirmed closure required",st(close("author",id,false))==="confirmation");host.failNext();check("closure rollback",st(close("author",id))==="unavailable"&&db().closureAudit.length===0);check("close expired",st(close("author2",id))==="closed");check("closure limit separate",st(close("author",id))==="closed");check("close quota exhausted",st(close("author",id))==="limited");check("closure audit once",db().closureAudit.length===1);
 check("delayed original nonce no new ID",issue("author",1).data?.op===id&&Object.keys(db().admissions).length===1);
 next();const id2=issue("author",2).data.op;check("new nonce new ID",id2!==id);check("issued before registration cannot write",st(call("author","request",create(id2)))==="unregistered");check("register",st(call("author","register",create(id2)))==="pending");check("payload bound",st(call("author","request",{...create(id2),category:"Changed"}))==="receipt-conflict");host.failNext();check("create rollback",st(call("author","request",create(id2)))==="unavailable"&&db().audit.length===0&&st(status("author",id2))==="pending");check("create saved",st(call("author2","request",create(id2)))==="saved");check("quota exhausted after create",st(issue("author",3))==="limited");check("exact read recovery independent",st(call("author","recover",create(id2)))==="duplicate");
 next();check("old nonce after commit no new issue",issue("author",2).data.op===id2);check("duplicate execute",st(call("author","request",create(id2)))==="duplicate");check("committed close no reversal",st(close("author",id2))==="committed");
 function cycle(sid,n,action,rev,extra={}){next();const x=issue(sid,n).data?.op;const request=q(action,x,rev,extra);check(action+" issued",!!x);check(action+" registered",st(call(sid,"register",request))==="pending");check(action+" saved",st(call(sid,"request",request))==="saved");return request}
 cycle("author",3,"edit",1,{body:{...b,en:{title:"Demo",answer:"Second"}}});cycle("author",4,"submit",2);
 next();const rid=issue("reviewer",5).data.op,ret=q("return",rid,3,{reason:"Clarify"});check("reviewer register",st(call("reviewer","register",ret))==="pending");check("review reason bound",st(call("reviewer","request",{...ret,reason:"Changed"}))==="receipt-conflict");host.failNext();check("review rollback",st(call("reviewer","request",ret))==="unavailable"&&db().articles.demo.decisions.length===0);check("second reviewer session returns",st(call("reviewer2","request",ret))==="saved");
 cycle("author",6,"edit",4,{body:b});cycle("author",7,"submit",5);const approved=cycle("reviewer",8,"approve",6,{reason:"Reviewed"});
 check("full two review rounds",db().articles.demo.decisions.length===2&&db().articles.demo.submissions.length===2&&db().articles.demo.decisions[0].reason==="Clarify");check("review not publication",db().articles.demo.state==="reviewed"&&!db().articles.demo.publicationAllowed);check("seven unique writes",db().audit.length===7);check("closure audit separate",db().closureAudit.length===1);
 next();const id3=issue("author",9).data.op;host.rotate("author","author2");check("old session denied",st(status("author",id3))==="denied");check("new epoch discovers issued",list("author2").data.pending[0].op===id3);check("old nonce epoch blocked",st(issue("author2",9))==="epoch-conflict");check("new epoch cannot register old",st(call("author2","register",{...create(id3),id:"next"}))==="epoch-conflict");check("new epoch closes issued",st(close("author2",id3))==="closed");
 const s0=host.snapshot();host=hostFactory(s0);service=serviceFactory(host,digest,gen);api=serverFactory(service,s=>s);check("snapshot keeps closure",st(status("author2",id3))==="closed");check("snapshot keeps review receipt",st(call("reviewer","recover",approved))==="duplicate");
 const before=JSON.stringify([db().admissions,db().articles,db().receipts,db().audit,db().closureAudit]);for(let j=0;j<12;j++)status("author2",id3);check("read quota",st(status("author2",id3))==="limited");check("read leaves business data unchanged",JSON.stringify([db().admissions,db().articles,db().receipts,db().audit,db().closureAudit])===before);check("close independent of read quota",st(close("author2",id3))==="closed");check("no unknown fence created",Object.keys(db().admissions).length===9);check("no payload in admission",!JSON.stringify(db().admissions).includes("Clarify"));
 // Independent fixture for collision, admission quota rollback and read isolation.
 let calls=0;const collision="op-"+"c".repeat(32),hf=hostFactory(),sf=serviceFactory(hf,digestFactory(),()=>{calls++;return collision}),af=serverFactory(sf,x=>x),invoke=(sid,p)=>af.handle(sid,p),i=(sid,n)=>invoke(sid,{kind:"issue",nonce:nonce(n),confirm:true}),get=()=>JSON.parse(hf.snapshot());
 check("first collision fixture issuance",i("author",101).data?.op===collision);
 check("different actor same nonce cannot acquire colliding ID",st(i("other",101))==="unavailable"&&Object.keys(get().admissions).length===1&&Object.keys(get().issuance).length===1);
 check("collision consumes write attempt",get().quota["other:write"].count===1);
 check("same nonce replay avoids RNG",i("author2",101).data?.op===collision&&calls===2);
 hf.failNext();check("read does not consume business failure injection",st(invoke("author",{kind:"status",op:collision}))==="issued");
 check("next mutation still fails",st(invoke("author",{kind:"close",op:collision,confirm:true}))==="unavailable"&&get().closureAudit.length===0);
 check("failed close consumes independent quota",get().quota["author:close"].count===1);
 check("successful close after failure",st(invoke("author",{kind:"close",op:collision,confirm:true}))==="closed"&&get().closureAudit.length===1);
 check("closed nonce cannot allocate on replay",i("author",101).data?.op===collision&&calls===2);
 check("client supplied operation ID on issuance rejected",st(invoke("author",{kind:"issue",nonce:nonce(102),confirm:true,op:collision}))==="invalid");
 check("invalid nonce shape rejected",st(invoke("author",{kind:"issue",nonce:"not-a-nonce",confirm:true}))==="request");
 const restart=hostFactory(hf.snapshot());check("quota persists across host restart",JSON.parse(restart.snapshot()).quota["author:write"].count===4);
 return {passed:pass.length,pass,fail};
}
export {createFixtureHost,createDraftService,createOperationServer,fixtureDigest,regression1020};

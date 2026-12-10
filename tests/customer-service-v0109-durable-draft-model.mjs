// V0.10.9 offline-only transactional host and draft service. No network, live auth, or persistent database.
function createFixtureHost(serialized){
 const copy=x=>JSON.parse(JSON.stringify(x));
 let db=serialized?JSON.parse(serialized):{generation:1,release:"demo-release",revision:0,sources:{guide:{fingerprint:"demo-source-1",retired:false}},articles:{},receipts:{},audit:[],actors:{author:{role:"author",epoch:1,active:true},reviewer:{role:"reviewer",epoch:1,active:true},member:{role:"member",epoch:1,active:true},other:{role:"author",epoch:1,active:true}},sessions:{author:{actor:"author",epoch:1,aal:2,active:true,expires:999999},reviewer:{actor:"reviewer",epoch:1,aal:2,active:true,expires:999999},member:{actor:"member",epoch:1,aal:2,active:true,expires:999999},other:{actor:"other",epoch:1,aal:2,active:true,expires:999999},low:{actor:"author",epoch:1,aal:1,active:true,expires:999999},expired:{actor:"author",epoch:1,aal:2,active:true,expires:0}}};
 let fail=false,busy=false;
 return {transaction(fn){if(busy)throw Error("busy");busy=true;try{const next=copy(db);const result=fn(next,100);if(fail){fail=false;throw Error("simulated-storage-failure")}db=next;return copy(result)}finally{busy=false}},snapshot(){return JSON.stringify(db)},failNext(){fail=true},revoke(id){db.sessions[id].active=false},retire(id){db.sources[id].retired=true;db.revision++},advance(){db.generation++;db.revision++}};
}

function createDraftService(host){
 const copy=x=>JSON.parse(JSON.stringify(x)),fail=s=>{throw Error(s)},safeId=x=>typeof x==="string"&&/^[a-z][a-z0-9-]{0,63}$/.test(x)&&!["constructor","prototype","__proto__"].includes(x),own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k),exact=(o,ks)=>o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).sort().join(",")===ks.slice().sort().join(",");
 const keys=["en","zh","my"],validText=(s,n)=>typeof s==="string"&&s.trim().length>0&&s.length<=n;
 function identity(db,sid,now,roles){const s=typeof sid==="string"&&own(db.sessions,sid)?db.sessions[sid]:null;const a=s&&own(db.actors,s.actor)?db.actors[s.actor]:null;if(!s||!a||s.active!==true||a.active!==true||s.aal!==2||s.epoch!==a.epoch||s.expires<=now||!roles.includes(a.role))fail("denied");return {id:s.actor,role:a.role}}
 function body(input){if(!exact(input,keys))fail("languages");const result={};for(const k of keys){const x=input[k];if(!exact(x,["title","answer"])||!validText(x.title,200)||!validText(x.answer,4000))fail("content");result[k]={title:x.title.trim(),answer:x.answer.trim()}}return result}
 function activeSource(db,a){const s=own(db.sources,a.source)?db.sources[a.source]:null;if(!s||s.retired||a.generation!==db.generation||a.release!==db.release||a.fingerprint!==s.fingerprint)fail("source-stale");return s}
 function request(sid,r){
  if(!r||!["create","edit","submit","approve","return"].includes(r.action)||!safeId(r.id)||!safeId(r.op)||!Number.isSafeInteger(r.expected)||r.expected<0||!Number.isSafeInteger(r.generation)||r.generation<1||r.confirm!==true)fail("request");
  const writes=r.action==="create"||r.action==="edit",fields=["action","id","op","expected","generation","confirm",...(writes?["body"]:[]),...(r.action==="create"?["source","category"]:[])];
  if(!exact(r,fields))fail("request-fields");
  const b=writes?body(r.body):null;
  if(r.action==="create"&&(!safeId(r.source)||!validText(r.category,80)))fail("source-category");
  const canonical=JSON.stringify([r.action,r.id,r.expected,r.generation,b,r.source??null,r.category??null]);
  return host.transaction((db,now)=>{
   const actor=identity(db,sid,now,["approve","return"].includes(r.action)?["reviewer"]:["author"]);
   if(db.generation!==r.generation)fail("generation-conflict");
   let a=own(db.articles,r.id)?db.articles[r.id]:null;
   if(a)activeSource(db,a);
   const receiptKey=actor.id+":"+r.op;
   if(own(db.receipts,receiptKey)){const old=db.receipts[receiptKey];if(old.request!==canonical)fail("receipt-conflict");return {...old.result,status:"duplicate"}}
   if(r.action==="create"){
    if(a||r.expected!==0)fail("revision-conflict");
    const s=own(db.sources,r.source)?db.sources[r.source]:null;if(!s||s.retired)fail("source-stale");
    a={id:r.id,category:r.category.trim(),source:r.source,fingerprint:s.fingerprint,release:db.release,generation:db.generation,author:actor.id,revision:0,head:0,state:"draft",versions:[],review:null,publicationAllowed:false};
    db.articles[a.id]=a;
   }else{
    if(!a||a.revision!==r.expected)fail("revision-conflict");
    if(writes||r.action==="submit"){if(a.author!==actor.id)fail("owner-conflict");if(a.state!=="draft")fail("state-conflict")}
    else if(a.state!=="in-review"||a.author===actor.id)fail("review-conflict");
   }
   if(writes){a.head++;a.versions.push({version:a.head,body:b,author:actor.id,source:a.source,fingerprint:a.fingerprint,generation:a.generation});a.state="draft";a.review=null}
   if(r.action==="submit"){a.state="in-review";a.review=null}
   if(r.action==="approve"){a.state="reviewed";a.review={reviewer:actor.id,version:a.head,outcome:"approved"}}
   if(r.action==="return"){a.state="draft";a.review={reviewer:actor.id,version:a.head,outcome:"returned"}}
   a.revision++;db.revision++;const result={status:"saved",id:a.id,revision:a.revision,version:a.head,state:a.state,generation:a.generation};
   db.receipts[receiptKey]={request:canonical,result};db.audit.push({seq:db.revision,actor:actor.id,action:r.action,id:a.id,revision:a.revision,version:a.head,op:r.op});return result;
  })
 }
 function view(sid){return host.transaction((db,now)=>{const actor=identity(db,sid,now,["author","reviewer"]);return {actor:actor.id,role:actor.role,generation:db.generation,revision:db.revision,articles:Object.values(db.articles).map(a=>({...copy(a),sourceActive:!!db.sources[a.source]&&!db.sources[a.source].retired&&a.generation===db.generation&&a.release===db.release&&a.fingerprint===db.sources[a.source].fingerprint})),sources:Object.entries(db.sources).map(([id,s])=>({id,retired:s.retired})),audit:db.audit.map(x=>copy(x))}})}
 return {request,view,memberLookup:()=>null};
}

function runDraftRegression(){
 let h=createFixtureHost(),s=createDraftService(h),ok=[],failed=[];const check=(name,fn)=>{try{if(fn()!==true)throw Error("false");ok.push(name)}catch(e){failed.push({name,error:String(e)})}},denied=(fn,code)=>{try{fn();return false}catch(e){return e.message===code}};
 const b={en:{title:"Test EN",answer:"Synthetic guidance"},zh:{title:"测试",answer:"模拟说明"},my:{title:"စမ်းသပ်",answer:"စမ်းသပ်ချက်"}},r=(action,expected,op,extra={})=>({action,id:"demo-guide",expected,op,generation:1,confirm:true,...extra}),create=r("create",0,"create-one",{source:"guide",category:"General",body:b});
 check("signed out denied",()=>denied(()=>s.view("out"),"denied"));check("member view denied",()=>denied(()=>s.view("member"),"denied"));check("low AAL denied",()=>denied(()=>s.request("low",create),"denied"));check("expired denied",()=>denied(()=>s.request("expired",create),"denied"));check("reviewer create denied",()=>denied(()=>s.request("reviewer",create),"denied"));check("confirmation",()=>denied(()=>s.request("author",{...create,confirm:false}),"request"));check("role injection",()=>denied(()=>s.request("author",{...create,role:"author"}),"request-fields"));check("missing language",()=>denied(()=>s.request("author",{...create,body:{en:b.en}}),"languages"));check("invalid content",()=>denied(()=>s.request("author",{...create,body:{...b,en:{title:" ",answer:"a"}}}),"content"));check("unsafe id",()=>denied(()=>s.request("author",{...create,id:"constructor"}),"request"));check("unknown source",()=>denied(()=>s.request("author",{...create,source:"missing"}),"source-stale"));check("create",()=>s.request("author",create).revision===1);check("duplicate",()=>s.request("author",create).status==="duplicate");check("receipt changed payload",()=>denied(()=>s.request("author",{...create,category:"Changed"}),"receipt-conflict"));check("no duplicate audit",()=>s.view("author").audit.length===1);check("immutable detached view",()=>{const v=s.view("author");v.articles[0].versions[0].body.en.title="altered";return s.view("author").articles[0].versions[0].body.en.title==="Test EN"});check("other author cannot edit",()=>denied(()=>s.request("other",r("edit",1,"other-edit",{body:b})),"owner-conflict"));const edit=r("edit",1,"edit-one",{body:{...b,en:{title:"Updated",answer:"Synthetic update"}}});
 check("failure rollback",()=>{const before=h.snapshot();h.failNext();return denied(()=>s.request("author",edit),"simulated-storage-failure")&&h.snapshot()===before});check("edit",()=>s.request("author",edit).version===2);check("stale second client",()=>denied(()=>createDraftService(h).request("author",r("edit",1,"stale-edit",{body:b})),"revision-conflict"));check("old version preserved",()=>s.view("author").articles[0].versions[0].body.en.title==="Test EN");check("restore serialized host",()=>{h=createFixtureHost(h.snapshot());s=createDraftService(h);return s.view("author").articles[0].head===2});check("receipt survives restore",()=>s.request("author",edit).status==="duplicate");check("submit",()=>s.request("author",r("submit",2,"submit-one")).state==="in-review");check("edit during review denied",()=>denied(()=>s.request("author",r("edit",3,"bad-edit",{body:b})),"state-conflict"));check("self approve denied",()=>denied(()=>s.request("author",r("approve",3,"self-review")),"denied"));check("reviewer returns",()=>s.request("reviewer",r("return",3,"return-one")).state==="draft");check("resubmit",()=>s.request("author",r("submit",4,"submit-two")).state==="in-review");check("stale review denied",()=>denied(()=>s.request("reviewer",r("approve",3,"stale-review")),"revision-conflict"));check("separate reviewer approval",()=>s.request("reviewer",r("approve",5,"approve-one")).state==="reviewed");check("review exact version",()=>s.view("reviewer").articles[0].review.version===2);check("review not publish",()=>s.view("reviewer").articles[0].publicationAllowed===false&&s.memberLookup()===null);check("publish action absent",()=>denied(()=>s.request("reviewer",r("publish",6,"publish-one")),"request"));check("review duplicate",()=>s.request("reviewer",r("approve",5,"approve-one")).status==="duplicate");check("retired source blocks receipt",()=>{h.retire("guide");return denied(()=>s.request("reviewer",r("approve",5,"approve-one")),"source-stale")});check("retired history retained",()=>{const a=s.view("author").articles[0];return !a.sourceActive&&a.versions.length===2});check("generation advances deny old requests",()=>{h.advance();return denied(()=>s.request("author",create),"generation-conflict")});check("revoked session",()=>{h.revoke("author");return denied(()=>s.view("author"),"denied")});check("audit count",()=>s.view("reviewer").audit.length===6);
 return {passed:ok.length,failed,checks:ok};
}
export {createFixtureHost,createDraftService,runDraftRegression};

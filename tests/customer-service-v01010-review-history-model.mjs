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
 return {request,view,memberLookup:()=>null};
}


function regression1010(){
 let h=createFixtureHost(),svc=createDraftService(h),pass=[],fail=[];const check=(n,f)=>{try{if(f()!==true)throw Error("false");pass.push(n)}catch(e){fail.push([n,e.message])}},denied=(f,e)=>{try{f();return false}catch(x){return x.message===e}};
 const body={en:{title:"Demo",answer:"First"},zh:{title:"测试",answer:"模拟"},my:{title:"စမ်းသပ်",answer:"စမ်းသပ်ချက်"}}, req=(action,expected,op,x={})=>({action,expected,op,id:"guide-one",generation:1,confirm:true,...x}),create=req("create",0,"create",{body,source:"guide",category:"Demo"}),ret=req("return",2,"return",{reason:"Clarify instruction"}),approve=req("approve",5,"approve",{reason:"Reviewed updated version"}),a=()=>svc.view("author").articles[0],op=(id,r)=>svc.request(id,r);
 check("member denied",()=>denied(()=>svc.view("member"),"denied"));check("low assurance denied",()=>denied(()=>op("low",create),"denied"));check("create",()=>op("author",create).revision===1);check("submit first round",()=>op("author",req("submit",1,"submit")).state==="in-review");check("submission pinned",()=>a().submissions[0].version===1&&a().submissions[0].revision===2);check("missing reason denied",()=>denied(()=>op("reviewer",req("return",2,"bad")),"request-fields"));check("blank reason denied",()=>denied(()=>op("reviewer",{...ret,reason:" "}),"review-reason"));check("self review denied",()=>denied(()=>op("author",ret),"denied"));check("failed decision atomic",()=>{const snap=h.snapshot();h.failNext();return denied(()=>op("reviewer",ret),"simulated-storage-failure")&&h.snapshot()===snap});check("return with reason",()=>op("reviewer",ret).state==="draft"&&a().decisions[0].reason==="Clarify instruction");check("duplicate return",()=>op("reviewer",ret).status==="duplicate");check("modified reason denied",()=>denied(()=>op("reviewer",{...ret,reason:"Changed"}),"receipt-conflict"));check("duplicate decision not appended",()=>a().decisions.length===1);check("edit after return",()=>op("author",req("edit",3,"edit",{body:{...body,en:{title:"Demo",answer:"Second"}}})).version===2);check("old content and review retained",()=>a().versions[0].body.en.answer==="First"&&a().decisions[0].version===1);check("resubmit second round",()=>op("author",req("submit",4,"resubmit")).revision===5&&a().submissions.length===2);check("stale review denied",()=>denied(()=>op("reviewer",req("approve",2,"stale",{reason:"Old"})),"revision-conflict"));check("approval",()=>op("reviewer",approve).state==="reviewed");check("two decisions retained",()=>a().decisions.length===2&&a().decisions[0].outcome==="returned"&&a().decisions[1].outcome==="approved");check("exact round/version binding",()=>a().decisions[1].round===2&&a().decisions[1].version===2&&a().decisions[1].submissionRevision===5&&a().decisions[1].decisionRevision===6);check("review not live",()=>a().publicationAllowed===false&&svc.memberLookup()===null);check("detached history",()=>{const v=a();v.decisions[0].reason="tamper";return a().decisions[0].reason==="Clarify instruction"});check("restart retains both rounds",()=>{h=createFixtureHost(h.snapshot());svc=createDraftService(h);return a().decisions.length===2&&a().submissions.length===2});check("restart receipt",()=>op("reviewer",approve).status==="duplicate");check("no extra audits",()=>svc.view("reviewer").audit.length===6);check("retirement blocks old receipt",()=>{h.retire("guide");return denied(()=>op("reviewer",approve),"source-stale")});check("retired history retained",()=>a().decisions.length===2&&!a().sourceActive);check("generation conflict",()=>{h.advance();return denied(()=>op("author",create),"generation-conflict")});check("revoked reviewer",()=>{h.revoke("reviewer");return denied(()=>svc.view("reviewer"),"denied")});return {passed:pass.length,pass,fail}
}
export {createFixtureHost,createDraftService,regression1010};

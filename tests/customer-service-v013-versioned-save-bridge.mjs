// V0.13 offline-only V0.12 catalog -> versioned save bridge.
// Not a runtime authorization boundary or production transport. No network/storage.
// The existing V0.10.24 trusted gateway must validate every request server-side.
const LANG=["zh","en","my"];
const fail=c=>{throw Error(c)};
const plain=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const exact=(o,keys)=>plain(o)&&Object.keys(o).sort().join(",")===keys.slice().sort().join(",");
const validId=x=>typeof x==="string"&&/^[a-z][a-z0-9-]{0,63}$/.test(x)&&!["constructor","prototype","__proto__"].includes(x);
const text=(v,n)=>{if(typeof v!=="string"||!v.trim()||v.trim().length>n)fail("content");return v.trim()};
const integer=(v,min)=>Number.isSafeInteger(v)&&v>=min;
function body(input){if(!exact(input,LANG))fail("languages");return Object.fromEntries(LANG.map(l=>{const t=input[l];if(!exact(t,["title","answer"]))fail("content");return [l,{title:text(t.title,160),answer:text(t.answer,4000)}]}))}
function catalogManifest(rows){
 if(!Array.isArray(rows)||rows.length!==24)fail("catalog-count");const seen=new Set();
 return rows.map(a=>{if(!plain(a)||!validId(a.id)||seen.has(a.id)||a.state!=="draft"||a.publication_allowed!==false||a.review_required!==true)fail("catalog-state");seen.add(a.id);
 const s=a.source;if(!plain(s)||typeof s.path!=="string"||!s.path||!(/^[a-f0-9]{40}$/.test(s.commit))||!(/^[a-f0-9]{40}$/.test(s.git_blob))||!integer(s.line_start,1)||!integer(s.line_end,s.line_start))fail("source");
 return {id:a.id,category:text(a.category,80),body:body(a.content),source:{path:s.path,commit:s.commit,blob:s.git_blob,from:s.line_start,to:s.line_end},publicationAllowed:false,reviewRequired:true};
 })
}
function selectHead(view,id,expected,generation){
 if(!plain(view)||!Array.isArray(view.articles)||!integer(view.generation,1)||view.generation!==generation)fail("generation-conflict");
 if(view.role!=="author")fail("role");
 const matches=view.articles.filter(a=>a.id===id);if(matches.length!==1)fail("article");
 const a=matches[0];if(!validId(id)||a.author!==view.actor||a.generation!==generation||a.sourceActive!==true||a.publicationAllowed!==false||a.state!=="draft")fail("article-state");
 if(!integer(expected,1)||a.revision!==expected)fail("revision-conflict");
 if(!integer(a.head,1)||!Array.isArray(a.versions)||a.versions.filter(v=>v.version===a.head).length!==1)fail("history");
 return a;
}
function versionBody(a,v){const rows=a.versions.filter(x=>x.version===v);if(rows.length!==1||rows[0].generation!==a.generation||rows[0].source!==a.source||rows[0].fingerprint!==a.fingerprint)fail("history");return body(rows[0].body)}
function editPlan(view,{id,expected,generation,language,title,answer}){
 const a=selectHead(view,id,expected,generation);if(!LANG.includes(language))fail("language");const next=versionBody(a,a.head);
 next[language]={title:text(title,160),answer:text(answer,4000)};if(JSON.stringify(next)===JSON.stringify(versionBody(a,a.head)))fail("no-change");
 return {action:"edit",id,expected,generation,body:next};
}
function restorePlan(view,{id,expected,generation,version,confirm}){
 if(confirm!==true)fail("confirmation");const a=selectHead(view,id,expected,generation);if(!integer(version,1)||version>=a.head)fail("history");
 const next=versionBody(a,version);if(JSON.stringify(next)===JSON.stringify(versionBody(a,a.head)))fail("no-change");return {action:"edit",id,expected,generation,body:next};
}
function requestFor(plan,op){
 if(!exact(plan,["action","id","expected","generation","body"])||plan.action!=="edit"||!validId(plan.id)||!integer(plan.expected,1)||!integer(plan.generation,1)||typeof op!=="string"||!/^op-[a-f0-9]{32}$/.test(op))fail("request");
 return {action:"edit",id:plan.id,expected:plan.expected,generation:plan.generation,body:body(plan.body),op,confirm:true};
}
function historyView(view,id){
 if(!plain(view)||!Array.isArray(view.articles)||!["author","reviewer"].includes(view.role))fail("view");
 const a=view.articles.find(x=>x.id===id);if(!a||a.sourceActive!==true||a.publicationAllowed!==false||a.generation!==view.generation)fail("article");
 if(!Array.isArray(a.versions)||!Array.isArray(a.submissions)||!Array.isArray(a.decisions))fail("history");
 return {id:a.id,revision:a.revision,head:a.head,state:a.state,publicationAllowed:false,versions:a.versions.map(v=>({version:v.version,body:versionBody(a,v.version)})),submissions:JSON.parse(JSON.stringify(a.submissions)),decisions:JSON.parse(JSON.stringify(a.decisions))};
}
function regressionBridge(H,G,D,catalog){
 let count=0,checks=[];const check=(n,v)=>{if(!v)fail("test: "+n);checks.push(n)},reject=(n,f,c)=>{let actual;try{f()}catch(e){actual=e.message}check(n,actual===c)};
 const manifest=catalogManifest(catalog);check("24 exact catalog records",manifest.length===24);check("72 draft languages",manifest.every(a=>Object.keys(a.body).length===3&&!a.publicationAllowed&&a.reviewRequired));check("unique IDs",new Set(manifest.map(a=>a.id)).size===24);
 reject("published entry rejected",()=>catalogManifest([{...catalog[0],publication_allowed:true},...catalog.slice(1)]),"catalog-state");reject("duplicate entry rejected",()=>catalogManifest([catalog[0],catalog[0],...catalog.slice(2)]),"catalog-state");reject("bad source rejected",()=>catalogManifest([{...catalog[0],source:{...catalog[0].source,commit:"bad"}},...catalog.slice(1)]),"source");reject("missing entry rejected",()=>catalogManifest(catalog.slice(1)),"catalog-count");
 const h=H(),digest=D(),seq=()=> (++count).toString(16).padStart(32,"0");let tick=100,g=G(h,digest,()=>"op-"+seq(),()=>"req-"+seq(),()=>"grant-"+seq().padStart(64,"0"),x=>x);
 const call=(sid,kind,fields={})=>g.handle(sid,{kind,...fields}),status=x=>x.data?.status??x.code,db=()=>JSON.parse(h.snapshot()),next=()=>h.setNow(tick+=60);
 function admit(sid){next();const m=call(sid,"mint",{intent:"intent-"+seq(),confirm:true});if(status(m)!=="granted")fail("mint");const p=call(sid,"prepare",{grantId:m.data.grantId,confirm:true});if(status(p)!=="prepared")fail("prepare");const i=call(sid,"issue",{nonce:p.data.nonce,confirm:true});if(status(i)!=="issued")fail("issue");return i.data.op}
 function cycle(sid,fields){const req={...fields,op:admit(sid),confirm:true};if(status(call(sid,"register",{request:req}))!=="pending")fail("register");return {req,result:call(sid,"request",{request:req})}}
 const initial={zh:{title:"模拟标题",answer:"模拟正文"},en:{title:"Fixture title",answer:"Fixture answer"},my:{title:"စမ်းသပ်",answer:"စမ်းသပ်ချက်"}};
 const first=cycle("author",{action:"create",id:"demo",expected:0,generation:1,body:initial,source:"guide",category:"General"});check("fixture create",status(first.result)==="saved");
 let v=call("author","view").data;const old=JSON.stringify(v.articles[0].versions);
 const p=editPlan(v,{id:"demo",expected:1,generation:1,language:"zh",title:"修改标题",answer:"修改正文"});
 check("single-language preservation",JSON.stringify(p.body.en)===JSON.stringify(initial.en)&&JSON.stringify(p.body.my)===JSON.stringify(initial.my));check("snapshot untouched",JSON.stringify(v.articles[0].versions)===old);
 reject("wrong generation",()=>editPlan(v,{id:"demo",expected:1,generation:2,language:"zh",title:"a",answer:"b"}),"generation-conflict");
 reject("wrong revision",()=>editPlan(v,{id:"demo",expected:2,generation:1,language:"zh",title:"a",answer:"b"}),"revision-conflict");
 reject("bad language",()=>editPlan(v,{id:"demo",expected:1,generation:1,language:"x",title:"a",answer:"b"}),"language");
 reject("no change",()=>editPlan(v,{id:"demo",expected:1,generation:1,language:"zh",...initial.zh}),"no-change");
 reject("long title",()=>editPlan(v,{id:"demo",expected:1,generation:1,language:"zh",title:"a".repeat(161),answer:"b"}),"content");
 reject("other author",()=>editPlan({...v,actor:"other"},{id:"demo",expected:1,generation:1,language:"zh",title:"a",answer:"b"}),"article-state");
 reject("reviewer cannot plan edit",()=>editPlan({...v,role:"reviewer"},{id:"demo",expected:1,generation:1,language:"zh",title:"a",answer:"b"}),"role");
 reject("invalid op",()=>requestFor(p,"bad"),"request");
 const req=requestFor(p,admit("author"));check("register",status(call("author","register",{request:req}))==="pending");check("save version 2",status(call("author","request",{request:req}))==="saved");check("read-only exact recovery",status(call("author2","recover",{request:req}))==="duplicate");check("audit no duplicate",db().audit.length===2);
 v=call("author2","view").data;check("version 1 immutable",JSON.stringify(v.articles[0].versions[0].body.zh)===JSON.stringify(initial.zh));
 const stale=cycle("author",p);check("server rejects stale revision",status(stale.result)==="revision-conflict");check("stale no extra version",db().articles.demo.versions.length===2);check("close rejected pending op",status(call("author","close",{op:stale.req.op,confirm:true}))==="closed");
 reject("restore explicit confirm",()=>restorePlan(v,{id:"demo",expected:2,generation:1,version:1,confirm:false}),"confirmation");
 reject("restore head denied",()=>restorePlan(v,{id:"demo",expected:2,generation:1,version:2,confirm:true}),"history");
 const restore=restorePlan(v,{id:"demo",expected:2,generation:1,version:1,confirm:true});check("restore is new edit",restore.action==="edit"&&restore.expected===2);check("restore commits",status(cycle("author",restore).result)==="saved");check("restore append-only",db().articles.demo.head===3&&db().articles.demo.versions[1].body.zh.title==="修改标题"&&db().articles.demo.versions[2].body.zh.title===initial.zh.title);
 check("submit",status(cycle("author",{action:"submit",id:"demo",expected:3,generation:1}).result)==="saved");
 check("reviewer approve",status(cycle("reviewer",{action:"approve",id:"demo",expected:4,generation:1,reason:"模拟复核"}).result)==="saved");
 const hist=historyView(call("reviewer","view").data,"demo");check("history retained",hist.versions.length===3&&hist.submissions.length===1&&hist.decisions.length===1);check("reviewed still unpublished",hist.state==="reviewed"&&!hist.publicationAllowed);
 check("member blocked",status(call("member","view"))==="denied");check("low MFA blocked",status(call("low","view"))==="denied");
 const restarted=H(h.snapshot());g=G(restarted,digest,()=>"op-"+seq(),()=>"req-"+seq(),()=>"grant-"+seq().padStart(64,"0"),x=>x);check("simulated restart history",historyView(call("author2","view").data,"demo").versions.length===3);
 restarted.retire("guide");reject("retired source hidden in history projection",()=>historyView(call("author2","view").data,"demo"),"article");
 return {passed:checks.length,checks};
}
export {catalogManifest,editPlan,restorePlan,requestFor,historyView,regressionBridge};

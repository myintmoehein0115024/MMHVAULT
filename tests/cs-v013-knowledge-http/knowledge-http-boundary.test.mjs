import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createKnowledgeHttpBoundary} from "./knowledge-http-boundary.mjs";
import {createFixtureHost,createTrustedBoundary,fixtureDigest} from "../customer-service-v01024-trusted-boundary-model.mjs";
import {catalogManifest,editPlan,restorePlan,requestFor} from "../customer-service-v013-versioned-save-bridge.mjs";

const origin="https://knowledge.example.invalid",url=origin+"/staff/admin/knowledge";
const A="10000000-0000-4000-8000-000000000001",R="10000000-0000-4000-8000-000000000002",B="10000000-0000-4000-8000-000000000003";
const AS="20000000-0000-4000-8000-000000000001",RS="20000000-0000-4000-8000-000000000002",BS="20000000-0000-4000-8000-000000000003";
const initial={zh:{title:"模拟",answer:"模拟正文"},en:{title:"Fixture",answer:"Example"},my:{title:"စမ်းသပ်",answer:"စမ်းသပ်ချက်"}};
const seed=JSON.parse(createFixtureHost().snapshot());
for(const [actor,session,role] of [[A,AS,"author"],[R,RS,"reviewer"],[B,BS,"author"]]){
 seed.actors[actor]={role,epoch:1,active:true};
 seed.sessions[session]={actor,epoch:1,aal:2,active:true,expires:999999};
}
const host=createFixtureHost(JSON.stringify(seed));let counter=0,tick=100;
const seq=n=>(++counter).toString(16).padStart(n,"0");
const gateway=createTrustedBoundary(host,fixtureDigest(),()=> "op-"+seq(32),()=> "req-"+seq(32),()=> "grant-"+seq(64),x=>x);
const authority=(actorId,sessionId,role,reviewScope=[])=>({verified:true,active:true,aal:2,actorId,sessionId,epoch:1,role,reviewScope});
let verifyCalls=0,dispatchCalls=0,mode="normal",recoveredRequest=null;
const verifyAuthority=async context=>{
 verifyCalls++;assert.equal(context.trustedBoundary,true);
 switch(context.accessToken){
  case "author.x.y":return authority(A,AS,"author");
  case "reviewer.x.y":return authority(R,RS,"reviewer",["demo"]);
  case "other.x.y":return authority(B,BS,"author");
  case "low.x.y":return {...authority(A,AS,"author"),aal:1};
  case "revoked.x.y":return {...authority(A,AS,"author"),active:false};
  case "member.x.y":return {...authority(A,AS,"author"),role:"member"};
  default:return {verified:false};
 }
};
const dispatch=async ({principal,packet})=>{
 dispatchCalls++;
 assert.equal(principal.accessToken,undefined);
 assert.ok(Object.isFrozen(principal));
 if(mode==="wrong-receipt")return {ok:true,data:{status:"saved",id:"unexpected",revision:2,generation:1,version:2,state:"draft",secret:"private-fixture-marker"}};
 if(mode==="error"){throw Error("PRIVATE_DIAGNOSTIC")}
 if(mode==="rate")return {ok:false,code:"limited",private:"PRIVATE_DIAGNOSTIC"};
 if(mode==="invalid-view")return {ok:true,data:{actor:B,role:"author",generation:1,revision:0,articles:[],private:"PRIVATE_DIAGNOSTIC"}};
 const res=gateway.handle(principal.sessionId,packet);
 if(mode==="lost"&&packet.kind==="request"){mode="normal";throw Error("PRIVATE_LOST_AFTER_COMMIT")}
 // The fixture is not a production scoped DB, so for explicit integration tests only
 // project its broad offline model at the trusted dispatch seam. A separate unscoped
 // case exercises the HTTP guard below. Real scopes must be enforced by SQL/runtime.
 if(packet.kind==="view"&&res.ok&&mode!=="broad"){
  const d=res.data;d.articles=d.articles.filter(a=>principal.role==="author"?a.author===principal.actorId:principal.reviewScope.includes(a.id));
 }
 return res;
};
const config={enabled:true,approvedRuntime:true,reviewedIsolation:true,approvedAdmin:true,origin,verifyAuthority,dispatch};
const handle=createKnowledgeHttpBoundary(config);
function req(packet,token="author.x.y",opts={}){
 const {headers={},method="POST",target=url,body=JSON.stringify(packet)}=opts;
 return new Request(target,{method,headers:{Origin:origin,"Content-Type":"application/json",Authorization:"Bearer "+token,...headers},...(method==="POST"?{body}:{})});
}
async function call(packet,token="author.x.y",opts={},handler=handle){
 const r=await handler(req(packet,token,opts));return {status:r.status,headers:r.headers,body:await r.json()};
}
const code=async(p,t,o)=> (await call(p,t,o)).body.code;
let passed=0;
async function test(name,f){await f();passed++;console.log("PASS "+name)}
const eq=assert.equal;
const view=token=>call({kind:"view"},token);
const snapshot=()=>JSON.parse(host.snapshot());
const advance=()=>host.setNow(tick+=60);
async function admit(token){
 advance();const m=(await call({kind:"mint",intent:"intent-"+seq(32),confirm:true},token)).body;
 eq(m.data.status,"granted");
 const p=(await call({kind:"prepare",grantId:m.data.grantId,confirm:true},token)).body;
 eq(p.data.status,"prepared");
 const i=(await call({kind:"issue",nonce:p.data.nonce,confirm:true},token)).body;
 eq(i.data.status,"issued");return i.data.op;
}
async function cycle(token,fields){
 const r={...fields,confirm:true,op:await admit(token)};
 eq((await call({kind:"register",request:r},token)).body.data.status,"pending");
 return {request:r,result:await call({kind:"request",request:r},token)};
}

await test("current Admin actual 24/72 draft catalog matches prior source pins without publishing",async()=>{
 const admin=readFileSync(new URL("../../admin.html",import.meta.url),"utf8");
 const matched=admin.split(/\r?\n/).map(l=>l.trim()).filter(l=>l.startsWith("const catalog=[")&&l.endsWith("];"));
 eq(matched.length,1);
 const rows=catalogManifest(JSON.parse(matched[0].slice("const catalog=".length,-1)));
 const audit=JSON.parse(readFileSync(new URL("../../knowledge-drafts/customer-service-v013-source-freshness-94f79ba.json",import.meta.url),"utf8"));
 eq(rows.length,24);eq(audit.articles.length,24);eq(audit.languageCount,72);
 for(const row of rows){const a=audit.articles.find(a=>a.id===row.id);assert.ok(a);eq(a.source.historicalBlob,row.source.blob);eq(a.source.historicalCommit,row.source.commit);eq(a.source.path,row.source.path);assert.ok(!a.publicationAllowed&&a.reviewRequired&&!a.semanticVerified&&!row.publicationAllowed&&row.reviewRequired)}
});
await test("default closed without verifier or dispatch",async()=>eq((await call({kind:"view"},"author.x.y",{},createKnowledgeHttpBoundary())).status,503));
await test("missing individual approval never verifies",async()=>{for(const key of ["enabled","approvedRuntime","reviewedIsolation","approvedAdmin"]){const before=verifyCalls;eq((await call({kind:"view"},"author.x.y",{},createKnowledgeHttpBoundary({...config,[key]:false}))).status,503);eq(verifyCalls,before)}});
await test("wrong path denied",async()=>eq((await call({kind:"view"},undefined,{target:origin+"/else"})).status,404));
await test("GET and OPTIONS rejected",async()=>{for(const method of ["GET","OPTIONS"])eq((await call({kind:"view"},undefined,{method})).status,403)});
await test("wrong Origin and cross-site rejected",async()=>{eq(await code({kind:"view"},undefined,{headers:{Origin:"https://other.invalid"}}),"denied");eq(await code({kind:"view"},undefined,{headers:{"Sec-Fetch-Site":"cross-site"}}),"denied")});
await test("missing/malformed bearer denied",async()=>{eq(await code({kind:"view"},"invalid"),"denied");eq(await code({kind:"view"},undefined,{headers:{Authorization:""}}),"denied")});
await test("unrecognized MIME and compressed body denied",async()=>{eq(await code({kind:"view"},undefined,{headers:{"Content-Type":"text/plain"}}),"denied");eq(await code({kind:"view"},undefined,{headers:{"Content-Encoding":"gzip"}}),"denied")});
await test("malformed or oversize JSON denied before verify",async()=>{const before=verifyCalls;eq(await code({},undefined,{body:"{"}),"invalid");eq(await code({},undefined,{body:"x".repeat(65537)}),"invalid");eq(verifyCalls,before)});
await test("missing and extra authority fields fail closed",async()=>{eq(await code({kind:"view",role:"author"}),"invalid");eq(await code({kind:"view",actorId:A,sessionId:AS}),"invalid")});
await test("publish, delete, AI and member lookup not routed",async()=>{const before=dispatchCalls;for(const kind of ["publish","delete","retire","ai","memberLookup"])eq(await code({kind}),"invalid");eq(dispatchCalls,before)});
await test("member, low challenge, revoked and unknown credentials denied",async()=>{const n=dispatchCalls;for(const t of ["member.x.y","low.x.y","revoked.x.y","unknown.x.y"])eq(await code({kind:"view"},t),"denied");eq(dispatchCalls,n)});
await test("valid author view returns no-store and no raw audit",async()=>{const r=await view("author.x.y");eq(r.status,200);eq(r.body.data.actor,A);eq(r.body.data.publicationAllowed,false);eq(r.body.data.audit,undefined);assert.match(r.headers.get("Cache-Control"),/no-store/);eq(r.headers.get("Access-Control-Allow-Origin"),null)});
await test("real prior fixture create via HTTP protocol stays draft",async()=>{const r=await cycle("author.x.y",{action:"create",id:"demo",expected:0,generation:1,body:initial,source:"guide",category:"General"});eq(r.result.body.data.state,"draft");eq(r.result.body.data.publicationAllowed,false);eq(r.result.body.data.op,r.request.op);eq(snapshot().audit.length,1)});
await test("malformed languages, client actor, publication flag, and unconfirmed mutation denied",async()=>{const base={action:"edit",id:"demo",expected:1,generation:1,op:"op-"+"a".repeat(32),body:initial,confirm:true};const n=dispatchCalls;for(const request of [{...base,actor:A},{...base,publicationAllowed:true},{...base,confirm:false},{...base,body:{en:initial.en,zh:initial.zh}},{...base,body:{...initial,zh:{title:"x".repeat(161),answer:"a"}}}])eq(await code({kind:"request",request}),"invalid");eq(dispatchCalls,n)});
await test("reviewer cannot edit, author cannot approve, reviewer cannot approve unassigned id",async()=>{const base={id:"demo",expected:1,generation:1,op:"op-"+"a".repeat(32),confirm:true};const n=dispatchCalls;eq(await code({kind:"register",request:{...base,action:"edit",body:initial}},"reviewer.x.y"),"denied");eq(await code({kind:"request",request:{...base,action:"approve",reason:"fixture"}}),"denied");eq(await code({kind:"request",request:{...base,id:"outside",action:"approve",reason:"fixture"}},"reviewer.x.y"),"denied");eq(dispatchCalls,n)});
await test("unscoped author response rejected instead of leaking article",async()=>{mode="broad";const r=await view("other.x.y");mode="normal";eq(r.status,503);assert.ok(!JSON.stringify(r.body).includes("模拟"))});
await test("prior versioned bridge edit uses projected live snapshot, exact lost-response recovery",async()=>{advance();const v=(await view("author.x.y")).body.data;const p=editPlan(v,{id:"demo",expected:1,generation:1,language:"zh",title:"更新",answer:"更新的正文"});const q=requestFor(p,await admit("author.x.y"));recoveredRequest=q;eq((await call({kind:"register",request:q})).body.data.status,"pending");mode="lost";const lost=await call({kind:"request",request:q});eq(lost.status,503);eq(snapshot().articles.demo.head,2);const recover=await call({kind:"recover",request:q});eq(recover.body.data.status,"duplicate");eq(recover.body.data.op,q.op);eq(snapshot().audit.length,2);const bad=await call({kind:"recover",request:{...q,body:{...q.body,zh:{title:"不一致",answer:"不一致"}}}});eq(bad.body.code,"receipt-conflict");eq(snapshot().audit.length,2);eq(snapshot().articles.demo.versions[1].body.en.answer,initial.en.answer)});
await test("separate author cannot recover another operation",async()=>{assert.ok(recoveredRequest);eq((await call({kind:"recover",request:recoveredRequest},"other.x.y")).body.data.status,"not-found");eq(snapshot().audit.length,2)});
await test("prior bridge restore appends a version without erasing history",async()=>{advance();const v=(await view("author.x.y")).body.data;const plan=restorePlan(v,{id:"demo",expected:2,generation:1,version:1,confirm:true});const q=requestFor(plan,await admit("author.x.y"));eq((await call({kind:"register",request:q})).body.data.status,"pending");eq((await call({kind:"request",request:q})).body.data.version,3);const a=snapshot().articles.demo;eq(a.versions[1].body.zh.title,"更新");eq(a.versions[2].body.zh.title,"模拟")});
await test("submit and independent reviewer approve remain unpublished",async()=>{const s=await cycle("author.x.y",{action:"submit",id:"demo",expected:3,generation:1});eq(s.result.body.data.state,"in-review");const r=await cycle("reviewer.x.y",{action:"approve",id:"demo",expected:4,generation:1,reason:"synthetic review"});eq(r.result.body.data.state,"reviewed");eq(r.result.body.data.publicationAllowed,false);eq(snapshot().articles.demo.publicationAllowed,false);eq(snapshot().articles.demo.decisions.length,1)});
await test("fresh view and pending discovery do not emit raw secrets or audit",async()=>{advance();const v=await view("reviewer.x.y");eq(v.body.data.articles[0].head,3);eq(v.body.data.articles[0].decisions,undefined);const list=await call({kind:"list"},"reviewer.x.y");eq(list.body.data.pending.length,0);eq(list.body.data.recent.length,1)});
await test("forged receipt, service throw and wrong principal projection yield opaque unavailable",async()=>{const q={action:"submit",id:"demo",expected:3,generation:1,op:"op-"+"b".repeat(32),confirm:true};mode="wrong-receipt";eq(await code({kind:"request",request:q}),"unavailable");mode="error";const r=await view("author.x.y");eq(r.status,503);assert.ok(!JSON.stringify(r.body).includes("PRIVATE"));mode="invalid-view";eq((await view("author.x.y")).status,503);mode="normal"});
await test("rate limit surfaced without retry or internal details",async()=>{mode="rate";const n=dispatchCalls;const r=await view("author.x.y");mode="normal";eq(r.status,429);eq(r.body.code,"limited");eq(dispatchCalls,n+1);eq(r.body.private,undefined)});
await test("operation status, explicit close and no late mutation",async()=>{const q={action:"edit",id:"demo",expected:5,generation:1,body:initial,confirm:true,op:await admit("author.x.y")};eq((await call({kind:"status",op:q.op})).body.data.status,"issued");eq(await code({kind:"close",op:q.op,confirm:false}),"invalid");eq((await call({kind:"close",op:q.op,confirm:true})).body.data.status,"closed");eq((await call({kind:"register",request:q})).body.data.status,"closed");eq(snapshot().audit.length,5)});
await test("gateway revocation overrides stale verifier result",async()=>{host.revoke(BS);advance();eq((await view("other.x.y")).status,403)});
await test("retired source hidden from active editor",async()=>{host.retire("guide");advance();const r=await view("author.x.y");eq(r.body.data.articles.length,0)});
console.log(passed+" HTTP contract assertions passed; synthetic model only; no network or database.");

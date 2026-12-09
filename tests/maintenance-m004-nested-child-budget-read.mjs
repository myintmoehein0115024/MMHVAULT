import assert from 'node:assert/strict';
import {createChildBudgetReadPort} from '../js/mmhvault-nested-child-budget-read-m004.mjs';
async function test(make,assert){
 const project="abcdefghijklmnopqrst",uid="00000000-0000-4000-8000-000000000101",sid="00000000-0000-4000-8000-000000000201",token="00000000-0000-4000-8000-000000000401",month="2026-12";
 let n=0;const ok=(v,m)=>{assert(v,m);n++};
 let s={isolatedPreview:true,project,aal:"aal2",userId:uid,sessionId:sid,month};
 let c={owner:uid,month,currency:"THB",parentToken:token,categoryRevision:5,catalog:{a:{root:"r",parent:null,archived:false}},caps:{r:1500000}};
 const row={user_id:uid,month:month+"-01",currency:"THB",parent_token:token,category_revision:5,bound_token:token,bound_category_revision:5,bound_currency:"THB",revision:2,allocations:{a:500000}};
 const clone=x=>JSON.parse(JSON.stringify(x));
 const env=()=>({version:1,project,subject:uid,session:sid,month,source:{parentToken:token,categoryRevision:5,currency:"THB",catalog:clone(c.catalog),caps:clone(c.caps)},workspace:clone(row)});
 let reply=env(),calls=0,reader=async()=>reply;
 const wire={context:()=>c,decode:w=>w.bound_token!==c.parentToken?{status:"rebase-required"}:{status:"ok",plan:{revision:w.revision,entries:w.allocations}},view:p=>({childBudgetRevision:p.revision,entries:p.entries})};
 const args={enabled:true,project,runtimeProject:project,scope:()=>s,wire,readSnapshot:async req=>{calls++;ok(Object.keys(req).join()==="month","request scoped");return reader(req)}};
 // Request shape verified separately rather than counted for every request.
 args.readSnapshot=async req=>{calls++;assert(Object.keys(req).join()==="month","request scoped");return reader(req)};
 ok((await make({...args,enabled:false}).refresh()).status==="closed"&&calls===0,"default closed");
 ok((await make({...args,runtimeProject:"other"}).refresh()).status==="closed"&&calls===0,"project pin");
 const p=make(args);
 ok((await p.refresh()).status==="ready"&&p.view().childBudgetRevision===2,"ready");
 const v=p.view();v.entries.a=1;ok(p.view().entries.a===500000,"copy");
 reply={...env(),subject:"other"};ok((await p.refresh()).status==="unverified"&&p.view()===null,"foreign subject clears");
 reply={...env(),session:"other"};ok((await p.refresh()).status==="unverified","wrong session");
 reply=env();reply.source.parentToken="00000000-0000-4000-8000-000000000402";ok((await p.refresh()).status==="reload-required","parent changed");
 reply=env();reply.source.categoryRevision=6;ok((await p.refresh()).status==="reload-required","category changed");
 reply=env();reply.source.caps.r=100;ok((await p.refresh()).status==="integrity-conflict","same token changed cap");
 reply=env();reply.source.catalog.a.archived=true;ok((await p.refresh()).status==="integrity-conflict","same revision changed tree");
 reply=env();reply.workspace.parent_token="old";ok((await p.refresh()).status==="rebase-required","cached row stale");
 reply=env();reply.workspace.bound_token="old";ok((await p.refresh()).status==="rebase-required","bound plan stale");
 reply=env();reply.workspace.revision=1;ok((await p.refresh()).status==="stale","revision floor");
 reply=env();reply.workspace.allocations.a=2;ok((await p.refresh()).status==="integrity-conflict","same revision divergent");
 reply=env();ok((await p.refresh()).status==="ready","valid recovery");
 s={...s,aal:"aal1"};ok(p.view()===null&&(await p.refresh()).status==="closed","MFA downgrade");
 s={...s,aal:"aal2"};reply=env();let resolve;reader=()=>new Promise(r=>{resolve=r});
 const pending=p.refresh();ok((await p.refresh()).status==="busy","single flight");
 p.reset();resolve(reply);ok((await pending).status==="context-changed"&&p.view()===null,"reset stale callback");
 reader=async()=>{throw Error("offline")};ok((await p.refresh()).status==="unavailable","network fail closed");
 return n;
}
console.log('PASS: '+await test(createChildBudgetReadPort,(v,m)=>assert.ok(v,m))+' child budget read checks');

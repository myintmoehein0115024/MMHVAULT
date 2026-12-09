import assert from 'node:assert/strict';
import {createBudgetV2Preview} from '../js/mmhvault-budget-v2-preview-m004.mjs';
async function test(make,assert){
 let n=0;const ok=(v,l)=>{assert(v,l);n++},near=(x,y)=>Math.abs(x-y)<1e-8;
 const p=make();let r=await p.reset();ok(r.status==="ready","ready");
 ok(near(r.view.planned,18000)&&near(r.view.spent,4200)&&near(r.view.remaining,13800),"actual totals");
 const dining=r.view.groups[0].rows.find(x=>x.name==="Dining"),ids=dining.roots[0].ids;
 ok(near(dining.childAllocated,13000)&&near(dining.childUnallocated,2000),"caps");
 ok(near(dining.roots[0].children.find(x=>x.id==="breakfast").spent,2000),"historical path");
 ok(r.daily.rows.find(x=>x.nodeId==="coffee").spent===500,"daily actual");
 ok(r.daily.rows.find(x=>x.nodeId==="breakfast").spent===500,"daily parent");
 ok(near(r.view.future.planned,18000)&&near(r.view.future.forecastSpending,17000),"future reference");
 r=await p.edit({ids,nodeId:"snacks",amount:1000});ok(r.status==="ready"&&near(r.view.groups[0].rows[0].childAllocated,14000),"local edit");
 const rev=r.view.childBudgetRevision;
 ok((await p.edit({ids,nodeId:"snacks",amount:3000})).status==="invalid"&&p.state().view.childBudgetRevision===rev,"invalid edit unchanged");
 ok((await p.refresh()).view.childBudgetRevision===rev,"refresh preserves");
 r=await p.setCurrency("USD");ok(r.status==="ready"&&near(r.view.planned,18000/35)&&r.view.groups[0].rows[0].roots[0].children.find(x=>x.id==="snacks").allocationMinor===100000,"currency preserves source");
 ok((await p.setCurrency("MMK")).status==="invalid","unsupported demo currency");
 r=await p.simulateStaleParent();ok(r.status==="reload-required"&&p.state().view===null,"stale source blocks");
 ok((await p.edit({ids,nodeId:"snacks",amount:1})).status==="reload-required","stale cannot edit");
 ok((await p.setCurrency("THB")).status==="reload-required","currency cannot bypass stale");
 ok((await p.reset()).status==="ready"&&near(p.state().view.groups[0].rows[0].childAllocated,13000),"reset");
 const view=p.state();view.view.spent=1;ok(p.state().view.spent!==1,"immutable state");
 p.dispose();ok((await p.refresh()).status==="closed"&&p.state().view===null,"dispose");
 return n;
}
console.log('PASS: '+await test(createBudgetV2Preview,(v,l)=>assert.ok(v,l))+' preview integration checks');

// Exact standalone offline bundle controller, no DOM or cloud access.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const html=readFileSync('tests/m004-category-lifecycle-offline.html','utf8');
const script=html.slice(html.indexOf('<script>')+8,html.lastIndexOf('</script>'));
const make=new Function(script.slice(0,script.indexOf('const controller=createBudgetV2Preview();'))+'\nreturn createBudgetV2Preview;')();
async function lifecycle(make,assert){
 let n=0;const ok=(v,l)=>{assert(v,l);n++};const c=make();let s=await c.reset();ok(s.status==="ready","ready");
 const original=s.history,spent=s.view.spent;const root=()=>c.state().view.groups[0].rows.find(r=>r.name==="Dining");const node=id=>{const find=ns=>{for(const x of ns){if(x.id===id)return x;const a=find(x.children);if(a)return a}};return find(root().roots[0].children)};
 const change=(id,kind,name)=>c.manageCategory({root:"Dining",id,kind,name});
 s=await change("breakfast","rename","Morning meal");ok(s.status==="ready","rename");ok(c.choices("Dining").find(x=>x.id==="coffee").label==="Morning meal / Coffee","renamed parent path");
 ok(JSON.stringify(s.history)===JSON.stringify(original),"historical labels unchanged");ok(node("breakfast").planned===5000&&node("coffee").planned===1500,"allocation preserved");ok(s.view.spent===spent&&root().childAllocated===13000,"totals preserved");
 ok((await change("breakfast","rename","Dinner")).status==="invalid","duplicate rename");ok(node("breakfast").name==="Morning meal","duplicate atomic");
 s=await c.addDemoTransaction({root:"Dining",path:["breakfast","coffee"],amount:10});ok(s.status==="ready"&&s.history.at(-1).path.join("/") === "Morning meal/Coffee","new path uses new name");
 const history=JSON.stringify(s.history);s=await change("breakfast","archive");ok(s.status==="ready","archive");ok(!c.choices("Dining").some(x=>["breakfast","coffee"].includes(x.id)),"descendants excluded");
 ok(c.manageChoices("Dining").find(x=>x.id==="coffee").parentActive===false,"parent inactive");ok(node("breakfast").planned===5000&&node("coffee").planned===1500&&!node("coffee").budgetEditable,"archived budget retained and locked");ok(root().childAllocated===13000&&s.view.spent===spent+10,"archive totals");
 ok(JSON.stringify(s.history)===history,"archive preserves history");ok((await c.addDemoTransaction({root:"Dining",path:["breakfast","coffee"],amount:10})).status==="invalid","archived tx rejected");
 ok((await c.addSubcategory({root:"Dining",parent:"coffee",name:"Extra"})).status==="invalid","archived ancestor rejects child");ok((await c.edit({ids:root().roots[0].ids,nodeId:"coffee",amount:1600})).status==="invalid","archive increase denied");
 ok((await change("coffee","restore")).status==="invalid","parent first");ok((await change("coffee","rename","Espresso")).status==="invalid","inactive rename denied");
 s=await change("breakfast","restore");ok(s.status==="ready"&&c.choices("Dining").some(x=>x.id==="coffee"),"restore descendant");
 ok(node("coffee").budgetEditable&&node("coffee").planned===1500,"restore allocation");ok(JSON.stringify(s.history)===history,"restore historical names");
 s=await c.manageCategory({root:"Shopping",id:"archived",kind:"restore"});ok(s.status==="ready"&&c.choices("Shopping").some(x=>x.id==="archived"),"restore initially archived");
 ok((await c.manageCategory({root:"Shopping",id:"coffee",kind:"archive"})).status==="invalid","cross root denied");
 ok((await c.setCurrency("USD")).status==="ready","currency after changes");
 await c.simulateStaleParent();ok(c.manageChoices("Dining").length===0&&(await change("breakfast","archive")).status==="reload-required","stale denied");
 s=await c.reset();ok(s.status==="ready"&&node("breakfast").name==="Breakfast"&&JSON.stringify(s.history)===JSON.stringify(original),"reset original");return n
}
console.log('PASS '+await lifecycle(make,(v,l)=>assert.ok(v,l))+' category lifecycle checks');

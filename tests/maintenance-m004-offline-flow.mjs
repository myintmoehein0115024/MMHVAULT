// Run exact self-contained script's controller without DOM.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const html=readFileSync('tests/m004-category-budget-offline-flow.html','utf8');
const script=html.slice(html.indexOf('<script>')+8,html.lastIndexOf('</script>'));
const make=new Function(script.slice(0,script.indexOf('const controller=createBudgetV2Preview();'))+'\nreturn createBudgetV2Preview;')();
async function flow(make,assert){
 const c=make();let n=0;const ok=(v,l)=>{assert(v,l);n++};
 let s=await c.reset();ok(s.status==="ready","reset");
 const baseline=s.view.spent,history=s.history.length;
 s=await c.addSubcategory({root:"Dining",name:"Lunch"});ok(s.status==="ready","add");
 const lunch=c.choices("Dining").find(x=>x.label==="Lunch");ok(!!lunch,"selection");
 s=await c.addSubcategory({root:"Dining",parent:lunch.id,name:"Noodles"});ok(s.status==="ready","nested");
 const noodle=c.choices("Dining").find(x=>x.label==="Lunch / Noodles");ok(noodle.path.length===2,"path");
 s=await c.addSubcategory({root:"Dining",parent:noodle.id,name:"Soup"});ok(s.status==="ready","third level");
 const soup=c.choices("Dining").find(x=>x.label==="Lunch / Noodles / Soup");ok(soup.path.length===3,"depth");
 const ids=s.view.groups[0].rows.find(r=>r.name==="Dining").roots[0].ids;
 s=await c.edit({ids,nodeId:lunch.id,amount:1000});ok(s.status==="ready","new budget");
 s=await c.addDemoTransaction({root:"Dining",path:soup.path,amount:120});ok(s.status==="ready"&&s.view.spent===baseline+120,"transaction rollup");
 ok(s.history.length===history+1&&s.history.at(-1).path.join("/")==="Lunch/Noodles/Soup","historic path");
 ok(s.view.groups[0].rows.find(r=>r.name==="Dining").childAllocated===14000,"budget preserved");
 ok(s.daily.rows.find(r=>r.nodeId===lunch.id).spent===120,"daily parent rollup");
 ok(s.view.planned===18000&&s.view.future.planned===18000,"future total unchanged");
 ok((await c.addSubcategory({root:"Dining",name:"Lunch"})).status==="invalid","duplicate denied");
 ok((await c.addDemoTransaction({root:"Shopping",path:soup.path,amount:5})).status==="invalid","wrong root denied");
 ok((await c.addDemoTransaction({root:"Dining",path:soup.path,amount:-5})).status==="invalid","invalid amount");
 ok(c.state().view.spent===baseline+120&&c.state().history.length===history+1,"no partial effects");
 s=await c.setCurrency("USD");ok(s.status==="ready"&&Math.abs(s.view.spent-(baseline+120)/35)<1e-8,"currency");
 await c.simulateStaleParent();ok((await c.addSubcategory({root:"Dining",name:"No"})).status==="reload-required","stale blocks");
 s=await c.reset();ok(s.status==="ready"&&s.view.spent===baseline&&!c.choices("Dining").some(x=>x.id===lunch.id)&&s.history.length===history,"full reset");
 return n
}
console.log('PASS '+await flow(make,(v,l)=>assert.ok(v,l))+' offline flow checks');

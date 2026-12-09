import assert from 'node:assert/strict';
import {createM004BudgetNativeHost} from '../js/mmhvault-nested-budget-native-host-m004.mjs';
function test(make,assert){
 let n=0;const ok=(v,l)=>{assert(v,l);n++};
 let touches=0;const off=make({document:new Proxy({},{get(){touches++;throw Error("DOM touched")}}),scope(){touches++;throw Error("scope touched")},read(){touches++;throw Error("read touched")}});ok(!off.enabled&&!off.sync()&&touches===0,"disabled no access");
 const doc={};class E{
 constructor(tag,id=""){this.tag=tag;this.id=id;this.children=[];this.parentNode=null;this.ownerDocument=doc;this.textContent="";this.style={};this.active=false;this.attributes={};this.classList={contains:k=>k==="active"&&this.active}}
 get isConnected(){return this===root||!!this.parentNode?.isConnected}
 append(...nodes){for(const x of nodes){x.remove();x.parentNode=this;this.children.push(x)}}
 contains(x){return x===this||this.children.some(c=>c.contains(x))}
 after(x){const p=this.parentNode,i=p.children.indexOf(this);x.remove();x.parentNode=p;p.children.splice(i+1,0,x)}
 replaceWith(x){this.after(x);this.remove()}
 remove(){if(this.parentNode){const p=this.parentNode;p.children.splice(p.children.indexOf(this),1);this.parentNode=null}}
 setAttribute(k,v){this.attributes[k]=v}
 querySelector(k){return this.analysisTab?{}:null}
 }
 const root=new E("main");const add=(tag,id,p=root)=>{const e=new E(tag,id);p.append(e);return e};const b=add("section","budget"),a=add("section","cashflow-analyze"),f=add("section","forecast"),ba=add("div","budgetCategoryListV110",b),aa=add("div","mmhCashflowV2ReleaseRoot",a),fa=add("section","fc-budget-reference-m002",f);
 const nativeForm=add("form","native-form",b);nativeForm.textContent="Existing budget form";
 doc.createElement=t=>new E(t);doc.getElementById=id=>{const visit=x=>x.id===id?x:x.children.map(visit).find(Boolean);return visit(root)||null};
 const owner="synthetic-a",month="2026-12",currency="THB",scope={owner,configOwner:owner,epoch:1,month,currency,syntheticOnly:true,isolatedWorkspace:true,realSession:false};
 let s={...scope};const node={name:"<img src=x onerror=alert(1)>",planned:100,spent:20,children:[],archived:false};
 const view={owner,month,currency,childBudgetStatus:"ready",groups:[{group:"Expense",rows:[{name:"Dining",childAllocated:100,childUnallocated:200,roots:[{children:[node]}]}]}],future:{planned:300,forecastSpending:250}};
 const daily={owner,currency,date:"2026-12-09",complete:true,nonAdditive:true,rows:[{path:["Dining","Breakfast"],spent:20,limit:10,remaining:-10}]};
 let snap={status:"ready",syntheticOnly:true,owner,epoch:1,month,currency,view,daily};let calls=0;
 const host=make({enabled:true,document:doc,scope:()=>s,read:()=>{calls++;return snap}});
 const slot=()=>doc.getElementById("mmhM004BudgetNativeSlot"),activate=x=>{b.active=x===b;a.active=x===a;f.active=x===f};
 activate(b);ok(host.sync()&&slot()?.parentNode===b,"budget anchor");
 ok(b.contains(nativeForm)&&nativeForm.textContent==="Existing budget form","native form preserved");
 const textOf=x=>[x.textContent,...x.children.flatMap(textOf)];ok(textOf(slot()).includes(node.name),"literal text injection safe");
 ok(host.sync()&&b.children.filter(x=>x.id==="mmhM004BudgetNativeSlot").length===1,"idempotent");
 activate(a);ok(!host.sync()&&!slot(),"Cash Flow summary excluded");
 aa.analysisTab=true;ok(host.sync()&&slot().parentNode===a,"Analyze tab");
 ok(textOf(slot()).includes("Dining / Breakfast"),"daily nested detail");
 activate(f);ok(host.sync()&&slot().parentNode===f,"future reference");
 fa.remove();ok(!host.sync()&&!slot(),"missing anchor cleanup");f.append(fa);ok(host.sync(),"anchor re-render");
 s={...scope,realSession:true};const before=calls;ok(!host.sync()&&!slot()&&calls===before,"real session closed");
 s={...scope};snap={...snap,status:"reload-required"};ok(!host.sync()&&!slot(),"stale cleared");
 snap={...snap,status:"ready",owner:"other"};ok(!host.sync(),"foreign data");
 snap={...snap,owner,epoch:0};ok(!host.sync(),"old session epoch");
 snap={...snap,epoch:1,currency:"USD"};ok(!host.sync(),"wrong currency");
 snap={...snap,currency};ok(host.sync(),"restore");
 const collision=new E("div","mmhM004BudgetNativeSlot");host.dispose();f.append(collision);ok(!host.sync()&&doc.getElementById(collision.id)===collision,"disposed preserves foreign DOM");
 const next=make({enabled:true,document:doc,scope:()=>s,read:()=>snap});ok(!next.sync()&&doc.getElementById(collision.id)===collision,"collision rejected");
 collision.remove();ok(next.sync(),"collision removed");next.dispose();ok(!slot()&&b.contains(nativeForm)&&a.contains(aa)&&f.contains(fa),"cleanup all native anchors");
 return n;
}
console.log('PASS: '+test(createM004BudgetNativeHost,(v,l)=>assert.ok(v,l))+' native host checks');

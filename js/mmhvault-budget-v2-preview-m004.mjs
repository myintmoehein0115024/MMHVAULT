/* Synthetic local-only preview controller. No actual auth, network, or persistence. */
import {emptyHierarchy,addType,addTransaction,addCategory,recordLink} from './mmhvault-v11-manage-hierarchy-model.mjs';
import {emptyNestedConfig,changeNestedConfig,captureNestedIntent,linkConfirmedNestedRecord} from './mmhvault-nested-persistence-m004.mjs';
import {createChildBudgetWire} from './mmhvault-nested-child-budget-wire-m004.mjs';
import {createChildBudgetReadPort} from './mmhvault-nested-child-budget-read-m004.mjs';
import {nestedDailyBudget} from './mmhvault-nested-budget-compat-m004.mjs';
import {projectNestedDailySource} from './mmhvault-nested-daily-source-m004.mjs';
export function createBudgetV2Preview(){
 const owner="00000000-0000-4000-8000-000000000101",sessionId="00000000-0000-4000-8000-000000000201",project="abcdefghijklmnopqrst",month="2026-12",today="2026-12-09",token="00000000-0000-4000-8000-000000000401";
 const g=emptyHierarchy(owner),ty=addType(g,owner,"Expense","Expense",()=>"expense"),tr=addTransaction(g,owner,"Spending",ty.id,"Expense|Expense",()=>"spend"),cat=addCategory(g,owner,"Dining",tr.id,()=>"dining"),pt=addTransaction(g,owner,"Personal",ty.id,"Expense|Personal",()=>"personal"),pc=addCategory(g,owner,"Shopping",pt.id,()=>"shopping");
 const dining={type:ty.id,transaction:tr.id,category:cat.id},shopping={type:ty.id,transaction:pt.id,category:pc.id};
 let nested=emptyNestedConfig(owner);
 for(const [ids,id,parent,name] of [[dining,"breakfast",null,"Breakfast"],[dining,"coffee","breakfast","Coffee"],[dining,"dinner",null,"Dinner"],[dining,"snacks",null,"Snacks"],[shopping,"clothes",null,"Clothes"],[shopping,"archived",null,"Archived item"]])nested=changeNestedConfig(nested,owner,g,ids,{kind:"add",id,parent,name});
 const rows=[];
 function expense(id,group,category,amount,date,ids,path){
  const r={id,user_id:owner,type:"Expense",category,from_amount:amount,from_account:"cash",tx_date:date,group};rows.push(r);
  if(path){recordLink(g,owner,id,ids.type,ids.transaction,ids.category);nested=linkConfirmedNestedRecord(nested,owner,g,captureNestedIntent(nested,owner,g,ids,path),r)}
 }
 expense("a","Expense","Dining",500,today,dining,["breakfast","coffee"]);
 expense("b","Expense","Dining",1500,"2026-12-08",dining,["breakfast"]);
 expense("c","Expense","Dining",1000,today,dining,["dinner"]);
 expense("d","Expense","Dining",100,today,dining,["snacks"]);
 expense("e","Expense","Dining",400,today,dining,null);
 expense("f","Personal","Shopping",700,today,shopping,["clothes"]);
 rows.push({id:"income",user_id:owner,type:"Income",category:"Salary",to_amount:30000,to_account:"cash",tx_date:"2026-12-01",group:"Income"});
 nested=changeNestedConfig(nested,owner,g,shopping,{kind:"archive",id:"archived"});
 const rate=c=>c==="THB"?35:c==="USD"?1:null,copy=x=>JSON.parse(JSON.stringify(x));
 let generation=0,currency="THB",wire,port,input,plan,row,source,view=null,daily=null,busy=false,mode="ready",sequence=0,disposed=false;
 const op=()=>`00000000-0000-4000-8000-${String(++sequence).padStart(12,"0")}`;
 function build(display){
  const gen=generation,snapshot={owner,ready:true,isCurrent:()=>!disposed&&generation===gen,rows,currencies:["THB","USD"],accountRate:()=>({currency:"THB",perUsd:35}),displayRate:rate,groupOf:r=>r.group,isLinkedInvestment:()=>false};
  const budget={user_id:owner,budget_month:month+"-01",currency:"THB",monthly_amount:15000,category_budgets:{Dining:15000},personal_category_budgets:{Shopping:3000},budget_write_token:token,budget_expected_token:null};
  const f=display==="USD"?1/35:1;
  input={snapshot,owner,configOwner:owner,configuration:{categories:{Expense:["Dining"],Personal:["Shopping"]}},nested,graph:g,month,currency:display,budgetLoaded:true,budget,forecast:{owner,month,currency:display,income:30000*f,spending:17000*f}};
  wire=createChildBudgetWire({input});
  port=createChildBudgetReadPort({enabled:true,project,runtimeProject:project,scope:()=>({isolatedPreview:true,project,aal:"aal2",userId:owner,sessionId,month}),wire,readSnapshot:async()=>({version:1,project,subject:owner,session:sessionId,month,source:copy(source),workspace:copy(row)})});
 }
 function rowFrom(p){
  const c=wire.context();
  return {user_id:owner,month:month+"-01",currency:c.currency,parent_token:c.parentToken,category_revision:c.categoryRevision,bound_token:c.parentToken,bound_category_revision:c.categoryRevision,bound_currency:c.currency,revision:p.revision,allocations:wire.encode(p)};
 }
 function readSource(){const c=wire.context();return {parentToken:c.parentToken,categoryRevision:c.categoryRevision,currency:c.currency,catalog:c.catalog,caps:c.caps}}
 function clearView(){view=null;daily=null}
 async function load(){
  clearView();const r=await port.refresh();mode=r.status;
  if(r.status!=="ready")return {status:mode};
  const d=wire.decode(row);if(d.status!=="ok"){mode=d.status;return {status:mode}}
  const dailySource=projectNestedDailySource({input,today}),dr=nestedDailyBudget({view:r.view,today,todayProjection:dailySource});
  if(!dr){mode="unavailable";return {status:mode}}
  plan=d.plan;view=r.view;daily=dr;return state();
 }
 async function run(fn){if(disposed)return {status:"closed"};if(busy)return {status:"busy"};busy=true;try{return await fn()}catch{clearView();mode="unavailable";return {status:mode}}finally{busy=false}}
 function state(){return copy({status:mode,currency,view,daily})}
 const reset=()=>run(async()=>{
  port?.reset();generation++;currency="THB";build(currency);source=readSource();plan=wire.empty();
  for(const [ids,nodeId,amount] of [[dining,"breakfast",5000],[dining,"coffee",1500],[dining,"dinner",8000],[shopping,"clothes",2500]])plan=wire.edit(plan,{operationId:op(),expectedRevision:plan.revision,ids,nodeId,amount}).candidate;
  row=rowFrom(plan);return load()
 });
 const edit=({ids,nodeId,amount}={})=>run(async()=>{
  if(mode!=="ready"||!view)return {status:"reload-required"};
  let candidate;try{candidate=wire.edit(plan,{operationId:op(),expectedRevision:plan.revision,ids,nodeId,amount}).candidate}catch{return {status:"invalid",state:state()}}
  // Local synthetic fixture only. No save transport or real persistence.
  row=rowFrom(candidate);return load()
 });
 const setCurrency=display=>run(async()=>{
  if(!["THB","USD"].includes(display))return {status:"invalid"};
  port?.reset();generation++;currency=display;build(display);return load()
 });
 const stale=()=>run(async()=>{source={...source,parentToken:"00000000-0000-4000-8000-000000000402"};return load()});
 return Object.freeze({reset,refresh:()=>run(load),edit,setCurrency,simulateStaleParent:stale,state,dispose:()=>{disposed=true;generation++;port?.reset();clearView();mode="closed"}});
}

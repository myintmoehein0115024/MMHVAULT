import assert from 'node:assert/strict';
import * as h from '../js/mmhvault-v11-manage-hierarchy-model.mjs';
import * as p from '../js/mmhvault-nested-persistence-m004.mjs';
import {nestedBudgetProjection} from '../js/mmhvault-nested-budget-projection-m004.mjs';
import {createChildBudgetModel} from '../js/mmhvault-nested-child-budget-m004.mjs';
import {nestedDailyBudget} from '../js/mmhvault-nested-budget-compat-m004.mjs';
import {projectNestedDailySource} from '../js/mmhvault-nested-daily-source-m004.mjs';
function test(make,m,assert){
 let n=0;const ok=(x,l)=>{assert(x,l);n++};
 const owner="synthetic-a",month="2026-12",currency="THB",today="2026-12-09",g=m.emptyHierarchy(owner);
 const ty=m.addType(g,owner,"Expense","Expense",()=>"expense"),tr=m.addTransaction(g,owner,"Spending",ty.id,"Expense|Expense",()=>"spend"),cat=m.addCategory(g,owner,"Dining",tr.id,()=>"dining");
 const ids={type:ty.id,transaction:tr.id,category:cat.id};
 let nested=m.emptyNestedConfig(owner);nested=m.changeNestedConfig(nested,owner,g,ids,{kind:"add",id:"breakfast",parent:null,name:"早餐"});nested=m.changeNestedConfig(nested,owner,g,ids,{kind:"add",id:"coffee",parent:"breakfast",name:"Coffee"});
 const row=(id,amount,tx_date,category="Dining")=>({id,user_id:owner,type:"Expense",category,from_amount:amount,from_account:"cash",tx_date,group:"Expense"});
 const rows=[row("a",100,today),row("b",200,"2026-12-08"),row("c",400,today),row("d",500,today,"Investment"),{id:"income",user_id:owner,type:"Income",category:"Salary",to_amount:1000,to_account:"cash",tx_date:"2026-12-01",group:"Income"}];
 for(const r of rows.slice(0,2)){m.recordLink(g,owner,r.id,ids.type,ids.transaction,ids.category);nested=m.linkConfirmedNestedRecord(nested,owner,g,m.captureNestedIntent(nested,owner,g,ids,["breakfast","coffee"]),r)}
 let active=true;
 const snapshot={owner,ready:true,isCurrent:()=>active,rows,currencies:["THB","USD"],accountRate:()=>({currency:"THB",perUsd:35}),displayRate:()=>35,groupOf:r=>r.group,isLinkedInvestment:()=>false};
 const budget={user_id:owner,budget_month:month+"-01",currency,monthly_amount:2000,category_budgets:{Dining:2000},personal_category_budgets:{}};
 const input={snapshot,owner,configOwner:owner,configuration:{categories:{Expense:["Dining"],Personal:[]}},nested,graph:g,month,currency,budgetLoaded:true,budget};
 const p=m.nestedBudgetProjection(input),model=m.createChildBudgetModel({projection:p,owner,month,sourceCurrency:currency,codes:snapshot.currencies,rate:snapshot.displayRate,parentToken:"00000000-0000-4000-8000-000000000001"});
 let plan=model.empty();plan=model.edit(plan,{expectedRevision:0,ids,nodeId:"breakfast",amount:1500});plan=model.edit(plan,{expectedRevision:1,ids,nodeId:"coffee",amount:500});
 const v=model.view(plan),d=make({input,today}),daily=m.nestedDailyBudget({view:v,today,todayProjection:d});
 ok(d?.complete&&daily?.complete,"actual projection integration");ok(Math.abs(daily.rows[0].spent-100)<1e-8&&Math.abs(daily.rows[1].spent-100)<1e-8,"today only and no unassigned");
 ok(Math.abs(v.groups[0].rows[0].roots[0].children[0].spent-300)<1e-8,"month separate");
 ok(daily.rows.every(r=>r.over),"daily overspend");
 const other=make({input,today:"2026-12-10"});ok(m.nestedDailyBudget({view:v,today:"2026-12-10",todayProjection:other}).rows.every(r=>r.spent===0),"zero day");
 ok(make({input,today:"2026-11-09"})===null,"month mismatch");
 ok(make({input:{...input,snapshot:{...snapshot,rows:[...rows,{...rows[0],user_id:"other"}]}},today})===null,"foreign row outside scope");
 ok(make({input:{...input,snapshot:{...snapshot,accountRate:()=>({currency:"THB",perUsd:0})}},today})===null,"missing rate");
 active=false;ok(make({input,today})===null,"stale session");
 return n;
}
console.log('PASS: '+test(projectNestedDailySource,{...h,...p,nestedBudgetProjection,createChildBudgetModel,nestedDailyBudget},(v,l)=>assert.ok(v,l))+' daily source integration checks');

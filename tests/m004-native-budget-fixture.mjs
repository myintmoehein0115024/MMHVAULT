import * as m0 from '../js/mmhvault-v11-manage-hierarchy-model.mjs';
import * as m1 from '../js/mmhvault-nested-persistence-m004.mjs';
import * as m2 from '../js/mmhvault-nested-child-budget-wire-m004.mjs';
import * as m3 from '../js/mmhvault-nested-budget-compat-m004.mjs';
import * as m4 from '../js/mmhvault-nested-daily-source-m004.mjs';
function makeNativeFixture(m,display="THB"){
 const owner="synthetic-native",month="2026-12",today="2026-12-09",token="00000000-0000-4000-8000-000000000401";
 const g=m.emptyHierarchy(owner),ty=m.addType(g,owner,"Expense","Expense",()=>"expense"),tr=m.addTransaction(g,owner,"Spending",ty.id,"Expense|Expense",()=>"spend"),ca=m.addCategory(g,owner,"Dining",tr.id,()=>"dining"),pt=m.addTransaction(g,owner,"Personal",ty.id,"Expense|Personal",()=>"personal"),pc=m.addCategory(g,owner,"Shopping",pt.id,()=>"shopping");
 const ids={type:ty.id,transaction:tr.id,category:ca.id},personal={type:ty.id,transaction:pt.id,category:pc.id};
 let nested=m.emptyNestedConfig(owner);
 for(const [root,id,parent,name] of [[ids,"breakfast",null,"早餐"],[ids,"coffee","breakfast","ကော်ဖီ"],[ids,"dinner",null,"Dinner"],[personal,"clothes",null,"Clothes"]])nested=m.changeNestedConfig(nested,owner,g,root,{kind:"add",id,parent,name});
 const rows=[{id:"a",user_id:owner,type:"Expense",category:"Dining",from_amount:200,from_account:"cash",tx_date:today,group:"Expense"},{id:"b",user_id:owner,type:"Expense",category:"Dining",from_amount:300,from_account:"cash",tx_date:"2026-12-08",group:"Expense"},{id:"c",user_id:owner,type:"Expense",category:"Shopping",from_amount:100,from_account:"cash",tx_date:today,group:"Personal"},{id:"income",user_id:owner,type:"Income",category:"Salary",to_amount:30000,to_account:"cash",tx_date:"2026-12-01",group:"Income"}];
 for(const r of rows.slice(0,3)){const root=r.id==="c"?personal:ids,path=r.id==="c"?["clothes"]:["breakfast","coffee"];m.recordLink(g,owner,r.id,root.type,root.transaction,root.category);nested=m.linkConfirmedNestedRecord(nested,owner,g,m.captureNestedIntent(nested,owner,g,root,path),r)}
 const rate=x=>x==="THB"?35:x==="USD"?1:null,f=display==="USD"?1/35:1;
 const input={snapshot:{owner,ready:true,isCurrent:()=>true,rows,currencies:["THB","USD"],accountRate:()=>({currency:"THB",perUsd:35}),displayRate:rate,groupOf:r=>r.group,isLinkedInvestment:()=>false},owner,configOwner:owner,configuration:{categories:{Expense:["Dining"],Personal:["Shopping"]}},nested,graph:g,month,currency:display,budgetLoaded:true,budget:{user_id:owner,budget_month:month+"-01",currency:"THB",monthly_amount:15000,category_budgets:{Dining:15000},personal_category_budgets:{Shopping:3000},budget_write_token:token,budget_expected_token:null},forecast:{owner,month,currency:display,income:30000*f,spending:17000*f}};
 const wire=m.createChildBudgetWire({input});let plan=wire.empty();for(const [root,nodeId,amount] of [[ids,"breakfast",5000],[ids,"coffee",1500],[ids,"dinner",8000],[personal,"clothes",2500]])plan=wire.edit(plan,{operationId:"00000000-0000-4000-8000-"+String(plan.revision+1).padStart(12,"0"),expectedRevision:plan.revision,ids:root,nodeId,amount}).candidate;
 const view=wire.view(plan),daily=m.nestedDailyBudget({view,today,todayProjection:m.projectNestedDailySource({input,today})});
 if(!daily||view.childBudgetStatus!=="ready")throw Error("invalid fixture");
 return {status:"ready",syntheticOnly:true,owner,epoch:1,month,currency:display,view,daily};
}
export const buildNativeFixture=(currency='THB')=>makeNativeFixture(Object.assign({},m0,m1,m2,m3,m4),currency);

import assert from 'node:assert/strict';
import {nestedBudgetProjection} from '../js/mmhvault-nested-budget-projection-m004.mjs';
import * as hierarchy from '../js/mmhvault-v11-manage-hierarchy-model.mjs';
import * as persistence from '../js/mmhvault-nested-persistence-m004.mjs';
async function test(make,model,assert){
 const owner="synthetic-a",month="2026-12",currency="THB",g=model.emptyHierarchy(owner);
 const type=model.addType(g,owner,"Expense","Expense",()=>"expense");
 const tr=model.addTransaction(g,owner,"Spending",type.id,"Expense|Expense",()=>"spend");
 const cat=model.addCategory(g,owner,"Dining",tr.id,()=>"dining");
 const personal=model.addTransaction(g,owner,"Personal",type.id,"Expense|Personal",()=>"personal");
 const pc=model.addCategory(g,owner,"Shopping",personal.id,()=>"shopping");
 const ids={type:type.id,transaction:tr.id,category:cat.id};
 const pids={type:type.id,transaction:personal.id,category:pc.id};
 let cfg=model.emptyNestedConfig(owner);
 cfg=model.changeNestedConfig(cfg,owner,g,ids,{kind:"add",id:"breakfast",parent:null,name:"早餐"});
 cfg=model.changeNestedConfig(cfg,owner,g,ids,{kind:"add",id:"coffee",parent:"breakfast",name:"Coffee"});
 cfg=model.changeNestedConfig(cfg,owner,g,pids,{kind:"add",id:"clothes",parent:null,name:"Clothes"});
 const row=(id,category,amount,group="Expense",date="2026-12-05")=>({id,user_id:owner,type:"Expense",category,from_amount:amount,from_account:"cash",tx_date:date,group});
 const rows=[row("a","Dining",200),row("b","Dining",100),row("c","Shopping",50,"Personal"),row("d","Dining",999,"Expense","2026-11-01"),row("e","Investment",888),{id:"income",user_id:owner,type:"Income",category:"Salary",to_amount:1000,to_account:"cash",tx_date:"2026-12-01",group:"Income"}];
 for(const [r,root,path] of [[rows[0],ids,["breakfast","coffee"]],[rows[2],pids,["clothes"]]]){
  model.recordLink(g,owner,r.id,root.type,root.transaction,root.category);
  cfg=model.linkConfirmedNestedRecord(cfg,owner,g,model.captureNestedIntent(cfg,owner,g,root,path),r);
 }
 cfg=model.changeNestedConfig(cfg,owner,g,ids,{kind:"rename",id:"coffee",name:"ကော်ဖီ"});
 cfg=model.changeNestedConfig(cfg,owner,g,pids,{kind:"archive",id:"clothes"});
 let active=true,rate=35,n=0;
 const snapshot={owner,ready:true,isCurrent:()=>active,rows,currencies:["THB","USD"],accountRate:()=>({currency:"THB",perUsd:35}),displayRate:()=>rate,groupOf:r=>r.group,isLinkedInvestment:()=>false};
 const budget={user_id:owner,budget_month:"2026-12-01",currency,monthly_amount:400,category_budgets:{Dining:300},personal_category_budgets:{Shopping:100}};
 const base={snapshot,owner,configOwner:owner,configuration:{categories:{Expense:["Dining"],Personal:["Shopping"]}},nested:cfg,graph:g,month,currency,budgetLoaded:true,budget,forecast:{owner,month,currency,income:1000,spending:450}};
 const ok=(x,m)=>{assert(x,m);n++};
 const p=make(base);ok(p?.status==="set","valid projection");
 const e=p.groups[0].rows.find(r=>r.name==="Dining"),s=p.groups[1].rows.find(r=>r.name==="Shopping");
 ok(Math.abs(p.spent-350)<1e-8&&Math.abs(p.income-1000)<1e-8,"existing amounts");
 ok(p.planned===500&&Math.abs(p.remaining-150)<1e-8,"M003 parent budgets preserved");
 ok(e.planned===300&&e.childBudgetState==="not-configured","no invented child limits");
 ok(Math.abs(e.spent-300)<1e-8&&Math.abs(e.unassigned-100)<1e-8&&Math.abs(e.linked-200)<1e-8,"legacy unassigned");
 ok(Math.abs(e.roots[0].children[0].spent-200)<1e-8&&e.roots[0].children[0].direct===0,"parent rollup");
 ok(Math.abs(e.roots[0].children[0].children[0].direct-200)<1e-8,"leaf only");
 ok(e.roots[0].children[0].children[0].historicalNames[0]==="Coffee","history rename");
 ok(s.roots[0].children[0].archived&&Math.abs(s.spent-50)<1e-8,"archive retains actual");
 ok(Math.abs(p.analysis.reduce((v,r)=>v+r.spent,0)-350)<1e-8,"analyze no double count");
 ok(p.future.planned===500&&p.future.forecastSpending===450&&p.future.difference===50,"future read only");
 ok(Math.abs(p.incomeShare-.5)<1e-8,"income share");
 ok(make({...base,configOwner:"other"})===null,"config owner");
 ok(make({...base,snapshot:{...snapshot,rows:[...rows,{...rows[0],user_id:"other"}]}})===null,"foreign rows");
 ok(make({...base,snapshot:{...snapshot,rows:[...rows,rows[0]]}})===null,"duplicate record");
 ok(make({...base,forecast:{...base.forecast,owner:"other"}})===null,"foreign forecast");
 ok(make({...base,budgetLoaded:false}).status==="unavailable","unloaded budget");
 ok(make({...base,budget:null}).status==="not-set","unset budget");
 ok(make({...base,snapshot:{...snapshot,accountRate:()=>({currency:"THB",perUsd:0})}}).status==="incomplete-actual","missing account rate");
 active=false;ok(make(base)===null,"stale session");active=true;
 const bad=JSON.parse(JSON.stringify(cfg));bad.links[0].canonical.group="Personal";ok(make({...base,nested:bad})===null,"mismatched canonical history");
 const noLink=JSON.parse(JSON.stringify(cfg));noLink.links=[];const p2=make({...base,nested:noLink});ok(Math.abs(p2.groups[0].rows[0].unassigned-300)<1e-8,"no speculative child allocation");
 // Exact bigint transport and alias/corruption protection, including rows
 // outside the selected month. A rounded number must never find a string key.
 const big="9007199254740993",bg=JSON.parse(JSON.stringify(g)),bc=JSON.parse(JSON.stringify(cfg));
 const old=rows[0].id;const bigRow={...rows[0],id:big};
 model.recordLink(bg,owner,big,ids.type,ids.transaction,ids.category);
 let bigCfg=bc;bigCfg.links=bigCfg.links.filter(l=>l.recordId!==old);
 bigCfg=model.linkConfirmedNestedRecord(bigCfg,owner,bg,model.captureNestedIntent(bigCfg,owner,bg,ids,["breakfast","coffee"]),bigRow);
 const bigRows=[bigRow,...rows.slice(1)],bigBase={...base,graph:bg,nested:bigCfg,snapshot:{...snapshot,rows:bigRows}};
 ok(Math.abs((make(bigBase)?.groups[0].rows.find(r=>r.name==="Dining")?.linked??-1)-200)<1e-8,"exact bigint text remains linked");
 ok(make({...bigBase,snapshot:{...snapshot,rows:[{...bigRow,id:Number(big)},...rows.slice(1)]}})===null,"rounded bigint input rejected");
 for(const badId of [0,-1,1.5,NaN,Infinity,"01","9223372036854775808",null,undefined]){
  ok(make({...base,snapshot:{...snapshot,rows:rows.map((r,i)=>i===3?{...r,id:badId}:r)}})===null,"invalid out-of-period identity "+String(badId));
 }
 ok(make({...base,snapshot:{...snapshot,rows:[...rows,{...rows[3],id:123},{...rows[3],id:"123"}]}})===null,"safe numeric/text alias collision");
 ok(make({...base,snapshot:{...snapshot,rows:rows.map((r,i)=>i===3?{...r,id:123}:r)}})?.status==="set","safe positive integer legacy transport");
 const extra=model.addCategory(g,owner,"Transport",tr.id,()=> "transport");
 const p3=make(base);ok(p3.groups[0].rows.some(r=>r.name==="Transport"&&r.configured&&r.spent===0&&r.planned===null),"new Manage category without transactions or budget");
 let reordered=model.changeNestedConfig(cfg,owner,g,ids,{kind:"add",id:"lunch",parent:null,name:"Lunch"});
 reordered=model.changeNestedConfig(reordered,owner,g,ids,{kind:"reorder",parent:null,ids:["lunch","breakfast"]});
 const p4=make({...base,nested:reordered});
 ok(p4.groups[0].rows.find(r=>r.name==="Dining").roots[0].children.map(x=>x.id).join(",")==="lunch,breakfast","Manage sibling order respected");
 return n;
}
console.log('PASS: '+await test(nestedBudgetProjection,{...hierarchy,...persistence},(v,m)=>assert.ok(v,m))+' nested budget projection assertions');

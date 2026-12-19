import './cashflow-simple-summary-r126.mjs';
import assert from 'node:assert/strict';
import {balanceBridge} from '../js/mmhvault-cashflow-v2-balance-bridge.mjs';
import {auditMovements} from '../js/mmhvault-cashflow-v2-audit.mjs';
import {summarize} from '../js/mmhvault-cashflow-v2-core.mjs';
const owner='test';
const rates={USD:1,THB:40};
const accounts=[{name:'Dollar',currency:'USD',usdPerUnit:1,nativeBalance:580},
 {name:'Baht',currency:'THB',usdPerUnit:1/40,nativeBalance:3300}];
const accountRate=name=>{const a=accounts.find(x=>x.name===name);return a?{currency:a.currency,perUsd:rates[a.currency]}:null};
const groupOf=t=>t.category==='Loan Out'?'Loans':t.type==='Income'?'Income':t.type==='Expense'?'Expense':'';
const isLinkedInvestment=t=>t.linked===true;
const row=(tx_date,type,category,legs)=>({user_id:owner,tx_date,type,category,...legs});
const rows=[
 row('2025-12-31','Income','Opening',{to_account:'Dollar',to_amount:50}),
 row('2026-01-05','Income','Salary',{to_account:'Dollar',to_amount:1000}),
 row('2026-01-06','Expense','Food',{from_account:'Dollar',from_amount:200}),
 row('2026-01-07','Transfer','Transfer',{from_account:'Dollar',from_amount:100,to_account:'Baht',to_amount:3300}),
 row('2026-01-08','Expense','Data Adjustment',{from_account:'Dollar',from_amount:20}),
 row('2026-01-09','Expense','Loan Out',{from_account:'Dollar',from_amount:50}),
 row('2026-01-10','Expense','Investment',{from_account:'Dollar',from_amount:110,linked:true}),
 row('2027-01-01','Income','Later',{to_account:'Dollar',to_amount:10})
];
const investmentSource={owner,ready:true,customReady:true,rows:[{user_id:owner,inv_date:'2026-01-10',source_account:'Dollar',amount:100,fee:8,other_cost:2}],custom:[]};
const scope={start:'2026-01-01',end:'2026-12-31',currency:'USD',accounts:[],categories:[],originalCurrencies:[]};
const snapshot={owner,verified:true,rows,accounts,cashRaw:662.5,cash:662.5,investments:125,receivable:50};
const common={rows,scope,accountRate,displayRate:c=>rates[c],groupOf,isLinkedInvestment,investmentSource,owner};
const summary=summarize(common);
assert.equal(summary.totals.income,1000);
assert.equal(summary.totals.expense,200);
assert.equal(summary.totals.net,800);
assert.equal(summary.expenseCategories.reduce((n,r)=>n+r.amount,0),summary.totals.expense);
const bridge=balanceBridge({...common,net:800,snapshot});
assert.equal(bridge.verified,true);
assert.equal(bridge.total,837.5);
assert.equal(bridge.details[0].opening,50);
assert.equal(bridge.details[0].investment,-110);
assert.equal(bridge.details[0].transfers,-100);
assert.equal(bridge.details[1].transfers,3300);
assert.equal(bridge.details[0].after,10);
assert.equal(bridge.details[0].closing,580);
assert.equal(bridge.valuedCash,662.5);
assert.equal(bridge.cashDifference,0);
const audit=auditMovements(common);
assert.equal(audit.groups.find(g=>g.kind==='transfers').net,null);
assert.deepEqual(audit.transferDifferences,[]);
assert.equal(audit.groups.find(g=>g.kind==='transfers').details[1].inflow,3300);
const same=[row('2026-02-01','Transfer','Transfer',{from_account:'Dollar',from_amount:10,to_account:'Dollar',to_amount:9}),
 row('2026-02-02','Transfer','Transfer',{from_account:'Dollar',from_amount:9,to_account:'Dollar',to_amount:10})];
assert.deepEqual(auditMovements({...common,rows:same}).transferDifferences,[{currency:'USD',shortfall:1,surplus:1}]);
const changed=balanceBridge({...common,net:800,snapshot:{...snapshot,accounts:[{...accounts[0],nativeBalance:581},accounts[1]]}});
assert.equal(changed.verified,false);
assert.equal(changed.details[0].difference,1);
assert.equal(changed.valuedCash,662.5);
assert.equal(balanceBridge({...common,net:800,snapshot:{...snapshot,owner:'other'}}),null);
assert.equal(balanceBridge({...common,net:800,snapshot,scope:{...scope,accounts:['Dollar']}}),null);
assert.equal(balanceBridge({...common,net:800,snapshot,investmentSource:{...investmentSource,customReady:false}}),null);
assert.equal(balanceBridge({...common,net:800,snapshot:{...snapshot,accounts:[{...accounts[0],usdPerUnit:0},accounts[1]]}}).verified,false);
const month=summarize({...common,scope:{...scope,end:'2026-01-31'}});
assert.equal(month.totals.net,800);
const thb=balanceBridge({...common,scope:{...scope,currency:'THB'},net:32000,snapshot});
assert.equal(thb.verified,true);
assert.equal(thb.total,33500);
const archivedRows=[...rows,row('2026-02-01','Income','Old salary',{to_account:'Archived',to_amount:40}),
 row('2026-02-02','Expense','Old food',{from_account:'Archived',from_amount:15})];
const archived=balanceBridge({...common,rows:archivedRows,net:825,snapshot:{...snapshot,rows:archivedRows,
 accounts:[...accounts,{name:'Archived',currency:'USD',usdPerUnit:1,nativeBalance:25,includedInCash:false}]}});
assert.equal(archived.verified,true);
assert.equal(archived.valuedCash,662.5);
assert.equal(archived.details[2].closing,25);
assert.equal(archived.details[2].valuation,null);
const aliasAccounts=[accounts[0],{...accounts[1],aliases:['Bath','Baht']}];
const aliasRows=[...rows,row('2026-03-01','Income','Old income',{to_account:'Bath',to_amount:400}),
 row('2026-03-02','Expense','Old expense',{from_account:'Bath',from_amount:400})];
const aliasBridge=balanceBridge({...common,net:800,snapshot:{...snapshot,rows:aliasRows,accounts:aliasAccounts}});
assert.equal(aliasBridge.verified,true);
assert.equal(aliasBridge.details[1].closing,3300);
const aliasMismatch=balanceBridge({...common,net:810,snapshot:{...snapshot,rows:aliasRows.slice(0,-1),accounts:aliasAccounts}});
assert.equal(aliasMismatch.verified,false);
assert.equal(aliasMismatch.details[1].difference,-400);
const overrideRows=[row('2026-04-01','Income','Salary',{to_account:'Baht',to_amount:400})];
const override=balanceBridge({...common,net:20,accountRate:()=>({perUsd:20}),
 snapshot:{owner,verified:true,rows:overrideRows,accounts:[{name:'Baht',currency:'THB',usdPerUnit:1/40,nativeBalance:400}],
 cashRaw:10,cash:10,investments:0,receivable:0},investmentSource:{owner,ready:true,customReady:true,rows:[],custom:[]}});
assert.equal(override.verified,true);
assert.equal(override.flowVerified,true);
assert.equal(override.valuationBasisDifference,-10);
const badNet=balanceBridge({...common,net:799,snapshot});
assert.equal(badNet.verified,true);
assert.equal(badNet.flowVerified,false);
console.log('PASS native reconciliation, transfer exclusion, currency, ownership and period checks');

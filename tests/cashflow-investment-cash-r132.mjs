import assert from 'node:assert/strict';
import {balanceBridge,cashMovementSummary,cashBalanceRollforward,investmentMovementBreakdown} from '../js/mmhvault-cashflow-v2-balance-bridge.mjs';
import {auditMovements} from '../js/mmhvault-cashflow-v2-audit.mjs';
import {summarize} from '../js/mmhvault-cashflow-v2-core.mjs';
const owner='synthetic',scope={start:'2026-12-01',end:'2026-12-31',currency:'USD',accounts:[],categories:[],originalCurrencies:[]};
const tx=(type,category,from_account,from_amount,to_account,to_amount,note='',tx_date='2026-12-01')=>({user_id:owner,type,category,from_account,from_amount,to_account,to_amount,note,tx_date});
const rows=[tx('Income','Salary',null,0,'USD',1000),tx('Expense','Food','USD',100,null,0),
 tx('Expense','Data Adjustment','USD',20,null,0),tx('Expense','Loan Out','USD',50,null,0),
 tx('Income','Loan Repayment',null,0,'USD',30),tx('Transfer','Transfer','USD',100,'THB',3900),
 tx('Expense','Investment','USD',110,null,0,'Investment: linked purchase'),
 tx('Expense','Investment','USD',9,null,0,'Standalone investment'),
 tx('Income','Investment',null,0,'USD',4,'Standalone redemption')];
const record=(amount,fee=0,other_cost=0,source_account='USD',inv_date='2026-12-01')=>({user_id:owner,amount,fee,other_cost,source_account,inv_date});
const investmentSource={owner,ready:true,customReady:true,rows:[record(100,8,2),record(-40,2),record(400,0,0,'THB')],custom:[record(20,1),record(-10,1,'0')]};
const accountRate=name=>({currency:name,perUsd:name==='THB'?40:1}),displayRate=code=>code==='THB'?40:1;
const groupOf=t=>['Loan Out','Loan Repayment'].includes(t.category)?'Loans':t.type;
const isLinkedInvestment=t=>t.category==='Investment'&&t.note.startsWith('Investment:');
/* Native recorded movements only: investment outflow 110+21+9+10=150;
   inflow 38+9+4=51; net -99 USD. No duplicated linked transaction. */
const snapshot={owner,verified:true,rows,accounts:[
 {name:'USD',currency:'USD',includedInCash:true,usdPerUnit:1,nativeBalance:671},
 {name:'THB',currency:'THB',includedInCash:true,usdPerUnit:.025,nativeBalance:3500}
],cashRaw:758.5,cash:758.5,investments:777,receivable:20};
const original=structuredClone({rows,investmentSource,snapshot});
for(const currency of ['USD','THB']){
 const factor=displayRate(currency),args={rows,scope:{...scope,currency},accountRate,displayRate,groupOf,isLinkedInvestment,investmentSource,owner};
 const data=summarize(args);assert.equal(data.totals.net,900*factor);
 const b=balanceBridge({...args,net:data.totals.net,snapshot});
 assert.ok(b?.verified&&b.flowVerified);
 const m=cashMovementSummary(b,accountRate,factor);
 assert.deepEqual(m,{investment:-99*factor,adjustments:-20*factor,loans:-20*factor,other:0,transfers:-2.5*factor,total:-141.5*factor,net:758.5*factor});
 const audit=auditMovements(args);
 assert.deepEqual(investmentMovementBreakdown(m,audit),{inflow:51*factor,outflow:150*factor});
 assert.equal(cashBalanceRollforward(b,accountRate,factor).verified,true);
 assert.equal(cashBalanceRollforward(b,accountRate,factor).calculated,snapshot.cash*factor);
 assert.equal(investmentMovementBreakdown({...m,investment:0},audit),null);
 assert.equal(audit.groups.find(g=>g.kind==='investment').count,7);
}
assert.deepEqual({rows,investmentSource,snapshot},original);
console.log('PASS investment buy/sell, fees, custom, unlinked, linked deduplication, net cash reconciliation in USD and THB');
for(const [investment,expected] of [[record(100,3,2),-105],[record(-120,3,2),115]]){
 const source={owner,ready:true,customReady:true,rows:[investment],custom:[]};
 const only=[rows[0]];
 const balance=1000+expected;
 const snap={owner,verified:true,rows:only,accounts:[{name:'USD',currency:'USD',includedInCash:true,usdPerUnit:1,nativeBalance:balance}],cashRaw:balance,cash:balance,investments:900,receivable:0};
 const args={rows:only,scope,accountRate,displayRate,groupOf,isLinkedInvestment,investmentSource:source,owner};
 const b=balanceBridge({...args,net:1000,snapshot:snap}), m=cashMovementSummary(b,accountRate,1);
 assert.equal(m.investment,expected);
 assert.equal(m.total,expected);
 assert.equal(m.net,balance);
 assert.equal(cashBalanceRollforward(b,accountRate,1).verified,true);
}
console.log('PASS purchase-only deduction and redemption-only addition');

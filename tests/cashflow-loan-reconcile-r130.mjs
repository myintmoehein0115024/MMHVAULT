import assert from 'node:assert/strict';
import {balanceBridge,cashMovementSummary,cashBalanceRollforward,loanMovementBreakdown} from '../js/mmhvault-cashflow-v2-balance-bridge.mjs';
import {auditMovements} from '../js/mmhvault-cashflow-v2-audit.mjs';
const scope={start:'2026-01-01',end:'2026-12-31',currency:'USD'};
const owner='test',rate=name=>({currency:name==='USD'?'USD':'THB',perUsd:name==='USD'?1:50});
const tx=(type,category,from_account,from_amount,to_account,to_amount,tx_date='2026-06-01')=>({user_id:owner,type,category,from_account,from_amount,to_account,to_amount,tx_date});
const rows=[
 tx('Income','Salary',null,0,'USD',1000),
 tx('Income','Salary',null,0,'THB',400),
 tx('Expense','Loan Out','USD',100,null,0),
 tx('Income','Loan Repayment',null,0,'USD',30),
 tx('Income','Debt',null,0,'USD',50),
 tx('Expense','PaidDeb','USD',20,null,0),
 tx('Transfer','Transfer','USD',100,'THB',3900),
 tx('Income','Opening',null,0,'USD',100,'2025-12-31'),
 tx('Income','Salary',null,0,'USD',5,'2027-01-01')
];
const groupOf=t=>['Loan Out','Loan Repayment','Debt','PaidDeb'].includes(t.category)?'Loans':t.type;
const snapshot={owner,verified:true,rows,accounts:[
 {name:'USD',currency:'USD',includedInCash:true,usdPerUnit:1,nativeBalance:965},
 {name:'THB',currency:'THB',includedInCash:true,usdPerUnit:0.025,nativeBalance:4300}
],cashRaw:1072.5,cash:1072.5,investments:0,receivable:70};
const investmentSource={owner,ready:true,customReady:true,rows:[],custom:[]};
const bridge=balanceBridge({scope,net:1008,displayRate:()=>1,snapshot,investmentSource,groupOf,isLinkedInvestment:()=>false,accountRate:rate,owner});
assert.equal(bridge.verified,true);
assert.equal(bridge.flowVerified,true);
const movement=cashMovementSummary(bridge,rate,1);
assert.equal(movement.loans,-40);
assert.equal(movement.net,965.5);
assert.equal(movement.transfers,-2.5);
assert.equal(movement.total,-42.5);
const audit=auditMovements({rows,scope,accountRate:rate,displayRate:()=>1,groupOf,isLinkedInvestment:()=>false,investmentSource,owner});
assert.deepEqual(loanMovementBreakdown(movement,audit),{inflow:80,outflow:120});
assert.deepEqual(audit.groups.find(g=>g.kind==='loans').loanParts,{borrowed:50,repaidToYou:30,lent:-100,paidByYou:-20,unclassified:0});
const roll=cashBalanceRollforward(bridge,rate,1);
assert.equal(roll.verified,true);
assert.equal(roll.opening,100);
assert.equal(roll.after,5);
assert.equal(roll.transfers,-2.5);
assert.ok(Math.abs(roll.rateBasis-2)<1e-9);
assert.equal(roll.currentCash,1072.5);
assert.equal(roll.calculated,movement.net+roll.opening+roll.after+roll.rateBasis+roll.clamp);
assert.equal(cashBalanceRollforward({...bridge,cash:9999},rate,1).verified,false);
assert.equal(cashBalanceRollforward({...bridge,verified:false},rate,1),null);
console.log('PASS loan directions, transfer valuation, opening, FX basis and cash rollforward');

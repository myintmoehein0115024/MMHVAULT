import assert from 'node:assert/strict';
import {cashMovementSummary,currentAssetSummary,loanMovementBreakdown} from '../js/mmhvault-cashflow-v2-balance-bridge.mjs';
const rate=name=>({perUsd:name==='Baht'?40:1});
const bridge={verified:true,flowVerified:true,net:800,details:[
 {name:'Dollar',includedInCash:true,cashRate:1,investment:-110,adjustments:-20,loans:-50,other:0,transfers:-100},
 {name:'Baht',includedInCash:true,cashRate:1/40,investment:0,adjustments:0,loans:0,other:0,transfers:3300}
]};
assert.deepEqual(cashMovementSummary(bridge,rate,1),{investment:-110,adjustments:-20,loans:-50,other:0,transfers:-17.5,total:-197.5,net:602.5});
assert.equal(cashMovementSummary(bridge,rate,40).net,-7100); // net is already in display currency
assert.equal(cashMovementSummary({...bridge,net:32000},rate,40).net,24100);
assert.equal(cashMovementSummary({...bridge,flowVerified:false},rate,1),null);
assert.equal(cashMovementSummary({...bridge,verified:false},rate,1),null);
assert.equal(cashMovementSummary({...bridge,net:NaN},rate,1),null);
assert.equal(cashMovementSummary(bridge,()=>null,1),null);
assert.equal(cashMovementSummary(bridge,rate,NaN),null);
assert.equal(cashMovementSummary({...bridge,details:[{...bridge.details[0],loans:NaN}]},rate,1),null);
console.log('PASS simplified cash movement summary');

assert.deepEqual(currentAssetSummary({verified:true,cash:6499.77,investments:1726.18,receivable:1040},1),{cash:6499.77,investment:1726.18,receivable:1040,total:9265.95});
assert.equal(currentAssetSummary({verified:false,cash:1,investments:2,receivable:3},1),null);
assert.equal(currentAssetSummary({verified:true,cash:1,investments:2,receivable:null},1),null);
assert.equal(currentAssetSummary({verified:true,cash:1,investments:2,receivable:3},40).total,240);
assert.equal(currentAssetSummary({verified:true,cash:1,investments:2,receivable:3},NaN),null);
assert.equal(currentAssetSummary({verified:true,cash:1,investments:2,receivable:-1},1),null);
assert.equal(currentAssetSummary({verified:true,cash:1e308,investments:1e308,receivable:0},1),null);

const loanAudit={groups:[{kind:'loans',complete:true,inflow:30,outflow:80,net:-50}]};
assert.deepEqual(loanMovementBreakdown({loans:-50},loanAudit),{inflow:30,outflow:80});
assert.equal(loanMovementBreakdown({loans:-49},loanAudit),null);
assert.equal(loanMovementBreakdown({loans:-50},{groups:[{...loanAudit.groups[0],complete:false}]}),null);
assert.equal(loanMovementBreakdown(null,loanAudit),null);

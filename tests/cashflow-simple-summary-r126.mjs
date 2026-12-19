import assert from 'node:assert/strict';
import {cashMovementSummary} from '../js/mmhvault-cashflow-v2-balance-bridge.mjs';
const rate=name=>({perUsd:name==='Baht'?40:1});
const bridge={verified:true,flowVerified:true,net:800,details:[
 {name:'Dollar',investment:-110,adjustments:-20,loans:-50,other:0,transfers:-100},
 {name:'Baht',investment:0,adjustments:0,loans:0,other:0,transfers:3300}
]};
assert.deepEqual(cashMovementSummary(bridge,rate,1),{investment:-110,adjustments:-20,loans:-50,other:0,total:-180,net:620});
assert.equal(cashMovementSummary(bridge,rate,40).net,-6400); // net is already in display currency
assert.equal(cashMovementSummary({...bridge,net:32000},rate,40).net,24800);
assert.equal(cashMovementSummary({...bridge,flowVerified:false},rate,1),null);
assert.equal(cashMovementSummary({...bridge,verified:false},rate,1),null);
assert.equal(cashMovementSummary({...bridge,net:NaN},rate,1),null);
assert.equal(cashMovementSummary(bridge,()=>null,1),null);
assert.equal(cashMovementSummary(bridge,rate,NaN),null);
assert.equal(cashMovementSummary({...bridge,details:[{...bridge.details[0],loans:NaN}]},rate,1),null);
console.log('PASS simplified cash movement summary');

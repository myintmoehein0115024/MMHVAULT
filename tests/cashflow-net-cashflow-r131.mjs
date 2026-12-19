import assert from 'node:assert/strict';
import {cashMovementSummary,cashBalanceRollforward} from '../js/mmhvault-cashflow-v2-balance-bridge.mjs';
const detail=(name,cashRate,transfers,extra={})=>({name,cashRate,includedInCash:true,ordinary:0,investment:0,adjustments:0,loans:0,other:0,opening:0,after:0,transfers,...extra});
const bridge=(details,net=0,cash=0,cashClamp=0)=>({verified:true,flowVerified:true,details,net,cash,cashClamp});
const rate=()=>({perUsd:1});
for(const [received,effect] of [[3900,-2.5],[4000,0],[4100,2.5]]){
 const b=bridge([detail('USD',1,-100),detail('THB',.025,received)],0,effect<0?0:effect,effect<0?-effect:0);
 const original=structuredClone(b);
 const m=cashMovementSummary(b,rate,1);
 assert.equal(m.transfers,effect);assert.equal(m.total,effect);assert.equal(m.net,effect);
 assert.equal(cashBalanceRollforward(b,rate,1).verified,true);
 assert.deepEqual(b,original,'native amounts never mutated');
}
const unequal=bridge([detail('A',1,-100),detail('B',1,97)],0,0,3);
assert.equal(cashMovementSummary(unequal,rate,1).net,-3);
assert.equal(cashBalanceRollforward(unequal,rate,1).verified,true);
const external=bridge([detail('Cash',1,-100,{ordinary:1000,opening:50,after:25}),detail('Noncash',null,100,{includedInCash:false})],1000,975);
assert.equal(cashMovementSummary(external,rate,1).net,900);
assert.equal(cashBalanceRollforward(external,rate,1).calculated,975);
assert.equal(cashMovementSummary(bridge([detail('Bad',null,-100)]),rate,1),null);
assert.equal(cashMovementSummary(bridge([detail('Bad',1,NaN)]),rate,1),null);
const fx=bridge([detail('A',1,-100,{ordinary:1000,loans:-50}),detail('THB',.025,3900)],40000,37800);
const movement=cashMovementSummary(fx,rate,40);
assert.equal(movement.total,-2100);assert.equal(movement.net,37900);
assert.equal(movement.transfers,-100);
assert.equal(cashBalanceRollforward({...fx,cash:37900},rate,40).verified,true);
assert.equal(cashBalanceRollforward(fx,rate,40).verified,false);
assert.equal(cashMovementSummary({...fx,flowVerified:false},rate,40),null);
console.log('PASS signed transfers, same-currency, cross-currency, excluded cash accounts, display currency and no double counting');

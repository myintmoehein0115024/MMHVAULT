import assert from 'node:assert/strict';
import {splitCashMovement,currentAssetSummary,cashMovementSummary,loanMovementBreakdown} from '../js/mmhvault-cashflow-v2-balance-bridge.mjs';
const detail={name:'USD',includedInCash:true,cashRate:1,investment:-100,adjustments:-12,other:3,transfers:-8,loans:-80};
for(const loan of [-80,0,57])for(const display of [1,40]){
 const m=cashMovementSummary({verified:true,flowVerified:true,net:1000*display,details:[{...detail,loans:loan}]},()=>({perUsd:1}),display);
 const split=splitCashMovement(m);
 assert.deepEqual(split,{adjustment:-117*display,loan:loan*display,net:(883+loan)*display});
 assert.equal(1000*display+split.adjustment+split.loan,split.net);
 assert.equal(splitCashMovement({...m,total:m.total+1}),null);
 const snapshot={verified:true,cash:883+loan+50,investments:137,receivable:86};
 const assets=currentAssetSummary(snapshot,display);
 assert.equal(assets.total,(883+loan+50+137+86)*display);
 assert.equal(assets.cash+assets.investment+assets.receivable,assets.total);
 assert.equal(assets.cash-split.net,50*display);
 assert.equal(splitCashMovement(null),null);
 assert.equal(currentAssetSummary({...snapshot,verified:false},display),null);
 assert.deepEqual(loanMovementBreakdown(m,{groups:[{kind:'loans',complete:true,inflow:Math.max(loan,0)*display,outflow:Math.max(-loan,0)*display,net:loan*display}]}),{inflow:Math.max(loan,0)*display,outflow:Math.max(-loan,0)*display});
}
console.log('PASS: separated signed loan movements, no double counting, current assets vs selected period, USD and THB');

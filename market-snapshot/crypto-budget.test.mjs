import assert from 'node:assert/strict';
import {claimQuoteRefresh,pauseQuoteRefresh,INTERVAL_MS,WINDOW_MS} from './crypto-budget.mjs';
function store(initial){
 let state=initial,queue=Promise.resolve();
 return {transaction(fn){const run=queue.then(()=>fn({get:async()=>structuredClone(state),put:async(k,v)=>{state=structuredClone(v)}}));queue=run.catch(()=>{});return run}};
}
const t=WINDOW_MS;
const s=store({version:1,paused:false,attempts:[]});
assert.equal(await claimQuoteRefresh(s,t,undefined),'disabled');
const results=await Promise.all(Array.from({length:30},()=>claimQuoteRefresh(s,t,2)));
assert.equal(results.filter(v=>v==='claimed').length,1);
assert.equal(await claimQuoteRefresh(s,t+INTERVAL_MS-1,2),'too-soon');
assert.equal(await claimQuoteRefresh(s,t+INTERVAL_MS,2),'claimed');
assert.equal(await claimQuoteRefresh(s,t+2*INTERVAL_MS,2),'exhausted');
assert.equal(await claimQuoteRefresh(s,t+WINDOW_MS,2),'claimed');
await pauseQuoteRefresh(s);
assert.equal(await claimQuoteRefresh(s,t+WINDOW_MS+INTERVAL_MS,2),'paused');
assert.equal(await claimQuoteRefresh(store(undefined),t,2),'invalid-state');
assert.equal(await claimQuoteRefresh(store({version:1,paused:false,attempts:[t+1]}),t,2),'invalid-state');
console.log('crypto budget: 9 assertions passed');

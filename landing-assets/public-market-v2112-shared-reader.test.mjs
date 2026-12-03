import assert from 'node:assert/strict';
import {FX_CODES} from './public-market-v2112.mjs';
import {createSharedReferenceReader,readBranchReference,marketReferenceView} from './public-market-v2112-shared-reader.mjs';
let now=Date.parse('2026-12-03T17:00:00Z'),hits=[],mode='raw';
const fx={version:1,fetchedAt:now,fx:{source:'ECB statistics (calculated USD cross-rates)',date:'2026-12-03',base:'USD',quotes:{THB:34,CNY:7,SGD:1.3,JPY:150,MYR:4,EUR:.9,GBP:.8}},gold:null};
const state={version:1,day:'2026-12-03',snapshot:fx};
const fetcher=async(path,opts)=>{
 hits.push(path);assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');
 const raw=path.startsWith('https://raw.githubusercontent.com/');
 if(raw){assert.equal(opts.mode,'cors');assert.equal(opts.referrerPolicy,'no-referrer');assert.equal(opts.cache,'default');return new Response(JSON.stringify(mode==='invalid'?{...state,memberId:'forbidden'}:state),{headers:{'content-type':'text/plain'}})}
 if(mode==='primary'&&path==='/v1/public-market-reference')return new Response(JSON.stringify(fx),{headers:{'content-type':'application/json'}});
 if(mode==='static'&&path.endsWith('.json'))return new Response(JSON.stringify(fx),{headers:{'content-type':'application/json'}});
 return new Response('',{status:503,headers:{'content-type':'text/plain'}});
};
const disabled=createSharedReferenceReader({fetcher,clock:()=>now});
assert.equal(await disabled.refresh(),null);assert.equal(hits.length,2);
const shared=createSharedReferenceReader({fetcher,clock:()=>now,allowBranch:true});
hits=[];const [a,b]=await Promise.all([shared.refresh(),shared.refresh()]);assert.deepEqual(a,b);assert.deepEqual(a,fx);assert.equal(hits.length,3);assert.equal(new Set(hits).size,3);
assert.equal(marketReferenceView(a,now).quotes.THB,34);assert.equal(marketReferenceView(b,now,'THB').quotes.CNY,7/34);assert.equal(marketReferenceView(b,now,'MMK').quotes.CNY,null);assert.equal(Object.hasOwn(marketReferenceView(a,now).quotes,'MMK'),false);
const mutated=shared.read();mutated.fx.quotes.THB=999;assert.equal(shared.read().fx.quotes.THB,34);
await shared.refresh();assert.equal(hits.length,3);
now+=300000;mode='invalid';await shared.refresh();assert.equal(hits.length,6);assert.equal(shared.read().fx.quotes.THB,34);
assert.equal(readBranchReference({...state,day:'2026-12-02'},now),null);assert.equal(readBranchReference({...state,snapshot:{...fx,memberId:'x'}},now),null);assert.equal(readBranchReference({...state,snapshot:{...fx,gold:{price:1}}},now),null);
now+=5*86400000;assert.equal(marketReferenceView(shared.read(),now).quotes.THB,null);assert.equal(readBranchReference(state,now),null);
now=fx.fetchedAt;hits=[];mode='primary';const pri=createSharedReferenceReader({fetcher,clock:()=>now,allowBranch:true});assert.deepEqual(await pri.refresh(),fx);assert.equal(hits.length,1);
hits=[];mode='static';const sta=createSharedReferenceReader({fetcher,clock:()=>now,allowBranch:true});assert.deepEqual(await sta.refresh(),fx);assert.equal(hits.length,2);
console.log('PASS: shared reference reader, branch opt-in, single flight, two consumers, personal-data isolation, expiry and fail-closed fallback (mock network)');

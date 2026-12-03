import assert from 'node:assert/strict';
import {FX_CODES} from './public-market-v2112.mjs';
import {createSharedReferenceReader,readBranchReference,marketReferenceView,marketGoldReferenceView} from './public-market-v2112-shared-reader.mjs';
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

// Gold-only path must never fall back to ECB or raw GitHub.
now=fx.fetchedAt;hits=[];let packet={version:1,fetchedAt:now,fx:null,gold:{source:'Gold API',symbol:'XAU',unit:'USD/troy oz',at:now-1000,price:2000}},offline=false;
const goldFetch=async(path,opts)=>{hits.push(path);assert.equal(path,'/v1/public-market-reference');assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');return offline?new Response('',{status:503}):Response.json(packet)};
assert.throws(()=>createSharedReferenceReader({fetcher:goldFetch,goldOnly:true,allowBranch:true}));
const g=createSharedReferenceReader({fetcher:goldFetch,clock:()=>now,goldOnly:true});
const [landing,market]=await Promise.all([g.refresh(),g.refresh()]);assert.deepEqual(landing,market);assert.equal(hits.length,1);
const v=marketGoldReferenceView(market,now);assert.equal(v.quote.price,2000);assert.equal(v.quote.unit,'USD/troy oz');assert.deepEqual(v.weights,[2000/31.1034768,2000,2000*16.329325/31.1034768]);
assert.equal(marketGoldReferenceView({...packet,fx:fx.fx},now).quote,null);
const detached=g.read();detached.gold.price=999;assert.equal(g.read().gold.price,2000);await g.refresh();assert.equal(hits.length,1);
now+=300000;packet={...packet,fetchedAt:now,gold:{...packet.gold,at:now-1000,price:2100},fx:fx.fx};await g.refresh();assert.equal(g.read().gold.price,2000);assert.equal(g.read().fx,null);assert.equal(hits.length,2);
now+=300000;offline=true;await g.refresh();assert.equal(g.read().gold.price,2000);assert.equal(hits.length,3);
now+=300000;await g.refresh();assert.equal(g.read().gold,null);assert.deepEqual(marketGoldReferenceView(g.read(),now).weights,[null,null,null]);assert.equal(hits.length,4);
now+=300000;offline=false;packet={version:1,fetchedAt:now,fx:null,gold:{source:'Gold API',symbol:'XAU',unit:'USD/troy oz',at:now-1000,price:2200}};await g.refresh();assert.equal(g.read().gold.price,2200);assert.equal(hits.length,5);
const other=createSharedReferenceReader({fetcher:goldFetch,clock:()=>now,goldOnly:true});assert.deepEqual(await other.refresh(),g.read());assert.equal(hits.length,6);assert.ok(hits.every(x=>x==='/v1/public-market-reference'));
console.log('PASS: Gold-only reader, concurrent consumers, no FX fallback, weight parity, immutable read, expiry and recovery (mock only)');

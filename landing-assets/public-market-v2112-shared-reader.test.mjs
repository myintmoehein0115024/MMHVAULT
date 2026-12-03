import assert from 'node:assert/strict';
import {FX_CODES} from './public-market-v2112.mjs';
import {createSharedReferenceReader,readBranchReference,marketReferenceView,marketGoldReferenceView,createAppGoldSpotReader} from './public-market-v2112-shared-reader.mjs';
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

// App adapter preserves the legacy producer payload, without any account/FX fields.
hits=[];const disabledApp=createAppGoldSpotReader({fetcher:goldFetch,clock:()=>now});assert.equal(disabledApp.enabled,false);await assert.rejects(()=>disabledApp.read(),/disabled/);assert.equal(hits.length,0);
const app=createAppGoldSpotReader({enabled:true,fetcher:goldFetch,clock:()=>now});const [appA,appB]=await Promise.all([app.read(),app.read()]);assert.deepEqual(appA,appB);assert.deepEqual(appA,{symbol:'XAU',currency:'USD',price:2200,updatedAt:new Date(packet.gold.at).toISOString()});assert.equal(hits.length,1);
appA.price=1;assert.equal((await app.read()).price,2200);assert.equal(hits.length,1);
now+=900001;offline=true;await assert.rejects(()=>app.read(),/unavailable/);assert.equal(hits.length,2);assert.ok(hits.every(p=>p==='/v1/public-market-reference'));
console.log('PASS: App Gold transport disabled by default, legacy payload fidelity, same-origin only, no direct fallback, expiry (mock only)');

// Exact reversible App transport-only diff against main; all formulas and other App code unchanged.
const {readFileSync}=await import('node:fs');const {execFileSync}=await import('node:child_process');
const approvedApp=execFileSync('git',['show','8f4b2a2cf926a5a930a99e660149980b94af4f6c:app.html'],{encoding:'utf8',maxBuffer:8*1024*1024});
let appSource=readFileSync('app.html','utf8');
const appEdits=[["const GOLD_SPOT_URL_V1='https://api.gold-api.com/price/XAU';","const GOLD_SPOT_URL_V1='https://api.gold-api.com/price/XAU';\n// Gold shared transport remains OFF until exact candidate and delivery are approved.\nconst MMH_GOLD_SHARED_ENABLED_V2112=false;\nlet mmhGoldSharedReaderV2112=null;\nasync function readSharedGoldSpotV2112(){\n  if(!MMH_GOLD_SHARED_ENABLED_V2112)throw Error('Shared gold disabled');\n  if(!mmhGoldSharedReaderV2112){const {createAppGoldSpotReader}=await import('/landing-assets/public-market-v2112-shared-reader.mjs');mmhGoldSharedReaderV2112=createAppGoldSpotReader({enabled:true,fetcher:(...args)=>fetch(...args)});}\n  return mmhGoldSharedReaderV2112.read();\n}"],["const mmhvaultMarketPageActiveV1522=()=>mmhvaultLegacyMarketActiveV296() || (mmhSharedReferenceRequestedV296() && document.getElementById('exchange')?.classList.contains('active'));","const mmhvaultGoldMarketActiveV2112=()=>mmhvaultLegacyMarketActiveV296() || (MMH_GOLD_SHARED_ENABLED_V2112 && document.getElementById('exchange')?.classList.contains('active'));\nconst mmhvaultMarketPageActiveV1522=()=>mmhvaultGoldMarketActiveV2112() || (mmhSharedReferenceRequestedV296() && document.getElementById('exchange')?.classList.contains('active'));"],["if(mmhvaultLegacyMarketActiveV296()&&now-mmhvaultGoldLastRunV296>=55000)","if(mmhvaultGoldMarketActiveV2112()&&now-mmhvaultGoldLastRunV296>=55000)"],["goldDelay=mmhvaultLegacyMarketActiveV296()?60000-","goldDelay=mmhvaultGoldMarketActiveV2112()?60000-"],["    const response=await fetch(GOLD_SPOT_URL_V1,{cache:'no-store',signal:controller.signal});\n    if(!response.ok)throw Error('HTTP '+response.status);\n    const data=await response.json(),price=Number(data?.price),stamp=Date.parse(data?.updatedAt);","    let data;\n    if(MMH_GOLD_SHARED_ENABLED_V2112)data=await readSharedGoldSpotV2112();\n    else{\n      const response=await fetch(GOLD_SPOT_URL_V1,{cache:'no-store',signal:controller.signal});\n      if(!response.ok)throw Error('HTTP '+response.status);\n      data=await response.json();\n    }\n    const price=Number(data?.price),stamp=Date.parse(data?.updatedAt);"]];
for(const [before,after] of appEdits.slice().reverse()){assert.equal(appSource.split(after).length,2);appSource=appSource.replace(after,before)}
assert.equal(appSource,approvedApp);
const actualApp=readFileSync('app.html','utf8');const fn=actualApp.slice(actualApp.indexOf('async function fetchGoldPrice(){'),actualApp.indexOf('function loadCachedGoldSpotV1(){'));
// Execute the actual App producer in an isolated fixture; no real network or real localStorage.
for(const enabled of [false,true]){let direct=0,shared=0,saved=null,applied=0;
 const host=new Function('enabled','legacy','sharedRead','save','applied',`const MMH_GOLD_SHARED_ENABLED_V2112=enabled,GOLD_SPOT_URL_V1='https://api.gold-api.com/price/XAU',GOLD_SPOT_CACHE_V1='fixture';let goldSpotBusyV1=false,goldSpotErrorV1='',goldSpotQuoteV1=null;const renderGoldPriceV1=()=>{},applyGoldSpotV1=applied,goldLiveTextV1=(_,en)=>en,fetch=legacy,readSharedGoldSpotV2112=sharedRead,localStorage={setItem:save};\n${fn}\nreturn async()=>{await fetchGoldPrice();return goldSpotQuoteV1}`);
 const payload={symbol:'XAU',currency:'USD',price:2000,updatedAt:new Date().toISOString()};
 const run=host(enabled,async url=>{direct++;assert.equal(url,'https://api.gold-api.com/price/XAU');return Response.json(payload)},async()=>{shared++;return payload},(_,v)=>{saved=JSON.parse(v)},()=>{applied++});
 assert.deepEqual(await run(),{price:payload.price,updatedAt:payload.updatedAt,cached:false});assert.deepEqual(saved,{price:payload.price,updatedAt:payload.updatedAt});assert.equal(applied,1);assert.equal(direct,enabled?0:1);assert.equal(shared,enabled?1:0);
}
console.log('PASS: exact reversible App transport-only diff, existing valuation formulas preserved, actual producer legacy/shared exclusive routing (mock only)');

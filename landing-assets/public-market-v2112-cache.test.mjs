import assert from 'node:assert/strict';
import {ENDPOINTS,FX_CODES} from './public-market-v2112.mjs';
import {PERIOD,GOLD_ONLY_PERIOD,durableStorageAdapter,createDurablePublicMarket,servePublicSnapshot} from './public-market-v2112-cache.mjs';
import worker,{PublicMarketSnapshot} from './public-market-v2112-worker.mjs';
let raw,flushFail=false,fail=false,calls=[];
const clone=x=>x===undefined?undefined:JSON.parse(JSON.stringify(x));
const storage={kv:{get:()=>clone(raw),put:(_,v)=>{raw=clone(v)}},transactionSync:fn=>fn(),sync:async()=>{if(flushFail)throw Error('disk unavailable')}};
let t=Date.parse('2026-12-01T12:00:00Z');
const xml='<Cube time="2026-12-01"><Cube currency="USD" rate="1.2"/>'+FX_CODES.filter(c=>c!=='EUR').map(c=>'<Cube currency="'+c+'" rate="3.6"/>').join('')+'</Cube>';
const fetcher=async(url,opts)=>{calls.push(url);assert.equal(opts.credentials,'omit');if(fail)throw Error('offline');return new Response(url===ENDPOINTS.fx?xml:JSON.stringify({symbol:'XAU',price:2000,updatedAt:new Date(t-1000).toISOString()}),{headers:{'content-type':url===ENDPOINTS.fx?'text/xml':'application/json'}})};
const make=()=>createDurablePublicMarket({store:durableStorageAdapter(storage),fetcher,clock:()=>t});
const first=make(),second=make();
assert.equal((await first.read()).gold,null);assert.equal(calls.length,0);
await Promise.all(Array.from({length:32},(_,i)=>(i%2?first:second).refresh()));
assert.equal(calls.length,2);assert.equal((await second.read()).gold.price,2000);
assert.equal((await make().refresh()).fx.quotes.THB,3);assert.equal(calls.length,2);
t+=PERIOD.gold-1;await make().refresh();assert.equal(calls.length,2);
t++;await make().refresh();assert.equal(calls.length,3);
fail=true;t+=PERIOD.gold;await first.refresh();assert.equal(calls.length,4);
await second.refresh();assert.equal(calls.length,4);assert.equal((await first.read()).gold.price,2000);
t+=900000;assert.equal((await first.read()).gold,null);
flushFail=true;await assert.rejects(()=>make().refresh());assert.equal(calls.length,4);
flushFail=false;await make().refresh();assert.equal(calls.length,4);
t+=PERIOD.gold;await make().refresh();assert.equal(calls.length,5);
let reads=0;
const read=async()=>{reads++;return first.read()};
for(const [path,method,headers] of [['/wrong','GET',{}],['/v1/public-market-reference?x=1','GET',{}],['/v1/public-market-reference','POST',{}],['/v1/public-market-reference','GET',{Cookie:'test'}],['/v1/public-market-reference','GET',{Authorization:'test'}]]){
 const r=await servePublicSnapshot(new Request('https://test.invalid'+path,{method,headers}),read,()=>t);assert.ok([400,404].includes(r.status));
}
assert.equal(reads,0);
const ok=await servePublicSnapshot(new Request('https://test.invalid/v1/public-market-reference'),read,()=>t);
assert.equal(ok.status,200);assert.equal(reads,1);assert.equal((await ok.json()).gold,null);assert.equal(calls.length,5);
const bad=await servePublicSnapshot(new Request('https://test.invalid/v1/public-market-reference'),async()=>{throw Error('offline')},()=>t);assert.equal(bad.status,503);
raw={version:99};await assert.rejects(()=>make().refresh());assert.equal(calls.length,5);
console.log('PASS: atomic reserve, restart persistence, concurrent refresh, cooldown, failed flush, expiry, public GET without provider calls (simulated storage/network)');

// Archived daily FX policy regression only. Never activate this provider.
raw=undefined;fail=false;calls=[];t=Date.parse('2026-12-03T16:36:59Z');
const daily=()=>createDurablePublicMarket({store:durableStorageAdapter(storage),fetcher,clock:()=>t,dailyFxOnly:true});
await daily().refresh();assert.equal(calls.length,0);
t+=999;await daily().refresh();assert.equal(calls.length,0); // 16:36:59.999 UTC
 t+=1;assert.equal(new Date(t).toISOString(),'2026-12-03T16:37:00.000Z');
 await Promise.all(Array.from({length:32},()=>daily().refresh()));assert.deepEqual(calls,[ENDPOINTS.fx]);
 assert.equal((await daily().read()).fx.quotes.THB,3);assert.equal((await daily().read()).gold,null);
t+=60000;await daily().refresh();assert.equal(calls.length,1);
t=Date.parse('2026-12-04T16:37:00Z');fail=true;await daily().refresh();await daily().refresh();assert.equal(calls.length,2);
t=Date.parse('2026-12-05T17:00:00Z');await daily().refresh();assert.equal(calls.length,2);
t=Date.parse('2026-12-07T16:37:00Z');flushFail=true;await assert.rejects(()=>daily().refresh());assert.equal(calls.length,2);flushFail=false;await daily().refresh();assert.equal(calls.length,2);
raw.gold.quote={source:'Gold API',symbol:'XAU',unit:'USD/troy oz',at:t-1000,price:2000};assert.equal((await daily().read()).gold,null);
console.log('PASS: archived daily FX reservation regression (mock only)');
// Gold-only policy: independent storage key, 10-minute minimum reservation interval, no FX.
const keyed=new Map();const ks={kv:{get:k=>clone(keyed.get(k)),put:(k,v)=>keyed.set(k,clone(v))},transactionSync:fn=>fn(),sync:async()=>{if(flushFail)throw Error('disk unavailable')}};
const oldStore=durableStorageAdapter(ks);oldStore.mutate(()=>({state:raw,write:true}));
const goldStore=durableStorageAdapter(ks,{goldOnly:true});assert.equal(goldStore.read(),undefined);
fail=false;calls=[];t=Date.parse('2026-12-03T12:00:00Z');
const gold=()=>createDurablePublicMarket({store:goldStore,fetcher,clock:()=>t,goldOnly:true});
assert.throws(()=>createDurablePublicMarket({store:goldStore,fetcher,clock:()=>t,goldOnly:true,dailyFxOnly:true}));
await Promise.all(Array.from({length:32},()=>gold().refresh()));assert.deepEqual(calls,[ENDPOINTS.gold]);assert.equal((await gold().read()).gold.price,2000);assert.equal((await gold().read()).fx,null);assert.equal(keyed.size,2);assert.deepEqual(oldStore.read(),raw);
t+=GOLD_ONLY_PERIOD-1;await gold().refresh();assert.equal(calls.length,1);t++;fail=true;await gold().refresh();await gold().refresh();assert.equal(calls.length,2);assert.equal((await gold().read()).gold.price,2000);
t+=GOLD_ONLY_PERIOD;flushFail=true;await assert.rejects(()=>gold().refresh());assert.equal(calls.length,2);flushFail=false;await gold().refresh();assert.equal(calls.length,2);assert.equal((await gold().read()).gold,null);assert.ok(calls.every(url=>url===ENDPOINTS.gold));
let dispatch=[];let packet={version:1,fetchedAt:Date.now(),fx:null,gold:null};const env={MARKET_PUBLIC_ENABLED:'1',MARKET_REFRESH_ENABLED:'1',PUBLIC_MARKET:{idFromName:n=>n,get:()=>({fetch:async(url,opts)=>{dispatch.push([url,opts?.method]);return Response.json(packet)}})}};
const request=new Request('https://test.invalid/v1/public-market-reference');const event={cron:'*/10 * * * *'};
for(const flags of [{},{MARKET_FREE_PLAN_CONFIRMED:'1'},{MARKET_GOLD_DISPLAY_APPROVED:'1'},{MARKET_FREE_PLAN_CONFIRMED:'true',MARKET_GOLD_DISPLAY_APPROVED:'1'}]){const e={...env,...flags};assert.equal((await worker.fetch(request,e)).status,503);await worker.scheduled(event,e)}
assert.equal(dispatch.length,0);const approvedEnv={...env,MARKET_FREE_PLAN_CONFIRMED:'1',MARKET_GOLD_DISPLAY_APPROVED:'1'};
await worker.scheduled({cron:'37 16 * * 1-5'},approvedEnv);await worker.scheduled({cron:'*/5 * * * *'},approvedEnv);assert.equal(dispatch.length,0);await worker.scheduled(event,{...approvedEnv,MARKET_REFRESH_ENABLED:'0'});assert.equal(dispatch.length,0);
await worker.scheduled(event,approvedEnv);assert.equal(dispatch.length,1);assert.equal(dispatch[0][1],'POST');assert.equal((await worker.fetch(request,approvedEnv)).status,200);assert.equal(dispatch.length,2);
packet={...packet,fx:{unexpected:true}};assert.equal((await worker.fetch(request,approvedEnv)).status,503);
assert.throws(()=>PublicMarketSnapshot.prototype.sourceFetch.call({env:approvedEnv},ENDPOINTS.fx,{}),/source disabled/);
assert.throws(()=>PublicMarketSnapshot.prototype.sourceFetch.call({env},ENDPOINTS.gold,{}),/source disabled/);
console.log('PASS: Gold-only policy, independent storage, one attempt per 10 minutes, no FX requests, expired quote hidden, disabled gates, exact cron (mock only)');

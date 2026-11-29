import assert from 'node:assert/strict';
import worker,{MarketSnapshot,marketEnabled,publicReadAllowed,fetchCurrencyOnly,isolatedProbeEnabled,probeCurrencyOnce} from './market-worker.mjs';
const env={MARKET_PUBLICATION_ALLOWED:'true',MARKET_SCHEDULE_ENABLED:'true',MARKET_QUOTA_VERIFIED:'true',MARKET_CURRENCY_API_KEY:'synthetic-key'};
assert.equal(marketEnabled(env),true);
for(const key of ['MARKET_PUBLICATION_ALLOWED','MARKET_SCHEDULE_ENABLED','MARKET_QUOTA_VERIFIED'])assert.equal(marketEnabled({...env,[key]:'false'}),false);
assert.equal(publicReadAllowed('GET','/v1/currencies','','https://mmhvault.com'),true);
assert.equal(publicReadAllowed('GET','/v1/currencies','','https://other.example'),false);
assert.equal(publicReadAllowed('POST','/v1/currencies','','https://mmhvault.com'),false);
assert.equal(publicReadAllowed('GET','/internal/scheduled','',''),false);
assert.equal(publicReadAllowed('GET','/v1/currencies','?refresh=1',''),false);
let calls=0;
const transport=async(url,options)=>{calls++;assert.equal(url,'https://setlive.myanmarnode.com/api/v1/market-prices/currencies');assert.equal(options.method,'GET');assert.equal(options.redirect,'manual');assert.equal(options.headers['X-API-Key'],'synthetic-key');return new Response(JSON.stringify({result:1,data:[]}),{headers:{'Content-Type':'application/json'}})};
assert.deepEqual(await fetchCurrencyOnly(env,transport),{result:1,data:[]});
await assert.rejects(fetchCurrencyOnly({...env,MARKET_PUBLICATION_ALLOWED:'false'},transport));
assert.equal(calls,1);
await assert.rejects(fetchCurrencyOnly(env,async()=>new Response('unavailable',{status:429})));
await assert.rejects(fetchCurrencyOnly(env,async()=>new Response('{}',{headers:{'Content-Type':'application/json'}})));
await assert.rejects(fetchCurrencyOnly(env,async()=>new Response('x'.repeat(262145),{headers:{'Content-Type':'application/json'}})));
console.log('PASS: isolated worker guard and synthetic transport');

const probeEnv={...env,MARKET_PROBE_ONCE:'true',MARKET_PUBLICATION_ALLOWED:'false',MARKET_SCHEDULE_ENABLED:'false'};
assert.equal(isolatedProbeEnabled(probeEnv),true);
assert.equal(marketEnabled(probeEnv),false);
for(const key of ['MARKET_PROBE_ONCE','MARKET_QUOTA_VERIFIED'])assert.equal(isolatedProbeEnabled({...probeEnv,[key]:'false'}),false);
for(const key of ['MARKET_PUBLICATION_ALLOWED','MARKET_SCHEDULE_ENABLED'])assert.equal(isolatedProbeEnabled({...probeEnv,[key]:'true'}),false);
assert.equal(publicReadAllowed('POST','/internal/probe-once','',''),false);
const now=Date.parse('2026-01-02T12:00:00Z'),time=new Date(now).toISOString();
const testPayload={result:1,data:[{series:{kind:'currency',code:'USD',unit:'unit',quote_type:'two_way',quote_currency:'MMK'},quote:{recorded_at:time,buy:100,sell:110},stale:false}]};
function probeStore(){const entries=new Map();let tail=Promise.resolve();return {entries,transaction(fn){const p=tail.then(()=>fn({get:async k=>entries.get(k),put:async(k,v)=>entries.set(k,v)}));tail=p.catch(()=>{});return p}}}
const store=probeStore();let attempts=0;
const invoke=()=>probeCurrencyOnce({store,now,fetchMarket:async()=>{attempts++;return testPayload}});
const result=await Promise.all(Array.from({length:30},invoke));
assert.equal(attempts,1);
assert.equal(result.filter(x=>x.status==='validated').length,1);
assert.equal(result.filter(x=>x.status==='already-attempted').length,29);
assert.equal((await probeCurrencyOnce({store,now:now+86400000,fetchMarket:async()=>{attempts++;return testPayload}})).status,'already-attempted');
assert.equal(attempts,1);
assert.equal(store.entries.size,1);
assert.deepEqual([...store.entries.values()][0],{status:'validated',count:1,asOf:time,at:time});
const failing=probeStore();let failures=0;
const fail=()=>probeCurrencyOnce({store:failing,now,fetchMarket:async()=>{failures++;throw Error('sensitive raw error')}});
assert.equal((await fail()).status,'upstream-unavailable');
assert.equal((await fail()).status,'already-attempted');
assert.equal(failures,1);
assert.equal([...failing.entries.values()][0].status,'upstream-unavailable');
console.log('PASS: isolated one-attempt probe, no publication, persistent no-retry guard and metadata-only result');

const failuresByStatus=[[302,'redirect'],[307,'redirect'],[401,'authentication'],[403,'permission'],[429,'rate-limit'],[404,'http-client'],[503,'http-server']];
for(const [status,reason] of failuresByStatus){
 const t=probeStore();
 const result=await probeCurrencyOnce({store:t,now,fetchMarket:()=>fetchCurrencyOnly(probeEnv,async()=>new Response('sensitive upstream body',{status}))});
 assert.deepEqual(result,{status:'upstream-unavailable',reason});
 assert.equal(JSON.stringify([...t.entries.values()]).includes('sensitive'),false);
}
for(const [reason,request] of [
 ['transport',async()=>{throw Error('sensitive transport error')}],
 ['timeout',async()=>{throw new DOMException('sensitive timeout details','TimeoutError')}],
 ['content-type',async()=>new Response('sensitive text')],
 ['json',async()=>new Response('sensitive malformed JSON',{headers:{'Content-Type':'application/json'}})],
 ['shape',async()=>new Response('{"private":"sensitive"}',{headers:{'Content-Type':'application/json'}})],
 ['body-limit',async()=>new Response('x'.repeat(262145),{headers:{'Content-Type':'application/json'}})]
]){
 const t=probeStore();
 const result=await probeCurrencyOnce({store:t,now,fetchMarket:()=>fetchCurrencyOnly(probeEnv,request)});
 assert.deepEqual(result,{status:'upstream-unavailable',reason});
 assert.equal(JSON.stringify([...t.entries.values()]).includes('sensitive'),false);
}
assert.equal([...failing.entries.values()][0].reason,'unknown');
console.log('PASS: allowlisted failure classification, no raw upstream data');

const diagnosticEnv={...probeEnv,MARKET_PROBE_ONCE:'false',MARKET_PROBE_DIAGNOSTIC_ONCE:'true'};
assert.equal(isolatedProbeEnabled(diagnosticEnv),true);
assert.equal(marketEnabled(diagnosticEnv),false);
assert.equal(isolatedProbeEnabled({...diagnosticEnv,MARKET_PROBE_ONCE:'true'}),false);
assert.equal(isolatedProbeEnabled({...diagnosticEnv,MARKET_PROBE_DIAGNOSTIC_ONCE:'false'}),false);
for(const key of ['MARKET_PUBLICATION_ALLOWED','MARKET_SCHEDULE_ENABLED'])assert.equal(isolatedProbeEnabled({...diagnosticEnv,[key]:'true'}),false);
assert.equal(isolatedProbeEnabled({...diagnosticEnv,MARKET_QUOTA_VERIFIED:'false'}),false);
let diagnosticCalls=0;
const diagnostic=(store)=>probeCurrencyOnce({store,now,diagnostic:true,fetchMarket:async()=>{diagnosticCalls++;return testPayload}});
assert.equal((await diagnostic(probeStore())).status,'already-attempted');
assert.equal((await diagnostic(store)).status,'already-attempted');
assert.equal(diagnosticCalls,0);
const original=JSON.stringify([...failing.entries.values()][0]);
const diagnosticResults=await Promise.all(Array.from({length:30},()=>diagnostic(failing)));
assert.equal(diagnosticCalls,1);
assert.equal(diagnosticResults.filter(x=>x.status==='validated').length,1);
assert.equal(diagnosticResults.filter(x=>x.status==='already-attempted').length,29);
assert.equal(JSON.stringify(failing.entries.get('isolated-probe-v280-once')),original);
assert.equal(failing.entries.size,2);
assert.equal((await diagnostic(failing)).status,'already-attempted');
assert.equal(diagnosticCalls,1);
console.log('PASS: separate diagnostic claim requires failed original, mutually exclusive gates, one additional attempt only');

let redirectedCalls=0;
await assert.rejects(fetchCurrencyOnly(env,async()=>{redirectedCalls++;return new Response(null,{status:302,headers:{Location:'https://example.invalid/private'}})}),e=>e.code==='redirect');
assert.equal(redirectedCalls,1);
const originalTimeout=AbortSignal.timeout;
try{
 AbortSignal.timeout=()=>{throw Error('sensitive initialization error')};
 let initCalls=0;
 await assert.rejects(fetchCurrencyOnly(env,async()=>{initCalls++;return new Response('{}')}),e=>e.code==='request-init');
 assert.equal(initCalls,0);
}finally{AbortSignal.timeout=originalTimeout}
console.log('PASS: timeout/setup separation and no redirect follow or secret forwarding');

const repairEnv={...probeEnv,MARKET_PROBE_ONCE:'false',MARKET_PROBE_DIAGNOSTIC_ONCE:'false',MARKET_PROBE_REPAIR_ONCE:'true'};
assert.equal(isolatedProbeEnabled(repairEnv),true);
assert.equal(marketEnabled(repairEnv),false);
for(const key of ['MARKET_PROBE_ONCE','MARKET_PROBE_DIAGNOSTIC_ONCE','MARKET_PUBLICATION_ALLOWED','MARKET_SCHEDULE_ENABLED'])assert.equal(isolatedProbeEnabled({...repairEnv,[key]:'true'}),false);
assert.equal(isolatedProbeEnabled({...repairEnv,MARKET_QUOTA_VERIFIED:'false'}),false);
assert.equal(isolatedProbeEnabled({...repairEnv,MARKET_PROBE_REPAIR_ONCE:'false'}),false);
const repaired=probeStore();let repairCalls=0;
const repair=(store)=>probeCurrencyOnce({store,now,repair:true,fetchMarket:async()=>{repairCalls++;return testPayload}});
assert.equal((await repair(repaired)).status,'already-attempted');
assert.equal((await repair(failing)).status,'already-attempted');
await probeCurrencyOnce({store:repaired,now,fetchMarket:async()=>{throw Error('synthetic failure')}});
assert.equal((await repair(repaired)).status,'already-attempted');
await probeCurrencyOnce({store:repaired,now,diagnostic:true,fetchMarket:()=>fetchCurrencyOnly(diagnosticEnv,async()=>{throw Error('synthetic transport failure')})});
const preserved=JSON.stringify([...repaired.entries]);
const repairResults=await Promise.all(Array.from({length:30},()=>repair(repaired)));
assert.equal(repairCalls,1);
assert.equal(repairResults.filter(x=>x.status==='validated').length,1);
assert.equal(repairResults.filter(x=>x.status==='already-attempted').length,29);
assert.equal(JSON.stringify([...repaired.entries].slice(0,2)),preserved);
assert.equal((await repair(repaired)).status,'already-attempted');
assert.equal((await probeCurrencyOnce({store:repaired,now,repair:true,diagnostic:true,fetchMarket:async()=>{repairCalls++;return testPayload}})).status,'already-attempted');
assert.equal(repairCalls,1);
console.log('PASS: repaired transport verification requires both prior failures, one isolated attempt and unchanged historical claims');

for(const key of ['MARKET_PROBE_ONCE','MARKET_PROBE_DIAGNOSTIC_ONCE','MARKET_PROBE_REPAIR_ONCE'])for(const value of ['true','unexpected'])assert.equal(marketEnabled({...env,[key]:value}),false);
assert.equal(publicReadAllowed('GET','/v1/currencies','',null),false);
assert.equal(publicReadAllowed('GET','/v1/currencies','','null'),false);
let cacheReads=0;
const readEnv={
 ...env,
 MARKET_SNAPSHOT:{
  idFromName(name){assert.equal(name,'personal-public-currency-v1');return name},
  get(){
   return {
    async fetch(input,options){
     assert.equal(input,'https://internal.invalid/internal/snapshot');
     assert.equal(options,undefined);
     cacheReads++;
     return new Response(JSON.stringify({version:1,base:'MMK',quotes:{}}),{headers:{'Content-Type':'application/json'}});
    }
   };
  }
 }
};
const browserRead=new Request('https://fixture.invalid/v1/currencies',{headers:{Origin:'https://mmhvault.com'}});
assert.equal((await worker.fetch(browserRead,{...readEnv,MARKET_PUBLICATION_ALLOWED:'false'})).status,503);
assert.equal((await worker.fetch(new Request('https://fixture.invalid/v1/currencies'),readEnv)).status,404);
assert.equal((await worker.fetch(new Request('https://fixture.invalid/v1/currencies',{headers:{Origin:'https://other.invalid'}}),readEnv)).status,404);
assert.equal((await worker.fetch(new Request('https://fixture.invalid/v1/currencies?refresh=1',{headers:{Origin:'https://mmhvault.com'}}),readEnv)).status,404);
assert.equal((await worker.fetch(new Request('https://fixture.invalid/internal/scheduled',{method:'POST',headers:{Origin:'https://mmhvault.com'}}),readEnv)).status,404);
assert.equal(cacheReads,0);
const reads=await Promise.all(Array.from({length:30},()=>worker.fetch(browserRead,readEnv)));
assert.ok(reads.every(r=>r.status===200));
assert.equal(cacheReads,30);
console.log('PASS: cross-origin read-only route rejects missing/foreign origins, refresh requests and conflicting probe modes');

// Twenty-one artificial codes/values exercise capacity, not the provider's real currency list.
const fixtureCodes=['USD','THB','CNY','EUR','SGD','MYR','JPY','GBP','KRW','AED','TWD','AUD','NZD','CAD','HKD','INR','MOP','PHP','KHR','VND','LAK'];
const fullStore=probeStore();
const fullEnv={...env};
const instance=new MarketSnapshot({storage:fullStore},fullEnv);
fullEnv.MARKET_SNAPSHOT={idFromName:name=>name,get:()=>({fetch:(input,options)=>instance.fetch(new Request(input,options))})};
const actualFetch=globalThis.fetch;
let upstreamRequests=0;
try{
 globalThis.fetch=async(url,options)=>{
  assert.equal(url,'https://setlive.myanmarnode.com/api/v1/market-prices/currencies');
  assert.equal(options.headers['X-API-Key'],'synthetic-key');
  upstreamRequests++;
  const at=new Date().toISOString();
  return new Response(JSON.stringify({result:1,data:fixtureCodes.map((code,i)=>({series:{kind:'currency',code,unit:'unit',quote_type:'two_way',quote_currency:'MMK'},quote:{recorded_at:at,buy:100+i,sell:110+i,buy_change:i%3-1,sell_change:0},stale:false}))}),{headers:{'Content-Type':'application/json'}});
 };
 assert.equal((await worker.fetch(browserRead,fullEnv)).status,503);
 const pending=[];
 await worker.scheduled({cron:'* * * * *'},fullEnv,{waitUntil:p=>pending.push(p)});
 assert.equal(pending.length,0);
 await worker.scheduled({cron:'0 */2 * * *'},fullEnv,{waitUntil:p=>pending.push(p)});
 await Promise.all(pending);
 assert.equal(upstreamRequests,1);
 const snapshots=await Promise.all(Array.from({length:30},async()=>{const res=await worker.fetch(browserRead,fullEnv);assert.equal(res.status,200);assert.equal(res.headers.get('Access-Control-Allow-Origin'),'https://mmhvault.com');return res.json()}));
 assert.equal(upstreamRequests,1);
 for(const snap of snapshots){
  assert.deepEqual(Object.keys(snap.quotes).sort(),[...fixtureCodes].sort());
  assert.equal(snap.quotes.USD.buy,100);
  assert.equal(snap.quotes.LAK.sell,130);
  assert.equal(snap.stale,false);
  assert.equal(JSON.stringify(snap).includes('synthetic-key'),false);
  assert.deepEqual(snap,snapshots[0]);
 }
 assert.equal(fullStore.entries.get('attemptSlots').length,1);
}finally{globalThis.fetch=actualFetch}
console.log('PASS: synthetic 21-currency scheduled Worker to shared cache to 30 identical public-read responses; no real network');

import assert from 'node:assert/strict';
import {marketEnabled,publicReadAllowed,fetchCurrencyOnly,isolatedProbeEnabled,probeCurrencyOnce} from './market-worker.mjs';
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

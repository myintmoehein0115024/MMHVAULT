// Offline only: no Cloudflare API, deployed Worker, remote bindings or network.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
let worker,PublicMarketSnapshot;
let passed=0;const check=(ok,msg)=>{assert.ok(ok,msg);passed++};
const source=await readFile(new URL('./personal-v2112-dashboard-worker.mjs',import.meta.url),'utf8');
check(!/^\s*import /m.test(source),'single module');check(!/https:\/\/coinxview\.com\/api|https:\/\/api\.gold-api\.com/.test(source),'no provider URLs');
const now=Date.UTC(2026,11,9,1,0,12),at=now-now%60000,token='a'.repeat(64);
const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,'0')).join('');
const originalNow=Date.now,originalFetch=globalThis.fetch,originalLog=console.log;
let remoteCalls=0,dispatches=0,testNow=now;const names=[],data=new Map();
const storage={kv:{get:k=>structuredClone(data.get(k)),put:(k,v)=>data.set(k,structuredClone(v)),delete:k=>data.delete(k)},transactionSync(fn){const snapshot=structuredClone(data);try{return fn()}catch(e){data.clear();for(const [k,v] of snapshot)data.set(k,v);throw e}},async sync(){}};
const env={MARKET_QA_DASHBOARD_TRIAL:'20261209-dashboard-a',MARKET_QA_ENABLED:'1',MARKET_QA_CRON_ENABLED:'1',MARKET_PUBLIC_ENABLED:'0',MARKET_REFRESH_ENABLED:'0',MARKET_CRON_TEST_ENABLED:'0',MARKET_TRIGGER_PROBE_ENABLED:'0',MARKET_QA_START_MS:String(at),MARKET_QA_UNTIL_MS:String(at+300000),MARKET_QA_INTERNAL_TOKEN:token,MARKET_QA_TOKEN_SHA256:digest};
env.PUBLIC_MARKET={idFromName(name){names.push(name);return name},get(id){return {fetch(url,init){dispatches++;return new PublicMarketSnapshot({storage},env).fetch(new Request(url,init))}}}};
const event={scheduledTime:at,cron:'0 1 9 12 *'};
try{
 Date.now=()=>testNow;({default:worker,PublicMarketSnapshot}=await import('./personal-v2112-dashboard-worker.mjs'));globalThis.fetch=async()=>{remoteCalls++;throw Error('Network forbidden')};console.log=()=>{};
 for(const req of [new Request('https://example.invalid/v1/public-market-board'),new Request('https://example.invalid/__mmh-landing-board-qa',{method:'POST',headers:{'X-MMH-QA-Token':token}})]){
 const res=await worker.fetch(req,env);check(res.status===404&&res.headers.get('cache-control')==='no-store','public HTTP closed');
 }
 check((await worker.scheduled(event,{})).stage==='cron-gate-closed','default closed');
 for(const patch of [{MARKET_QA_DASHBOARD_TRIAL:'old'},{MARKET_QA_ENABLED:'0'},{MARKET_QA_CRON_ENABLED:'0'},{MARKET_PUBLIC_ENABLED:'1'},{MARKET_REFRESH_ENABLED:'1'},{MARKET_TRIGGER_PROBE_ENABLED:'1'},{MARKET_CRON_TEST_ENABLED:'1'},{MARKET_QA_START_MS:String(at-600000)},{MARKET_QA_UNTIL_MS:String(at+300001)}]){
 check((await worker.scheduled(event,{...env,...patch})).stage==='cron-gate-closed','invalid gate');
 }
 for(const e of [{...event,cron:'* * * * *'},{...event,scheduledTime:at+60000},{...event,scheduledTime:now+1}]){
 check((await worker.scheduled(e,env)).stage==='cron-gate-closed','wrong event');
 }
 check(dispatches===0&&data.size===0,'no dispatch or storage while closed');
 const denied=await new PublicMarketSnapshot({storage},env).fetch(new Request('https://internal.market.invalid/__mmh-landing-board-qa',{method:'POST',headers:{'X-MMH-QA-Token':'b'.repeat(64)}}));
 check(denied.status===404&&data.size===0,'bad credential denied');
 const result=await worker.scheduled(event,env);
 check(result.pass===true&&result.stage==='complete',JSON.stringify({check:'one shot passed',stage:result.stage,pass:result.pass,dispatches}));
 check(result.mockProviderCalls===2&&result.consumerReads===2&&result.concurrentRefreshes===8,'concurrency and consumer parity');
 check(result.realProviderCalls===0&&remoteCalls===0,'zero real requests');
 check(result.cacheCleanup===true&&result.oneShotMarkerRetained===true&&data.size===1,'cleanup marker only');
 check(names.length===1&&names[0]==='mmh-landing-board-qa-20261209-dashboard-a','fresh isolated object');
 const replay=await worker.scheduled(event,env);check(replay.stage==='already-consumed'&&replay.pass===false&&data.size===1,'replay blocked');
 testNow=at+300000;check((await worker.scheduled(event,env)).stage==='cron-gate-closed','expiry closed');
 check(dispatches===2&&remoteCalls===0,'bounded internal dispatches, no network');
}finally{Date.now=originalNow;globalThis.fetch=originalFetch;console.log=originalLog}
console.log(JSON.stringify({passed,remoteCalls,scope:'actual bundled worker / simulated SQLite storage and internal binding; no deployed runtime'}));

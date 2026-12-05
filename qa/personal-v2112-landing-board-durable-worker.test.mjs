import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import worker,{PublicMarketSnapshot} from './personal-v2112-landing-board-durable-worker.mjs';
let checks=0,invocations=0;
const check=(b,label)=>{assert.ok(b,label);checks++};
const token=randomBytes(32).toString('hex'),digest=createHash('sha256').update(token).digest('hex'),now=Date.now();
const path='/__mmh-landing-board-qa',url='https://qa.invalid'+path;
const values=new Map(),storage={kv:{get:k=>structuredClone(values.get(k)),put:(k,v)=>values.set(k,structuredClone(v)),delete:k=>values.delete(k)},transactionSync(fn){const old=new Map(values);try{return fn()}catch(e){values.clear();for(const [k,v] of old)values.set(k,v);throw e}},async sync(){}};
const env={MARKET_QA_ENABLED:'1',MARKET_QA_START_MS:String(now-1000),MARKET_QA_UNTIL_MS:String(now+120000),MARKET_QA_TOKEN_SHA256:digest,MARKET_PUBLIC_ENABLED:'0',MARKET_REFRESH_ENABLED:'0',MARKET_CRON_TEST_ENABLED:'0',MARKET_TRIGGER_PROBE_ENABLED:'0'};
const object=new PublicMarketSnapshot({storage},env);
env.PUBLIC_MARKET={idFromName:name=>{assert.equal(name,'mmh-landing-board-qa-20261205-a');return name},get:()=>({fetch:(u,opts)=>{invocations++;return object.fetch(new Request(u,opts))}})};
globalThis.fetch=async()=>{throw Error('External fetch prohibited')};
const request=(t=token,u=url,method='POST',headers={})=>new Request(u,{method,headers:{'X-MMH-QA-Token':t,...headers}});
for(const [label,r,e] of [
 ['closed',request(),{...env,MARKET_QA_ENABLED:'0'}],
 ['expired',request(),{...env,MARKET_QA_START_MS:String(now-60000),MARKET_QA_UNTIL_MS:String(now-1000)}],
 ['long window',request(),{...env,MARKET_QA_UNTIL_MS:String(now+600000)}],
 ['wrong token',request('0'.repeat(64)),env],
 ['public route',request(token,'https://qa.invalid/v1/public-market-board'),env],
 ['GET rejected',request(token,url,'GET'),env],
 ['cookie rejected',request(token,url,'POST',{Cookie:'fixture=1'}),env],
 ['query rejected',request(token,url+'?x=1'),env],
 ['refresh flag',request(),{...env,MARKET_REFRESH_ENABLED:'1'}]
])check((await worker.fetch(r,e)).status===404,label);
check(invocations===0&&values.size===0,'denied requests do not touch object');
const results=await Promise.all([worker.fetch(request(),env),worker.fetch(request(),env)]);
const statuses=results.map(r=>r.status).sort();check(statuses[0]===200&&statuses[1]===409,'one-shot concurrent invocation');
const success=await results.find(r=>r.status===200).json();
check(success.pass===true&&success.mockProviderCalls===2&&success.consumerReads===2&&success.concurrentRefreshes===8&&success.realProviderCalls===0,'shared synthetic integration');
check(success.cacheCleanup===true&&values.size===1&&values.get('landing-board-v2112-synthetic-qa-claimed')===true,'only replay marker retained');
check((await worker.fetch(request(),env)).status===409,'repeat denied');
check(typeof worker.scheduled==='undefined','no scheduled handler');
console.log(JSON.stringify({passed:checks,actualRemoteRuntime:false,realProviderCalls:0,scope:'Node request handling and simulated SQLite storage'}));

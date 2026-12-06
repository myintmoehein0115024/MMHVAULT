import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRealTrialClass} from './personal-v2112-landing-board-real-worker.mjs';
import {createCronHandler,cronFor} from './personal-v2112-landing-board-real-cron-worker.mjs';
import {COINS} from '../landing-assets/public-market-board-v2112.mjs';
import {KEY} from './personal-v2112-landing-board-real-store.mjs';
const at=Math.floor(Date.now()/60000)*60000,token='a'.repeat(64),digest=createHash('sha256').update(token).digest('hex');
const env={MARKET_QA_ENABLED:'1',MARKET_QA_CRON_ENABLED:'1',MARKET_QA_REAL_ENABLED:'1',MARKET_QA_FREE_VERIFIED:'1',MARKET_QA_START_MS:String(at),MARKET_QA_UNTIL_MS:String(at+300000),MARKET_QA_INTERNAL_TOKEN:token,MARKET_QA_TOKEN_SHA256:digest,MARKET_PUBLIC_ENABLED:'0',MARKET_REFRESH_ENABLED:'0',MARKET_CRON_TEST_ENABLED:'0',MARKET_TRIGGER_PROBE_ENABLED:'0'};
const path='https://internal.market.invalid/__mmh-landing-real-board-qa',event={scheduledTime:at,cron:cronFor(at)};
const claim='landing-board-v2112-real-qa-claimed';
const req=(url=path,t=token)=>new Request(url,{method:'POST',headers:{'X-MMH-QA-Token':t}});
let passed=0,network=0;
const check=(v,m)=>{assert.ok(v,m);passed++};
function fixture(mode='ok',bindings=env){
 const kv=new Map(),calls=[],logs=[];
 // Match the SQLite-backed Durable Object KV API, not only Map.set.
 kv.put=(key,value)=>kv.set(key,value);
 const storage={kv,transactionSync(fn){const old=new Map(kv);try{return fn()}catch(e){kv.clear();for(const [k,v] of old)kv.set(k,v);throw e}},async sync(){if(mode==='flush-failure')throw Error('fixture failed')}};
 const Fake=createRealTrialClass({fetcher:async(url,options)=>{
  calls.push(url);check(options.method==='GET'&&options.credentials==='omit'&&options.redirect==='error','bounded read-only transport');
  if(url==='https://coinxview.com/api/v1/coins?symbols=BTC,ETH,BNB,SOL,XRP,DOGE'){
   if(mode==='source-failure')return new Response('private-provider-error',{status:429});
   return Response.json({updated:Date.now(),data:COINS.map((symbol,i)=>({symbol,price_usd:12345+i,wrapped:false,stablecoin:false,change_24h:i===0?2:null}))});
  }
  if(url==='https://api.gold-api.com/price/XAU')return Response.json({symbol:'XAU',price:23456,updatedAt:new Date().toISOString()});
  network++;throw Error('Unrecognized test URL');
 }});
 const obj=new Fake({storage},bindings);
 const handler=createCronHandler({clock:()=>at+1000,emit:x=>logs.push(x),invoke:r=>obj.fetch(r)});
 return {obj,handler,kv,calls,logs};
}
const a=fixture();
check((await a.handler.fetch(req())).status===404,'public route closed');
check((await a.obj.fetch(req('https://other.invalid/__mmh-landing-real-board-qa'))).status===404,'wrong origin rejected');
check((await a.obj.fetch(req(path,'b'.repeat(64)))).status===404,'wrong nonce rejected');
for(const b of [{...env,MARKET_QA_REAL_ENABLED:'0'},{...env,MARKET_QA_FREE_VERIFIED:'0'},{...env,MARKET_PUBLIC_ENABLED:'1'},{...env,MARKET_QA_CRON_ENABLED:'0'}]){
 const f=fixture('ok',b);check((await f.handler.scheduled(event,b)).invoked===false&&f.calls.length===0,'closed gate no dispatch');check((await f.obj.fetch(req())).status===404,'DO gate independently closed');
}
check((await a.handler.scheduled({...event,scheduledTime:at+60000},env)).invoked===false,'adjacent minute denied');
check(a.calls.length===0,'no provider dispatch before valid trigger');
let good;
try{good=await a.handler.scheduled(event,env)}catch(e){console.log(JSON.stringify({fixtureFailure:a.logs.at(-1),fixtureDispatchCount:a.calls.length,fixtureCachePresent:a.kv.has(KEY),fixtureClaimPresent:a.kv.has(claim)}));throw e}
check(good.pass&&good.realProviderCalls===2&&good.cryptoRequests===1&&good.goldRequests===1&&good.consumerReads===2&&good.concurrentRefreshes===8,'single shared snapshot');
check(a.calls.length===2&&new Set(a.calls).size===2,'exactly one request per source');
check(!a.kv.has(KEY)&&a.kv.get(claim)===true,'cache removed and claim retained');
check((await a.handler.scheduled(event,env)).stage==='already-consumed'&&a.calls.length===2,'no replay calls');
const f=fixture('source-failure');
await assert.rejects(f.handler.scheduled(event,env),/Isolated Cron QA failed/);passed++;
check(f.calls.length===2&&f.logs.at(-1).stage==='source-validation'&&!f.kv.has(KEY)&&f.kv.get(claim)===true,'invalid source fails with cleanup, no retry');
check((await f.handler.scheduled(event,env)).stage==='already-consumed'&&f.calls.length===2,'failed run cannot replay');
const g=fixture('flush-failure');
await assert.rejects(g.handler.scheduled(event,env),/Isolated Cron QA failed/);passed++;
check(g.calls.length===0,'durability failure prevents upstream dispatch');
check(!JSON.stringify([...a.logs,...f.logs,...g.logs]).includes(token)&&!JSON.stringify([...a.logs,...f.logs,...g.logs]).includes('private-provider-error')&&!JSON.stringify(a.logs).includes('12345')&&!JSON.stringify(a.logs).includes('23456'),'no raw prices, credentials or upstream error text in logs');
check(network===0,'no unrecognized transport');
console.log(JSON.stringify({passed,remoteCalls:0,activeSchedule:false,scope:'Node real-data trial code with injected fixture transport and mock SQLite'}));

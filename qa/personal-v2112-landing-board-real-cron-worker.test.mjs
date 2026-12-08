import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRealTrialClass,TRIAL_ID,OBJECT} from './personal-v2112-landing-board-real-worker.mjs';
import {createCronHandler,cronFor} from './personal-v2112-landing-board-real-cron-worker.mjs';
import {COINS} from '../landing-assets/public-market-board-v2112.mjs';
import {diagnoseSource,safeSourceStage} from './personal-v2112-landing-board-real-source-diagnostics.mjs';
import {loadBoardSource,PERIOD} from '../landing-assets/public-market-board-service-v2112.mjs';
import {KEY} from './personal-v2112-landing-board-real-store.mjs';
const at=Math.floor(Date.now()/60000)*60000,token='a'.repeat(64),digest=createHash('sha256').update(token).digest('hex');
const env={MARKET_QA_TRIAL_ID:TRIAL_ID,MARKET_QA_ENABLED:'1',MARKET_QA_CRON_ENABLED:'1',MARKET_QA_REAL_ENABLED:'1',MARKET_QA_FREE_VERIFIED:'1',MARKET_QA_START_MS:String(at),MARKET_QA_UNTIL_MS:String(at+300000),MARKET_QA_INTERNAL_TOKEN:token,MARKET_QA_TOKEN_SHA256:digest,MARKET_PUBLIC_ENABLED:'0',MARKET_REFRESH_ENABLED:'0',MARKET_CRON_TEST_ENABLED:'0',MARKET_TRIGGER_PROBE_ENABLED:'0'};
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
  calls.push(url);check(options.method==='GET'&&options.credentials==='omit'&&options.redirect==='manual','bounded read-only transport');
  if(url==='https://coinxview.com/api/v1/coins?symbols=BTC,ETH,BNB,SOL,XRP,DOGE'){
   if(mode==='source-failure')return new Response('private-provider-error',{status:429});
   return Response.json({updated:Date.now(),data:COINS.map((symbol,i)=>({symbol,price_usd:12345+i,wrapped:false,stablecoin:false,change_24h:i===0?2:null}))});
  }
  if(url==='https://api.gold-api.com/price/XAU')return Response.json({symbol:'XAU',price:23456,updatedAt:new Date(Date.now()-(mode==='gold-stale'?900001:0)).toISOString()});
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
check(OBJECT==='mmh-landing-real-board-qa-20261208-c'&&OBJECT!=='mmh-landing-real-board-qa-20261206-a'&&OBJECT!=='mmh-landing-real-board-qa-20261207-b','fresh pinned object identity preserves old marker');
for(const b of [{...env,MARKET_QA_TRIAL_ID:'20261206-a'},{...env,MARKET_QA_TRIAL_ID:'20261207-b'},{...env,MARKET_QA_TRIAL_ID:undefined},{...env,MARKET_QA_REAL_ENABLED:'0'},{...env,MARKET_QA_FREE_VERIFIED:'0'},{...env,MARKET_PUBLIC_ENABLED:'1'},{...env,MARKET_QA_CRON_ENABLED:'0'}]){
 const f=fixture('ok',b);check((await f.handler.scheduled(event,b)).invoked===false&&f.calls.length===0,'closed gate no dispatch');check((await f.obj.fetch(req())).status===404,'DO gate independently closed');
}
check((await a.handler.scheduled({...event,scheduledTime:at+60000},env)).invoked===false,'adjacent minute denied');
check(a.calls.length===0,'no provider dispatch before valid trigger');
let good;
try{good=await a.handler.scheduled(event,env)}catch(e){console.log(JSON.stringify({fixtureFailure:a.logs.at(-1),fixtureDispatchCount:a.calls.length,fixtureCachePresent:a.kv.has(KEY),fixtureClaimPresent:a.kv.has(claim)}));throw e}
check(good.pass&&good.realProviderCalls===2&&good.cryptoRequests===1&&good.goldRequests===1&&good.consumerReads===2&&good.concurrentRefreshes===8,'single shared snapshot');
check(good.sourceStages.crypto==='valid'&&good.sourceStages.gold==='valid','both providers individually validated');
check(a.calls.length===2&&new Set(a.calls).size===2,'exactly one request per source');
check(!a.kv.has(KEY)&&a.kv.get(claim)===true,'cache removed and claim retained');
check((await a.handler.scheduled(event,env)).stage==='already-consumed'&&a.calls.length===2,'no replay calls');
const f=fixture('source-failure');
await assert.rejects(f.handler.scheduled(event,env),/Isolated Cron QA failed/);passed++;
check(f.calls.length===2&&f.logs.at(-1).stage==='source-validation'&&!f.kv.has(KEY)&&f.kv.get(claim)===true,'invalid source fails with cleanup, no retry');
check(f.logs.at(-1).sourceStages.crypto==='http-429'&&f.logs.at(-1).sourceStages.gold==='valid','crypto failure and gold success distinguished');
const stale=fixture('gold-stale');
await assert.rejects(stale.handler.scheduled(event,env),/Isolated Cron QA failed/);passed++;
check(stale.logs.at(-1).sourceStages.crypto==='valid'&&stale.logs.at(-1).sourceStages.gold==='timestamp-stale'&&stale.calls.length===2&&!stale.kv.has(KEY),'gold freshness failure distinguished with cleanup');
check((await f.handler.scheduled(event,env)).stage==='already-consumed'&&f.calls.length===2,'failed run cannot replay');
const g=fixture('flush-failure');
await assert.rejects(g.handler.scheduled(event,env),/Isolated Cron QA failed/);passed++;
check(g.calls.length===0,'durability failure prevents upstream dispatch');
check(!JSON.stringify([...a.logs,...f.logs,...g.logs]).includes(token)&&!JSON.stringify([...a.logs,...f.logs,...g.logs]).includes('private-provider-error')&&!JSON.stringify(a.logs).includes('12345')&&!JSON.stringify(a.logs).includes('23456'),'no raw prices, credentials or upstream error text in logs');
check(network===0,'no unrecognized transport');
const fixed=Date.UTC(2026,11,6,2,3),gold={symbol:'XAU',price:2000,updatedAt:new Date(fixed).toISOString()},coins={updated:fixed,data:COINS.map(symbol=>({symbol,price_usd:10,stablecoin:false,wrapped:false}))};
const json=o=>()=>Response.json(o);
for(const [kind,fetcher,stage] of [
 ['gold',()=>{throw Error('sensitive raw error')},'transport'],
 ['gold',()=>new Response('',{status:403}),'http-4xx'],
 ['gold',()=>new Response('',{status:503}),'http-5xx'],
 ...([301,302,303,307,308].map(status=>['gold',()=>new Response(null,{status,headers:{location:'https://redirect.invalid/private'}}),'redirect-blocked'])),
 ['gold',()=>new Response(null,{status:304}),'http-other'],
 ['gold',()=>new Response('private raw HTML'),'content-type'],
 ['gold',()=>new Response(null,{headers:{'content-type':'application/json'}}),'body-missing'],
 ['gold',()=>new Response('x'.repeat(131073),{headers:{'content-type':'application/json'}}),'body-too-large'],
 ['gold',()=>new Response(new Uint8Array([255]),{headers:{'content-type':'application/json'}}),'utf8'],
 ['gold',()=>new Response('{broken',{headers:{'content-type':'application/json'}}),'json'],
 ['gold',json({...gold,symbol:'wrong'}),'schema'],
 ['gold',json({...gold,price:-1}),'price-invalid'],
 ['gold',json({...gold,updatedAt:'unknown'}),'timestamp-format'],
 ['gold',json({...gold,updatedAt:new Date(fixed+1).toISOString()}),'timestamp-future'],
 ['gold',json({...gold,updatedAt:new Date(fixed-900000).toISOString()}),'timestamp-stale'],
 ['crypto',json({...coins,data:coins.data.slice(1)}),'symbol-count'],
 ['crypto',json({...coins,data:[...coins.data,coins.data[0]]}),'symbol-count'],
 ['crypto',json({...coins,data:coins.data.map((c,i)=>i===0?{...c,wrapped:true}:c)}),'asset-flags'],
 ['crypto',json({...coins,data:coins.data.map((c,i)=>i===0?{...c,price_usd:'10'}:c)}),'price-invalid'],
 ['crypto',json({...coins,updated:fixed/1000}),'timestamp-stale'],
 ['crypto',json(coins),'valid'],
 ['gold',json(gold),'valid']
]){
 let requests=0;
 const result=await diagnoseSource(kind,async(url,options)=>{requests++;assert.equal(options.redirect,'manual');assert.equal(options.cache,'no-store');assert.equal(options.credentials,'omit');return fetcher()},()=>fixed);
 check(result.stage===stage&&requests===1&&(stage==='valid'?!!result.quote:result.quote===null),'source stage '+stage);
 let serviceRequests=0,observed;
 const productionQuote=await loadBoardSource(kind,async(url,options)=>{serviceRequests++;observed={url,...options};return fetcher()},()=>fixed);
 check(serviceRequests===1&&observed.method==='GET'&&observed.redirect==='manual'&&observed.credentials==='omit'&&observed.cache==='no-store'&&observed.headers.accept==='application/json'&&Object.keys(observed.headers).length===1&&observed.signal instanceof AbortSignal&&observed.url===(kind==='gold'?'https://api.gold-api.com/price/XAU':'https://coinxview.com/api/v1/coins?symbols=BTC,ETH,BNB,SOL,XRP,DOGE'),'shared service bounded transport '+stage);
 assert.deepEqual(productionQuote,result.quote);passed++;

}
let forbiddenCalls=0;
await assert.rejects(loadBoardSource('fx',()=>{forbiddenCalls++}),/Source disabled/);check(forbiddenCalls===0,'unapproved FX never dispatched');
check(PERIOD.crypto===300000&&PERIOD.gold===600000,'existing refresh cadence retained');
check(safeSourceStage('private raw error')==='not-attempted','unknown diagnostic not emitted');
console.log(JSON.stringify({passed,remoteCalls:0,activeSchedule:false,scope:'Node real-data trial code with injected fixture transport and mock SQLite'}));

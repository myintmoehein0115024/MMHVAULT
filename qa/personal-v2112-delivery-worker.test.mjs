import assert from 'node:assert/strict';
const bundle=process.env.QA_DELIVERY_BUNDLE==='1';
const {default:worker,PublicMarketSnapshot}=await import(bundle?'./personal-v2112-delivery-worker-bundle.mjs':'./personal-v2112-delivery-worker.mjs');
let passed=0;const check=(x,msg)=>{assert.ok(x,msg);passed++};
const origin='https://mmhvault.com',url='https://fixture.invalid/v1/public-market-board';
const oldFetch=globalThis.fetch,oldNow=Date.now;let now=Date.UTC(2026,11,9,0,0),calls=0,dispatches=0,expireOnFlush=false;
const data=new Map(),names=[];
const storage={kv:{get:k=>structuredClone(data.get(k)),put:(k,v)=>data.set(k,structuredClone(v))},transactionSync(fn){const snapshot=structuredClone(data);try{return fn()}catch(e){data.clear();for(const [k,v] of snapshot)data.set(k,v);throw e}},async sync(){if(expireOnFlush&&[...data.keys()].some(k=>k.endsWith('-budget')))now=Number(env.MARKET_DELIVERY_APPROVED_UNTIL_MS);}};
const env={MARKET_PUBLIC_ENABLED:'0',MARKET_REFRESH_ENABLED:'0',MARKET_CRON_TEST_ENABLED:'0',MARKET_TRIGGER_PROBE_ENABLED:'0',MARKET_DELIVERY_ENABLED:'1',MARKET_DELIVERY_DISTRIBUTION_APPROVED:'1',MARKET_DELIVERY_FREE_VERIFIED:'1',MARKET_DELIVERY_APPROVED_UNTIL_MS:String(now+86400000),MARKET_DELIVERY_READ_LIMIT:'3',MARKET_DELIVERY_CRYPTO_LIMIT:'1',MARKET_DELIVERY_GOLD_LIMIT:'1',MARKET_DELIVERY_CRYPTO_APPROVED:'1',MARKET_DELIVERY_GOLD_APPROVED:'1',MARKET_DELIVERY_REFRESH_ENABLED:'1'};
env.PUBLIC_MARKET={idFromName(name){names.push(name);return name},get(){return {fetch(u,i){dispatches++;return new PublicMarketSnapshot({storage},env).fetch(new Request(u,i))}}}};
const request=(u=url,opts={})=>new Request(u,{...opts,headers:{Origin:origin,...opts.headers}});
const event=()=>({cron:'*/5 * * * *',scheduledTime:now});
try{
 Date.now=()=>now;
 globalThis.fetch=async(u,opts)=>{
  calls++;assert.equal(opts.method,'GET');assert.equal(opts.redirect,'manual');assert.equal(opts.credentials,'omit');
  if(u==='https://coinxview.com/api/v1/coins?symbols=BTC,ETH,BNB,SOL,XRP,DOGE')return Response.json({updated:now,data:['BTC','ETH','BNB','SOL','XRP','DOGE'].map(symbol=>({symbol,price_usd:123,change_24h:null,wrapped:false,stablecoin:false}))});
  if(u==='https://api.gold-api.com/price/XAU')return Response.json({symbol:'XAU',price:2000,updatedAt:new Date(now).toISOString()});
  throw Error('unexpected mock source');
 };
 check((await worker.fetch(request(),{})).status===404,'default closed');
 await worker.scheduled(event(),{});check(dispatches===0&&calls===0,'closed schedule');
 for(const patch of [{MARKET_DELIVERY_DISTRIBUTION_APPROVED:'0'},{MARKET_DELIVERY_FREE_VERIFIED:'0'},{MARKET_DELIVERY_READ_LIMIT:'0'},{MARKET_DELIVERY_READ_LIMIT:'10001'},{MARKET_DELIVERY_APPROVED_UNTIL_MS:String(now)},{MARKET_PUBLIC_ENABLED:'1'},{MARKET_REFRESH_ENABLED:'1'},{MARKET_CRON_TEST_ENABLED:'1'},{MARKET_TRIGGER_PROBE_ENABLED:'1'},{MARKET_QA_REAL_ENABLED:'1'},{MARKET_PUBLIC_ENABLED:undefined}]){
  check((await worker.fetch(request(),{...env,...patch})).status===404,'invalid approval closed');
 }
 for(const req of [request(url,{method:'POST'}),request('https://fixture.invalid/refresh',{method:'POST'}),request(url+'?refresh=1'),request(url,{headers:{Origin:'https://other.invalid'}})]){
  check([403,404].includes((await worker.fetch(req,env)).status),'invalid public request rejected');
 }
 check(dispatches===0&&calls===0&&data.size===0,'no object access while denied');
 const empty=await worker.fetch(request(),env);check(empty.status===200&&(await empty.json()).gold===null&&calls===0,'empty read no refresh');
 await worker.scheduled({...event(),cron:'* * * * *'},env);check(calls===0,'wrong cron closed');
 await Promise.all(Array.from({length:8},()=>worker.scheduled(event(),env)));
 check(calls===2,'one upstream mock per source across competing refreshes');
 const reads=await Promise.all(Array.from({length:8},()=>worker.fetch(request(),env)));
 const good=reads.filter(r=>r.status===200);check(good.length===2&&reads.filter(r=>r.status===503).length===6,'daily read budget across requests');
 const board=await good[0].json();check(board.gold.price===2000&&board.crypto.quotes.BTC.price===123&&board.fx===null,'normalized display snapshot');
 check(good[0].headers.get('access-control-allow-origin')===origin&&good[0].headers.get('cache-control')==='no-store','approved origin CORS');
 now+=600000;await worker.scheduled(event(),env);check(calls===2,'per-source daily limits stop even after cadence');
 check(data.get('delivery-v1-reads').used===3&&data.get('delivery-v1-crypto-budget').used===1&&data.get('delivery-v1-gold-budget').used===1,'separate persisted budgets');
 check(names.every(n=>n==='mmh-personal-v2112-delivery-v1'),'fixed separate object');
 data.clear();now=Date.UTC(2026,11,9,0,0);expireOnFlush=true;await worker.scheduled(event(),env);check(calls===2,'expiry during durable reservation blocks source dispatch');expireOnFlush=false;
 now+=86400000;check((await worker.fetch(request(),env)).status===404,'expired approval closes delivery');await worker.scheduled(event(),env);check(calls===2,'expired approval closes refresh');
}finally{Date.now=oldNow;globalThis.fetch=oldFetch}
console.log(JSON.stringify({deliveryChecks:passed,syntheticProviderCalls:calls,realProviderRequests:0,scope:bundle?'single-file deployment bundle, mocked SQLite and sources':'modular candidate handlers, mocked SQLite and sources'}));

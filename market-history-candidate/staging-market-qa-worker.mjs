// MOCK-ONLY staging diagnostic. No real SetLive transport or API key binding.
import {refreshLatestAggregate,readLatestAggregate} from './latest-aggregate-service.mjs';
const URL_INTERNAL='https://internal.invalid/personal-market-staging-qa';
const INSTANCE='personal-market-staging-qa-v2104';
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
function windowOpen(env,now=Date.now()){
 const at=Number(env?.QA_AT_MS);return env?.QA_ENABLED==='true'&&Number.isSafeInteger(at)&&at%60000===0&&now>=at&&now<at+300000;
}
function match(event,env,now=Date.now()){const at=Number(env.QA_AT_MS),t=event?.scheduledTime;return windowOpen(env,now)&&event?.cron===env.QA_CRON&&Number.isSafeInteger(t)&&t>=at&&t<at+60000&&t<=now}
export class MarketSnapshot{
 constructor(ctx,env){this.ctx=ctx;this.env=env}
 async fetch(req){
  const env=this.env,now=Date.now();
  if(req.url!==URL_INTERNAL||req.method!=='POST'||!windowOpen(env,now))return reply(404,{status:'closed'});
  const storage=this.ctx.storage;
  let claimed;try{claimed=await storage.transaction(async tx=>{if(await tx.get('staging-qa-once'))return false;await tx.put('staging-qa-once',true);return true});await storage.sync()}catch{return reply(200,{status:'claim-failed'})}
  if(!claimed)return reply(200,{status:'already-attempted'});
  try{
   const endpoint=env.QA_STAGING_URL;
   if(!/^https:\/\/[a-z0-9-]+\.supabase\.co\/functions\/v1\/mmh-personal-market-qa-v2104$/.test(endpoint)||!env.QA_STAGING_ANON||!env.QA_CAPABILITY||env.MARKET_CURRENCY_API_KEY)return reply(200,{status:'config-denied'});
   const call=async(audience,cap,authenticated=true)=>{
    if(!windowOpen(env))throw Error('expired');
    const headers={'X-Market-QA-Fixture':audience,'X-Market-QA-Capability':cap};
    if(authenticated){headers.Authorization='Bearer '+env.QA_STAGING_ANON;headers.apikey=env.QA_STAGING_ANON}
    return fetch(endpoint,{method:'POST',headers,redirect:'manual',signal:AbortSignal.timeout(10000)});
   };
   const missing=await call('personal',env.QA_CAPABILITY,false);
   if(missing.status!==401&&missing.status!==403)return reply(200,{status:'gateway-denial-failed'});
   const wrong=await call('business',env.QA_CAPABILITY);
   if(wrong.status!==403)return reply(200,{status:'audience-denial-failed'});
   const perms={latest:true,cache:true,quota:true,publication:true};
   const store={async transaction(fn){const result=await storage.transaction(fn);await storage.sync();return result}};
   const result=await refreshLatestAggregate({store,permissions:perms,budget:{id:'staging-mock',from:now,until:Number(env.QA_AT_MS)+300000,maxAttempts:1},now:Date.now(),fetchMarket:async()=>{
    const response=await call('personal',env.QA_CAPABILITY);
    if(response.status!==200)throw Error('fixture');
    const body=await response.json();if(body.fixture!==true||body.audience!=='personal')throw Error('fixture');
    return body.payload;
   }});
   if(result.status!=='updated')return reply(200,{status:'fixture-cache-failed'});
   const one=await readLatestAggregate({store,permissions:perms}),two=await readLatestAggregate({store,permissions:perms}),denied=await readLatestAggregate({store,permissions:{...perms,publication:false}});
   if(!one||JSON.stringify(one)!==JSON.stringify(two)||denied!==null||one.currencies.usd?.buy!==100||one.gold['16peye']?.sell!==110||one.worldGold?.rate!==100||one.fuel.quotes.ron92?.rate!==100||one.edibleOil!==null)return reply(200,{status:'cache-read-failed'});
   return reply(200,{status:'validated-mock',gatewayDenied:true,businessFixtureDenied:true,cacheReads:2,providerRequests:0});
  }catch{return reply(200,{status:'transport-failed'})}
 }
}
export default {async fetch(){return reply(404,{status:'closed'})},async scheduled(event,env,ctx){
 if(!match(event,env))return;
 ctx.waitUntil((async()=>{try{const ns=env.MARKET_SNAPSHOT;const r=await ns.get(ns.idFromName(INSTANCE)).fetch(URL_INTERNAL,{method:'POST'});const v=await r.json();const allow=['validated-mock','claim-failed','already-attempted','config-denied','gateway-denial-failed','audience-denial-failed','fixture-cache-failed','cache-read-failed','transport-failed'];console.log('personal-market-staging-qa-v2104',allow.includes(v.status)?v.status:'unavailable')}catch{console.log('personal-market-staging-qa-v2104','unavailable')}})());
}};

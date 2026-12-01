// Candidate entrypoint for the existing isolated market-only Worker. NOT DEPLOYED.
// No public read route, archives, scheduled publication, or account/ledger access.
import {probeLatestReferenceOnce} from './latest-market-probe.mjs';
const INTERNAL='https://internal.invalid/internal/aggregate-probe-v2104';
const INSTANCE='personal-aggregate-probe-v2104';
const CRON='* * * * *';
export function aggregateProbeEnabled(env){
 return env?.MARKET_AGGREGATE_PROBE_ONCE==='true'&&env.MARKET_QUOTA_VERIFIED==='true'&&
 ['MARKET_PUBLICATION_ALLOWED','MARKET_SCHEDULE_ENABLED','MARKET_PROBE_ONCE','MARKET_PROBE_DIAGNOSTIC_ONCE','MARKET_PROBE_REPAIR_ONCE'].every(k=>env[k]==='false');
}
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export class MarketSnapshot{
 constructor(ctx,env){this.ctx=ctx;this.env=env}
 async fetch(request){
  if(request.method!=='POST'||request.url!==INTERNAL||!aggregateProbeEnabled(this.env))return reply(404,{status:'not-found'});
  const result=await probeLatestReferenceOnce({store:this.ctx.storage,request:fetch,apiKey:this.env.MARKET_CURRENCY_API_KEY,authorized:true,makeSignal:ms=>AbortSignal.timeout(ms)});
  return reply(200,result);
 }
}
export default {
 async fetch(){return reply(404,{status:'not-found'})},
 async scheduled(event,env,ctx){
  if(event.cron!==CRON||!aggregateProbeEnabled(env)||!env.MARKET_SNAPSHOT)return;
  ctx.waitUntil((async()=>{
   try{
    const ns=env.MARKET_SNAPSHOT;
    const response=await ns.get(ns.idFromName(INSTANCE)).fetch(INTERNAL,{method:'POST'});
    const result=await response.json();
    const allowed=['validated','invalid','invalid-response','already-attempted','disabled','rate-limited','permission-denied','upstream-unavailable','unavailable'];
    const status=response.ok&&allowed.includes(result?.status)?result.status:'unavailable';
    const count=v=>Number.isSafeInteger(v)&&v>=0&&v<=300?v:0;
    // Only allowlisted outcome and counts; no raw price, headers, key, or error body.
    console.log('market-aggregate-probe-v2104',status,count(result?.currencyCount),count(result?.goldCount),count(result?.fuelCount),result?.worldGoldAvailable===true);
   }catch{console.log('market-aggregate-probe-v2104','unavailable')}
  })());
 }
};

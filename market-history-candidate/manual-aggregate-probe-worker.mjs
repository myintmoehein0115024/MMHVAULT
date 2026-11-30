// Alternative one-shot operator diagnostic, NOT deployed. No cron, public price feed or archive.
import {probeLatestReferenceOnce} from './latest-market-probe.mjs';
const INTERNAL='https://internal.invalid/internal/aggregate-probe-v2104';
const INSTANCE='personal-aggregate-probe-v2104'; // same persistent one-attempt claim as prior candidate
const PATH='/internal/market-diagnostic-v2104';
const TOKEN=/^[a-f0-9]{64}$/;
const FLAGS=['MARKET_AGGREGATE_PROBE_ONCE','MARKET_PUBLICATION_ALLOWED','MARKET_SCHEDULE_ENABLED','MARKET_PROBE_ONCE','MARKET_PROBE_DIAGNOSTIC_ONCE','MARKET_PROBE_REPAIR_ONCE'];
export function manualEnabled(env,now=Date.now()){
 if(env?.MARKET_MANUAL_PROBE_ONCE!=='true'||env.MARKET_QUOTA_VERIFIED!=='true'||!FLAGS.every(k=>env[k]==='false'))return false;
 if(!/^\d{13}$/.test(env.MARKET_MANUAL_START_MS||'')||!/^\d{13}$/.test(env.MARKET_MANUAL_END_MS||''))return false;
 const start=Number(env.MARKET_MANUAL_START_MS),end=Number(env.MARKET_MANUAL_END_MS);
 return Number.isSafeInteger(now)&&end>start&&end-start<=300000&&now>=start&&now<end&&
  typeof env.MARKET_MANUAL_TOKEN==='string'&&TOKEN.test(env.MARKET_MANUAL_TOKEN)&&
  typeof env.MARKET_MANUAL_ORIGIN==='string'&&/^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+\.workers\.dev$/.test(env.MARKET_MANUAL_ORIGIN);
}
const safeEqual=(a,b)=>crypto.subtle.timingSafeEqual(new TextEncoder().encode(a),new TextEncoder().encode(b));
export function authorizedManual(request,env,now=Date.now(),equal=safeEqual){
 if(!manualEnabled(env,now)||request?.method!=='POST'||request.url!==env.MARKET_MANUAL_ORIGIN+PATH)return false;
 const h=request.headers?.get('Authorization');
 if(typeof h!=='string'||!h.startsWith('Bearer ')||!TOKEN.test(h.slice(7)))return false;
 try{return equal(h.slice(7),env.MARKET_MANUAL_TOKEN)===true}catch{return false}
}
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const allowed=new Set(['validated','invalid','invalid-response','already-attempted','disabled','rate-limited','permission-denied','upstream-unavailable','unavailable']);
export function metadataOnly(raw){
 if(!allowed.has(raw?.status))return {status:'unavailable'};
 if(raw.status!=='validated')return {status:raw.status};
 const count=v=>Number.isSafeInteger(v)&&v>=0&&v<=300?v:0;
 return {status:'validated',currencyCount:count(raw.currencyCount),goldCount:count(raw.goldCount),fuelCount:count(raw.fuelCount),worldGoldAvailable:raw.worldGoldAvailable===true};
}
export function createManualHandler({clock=Date.now,equal=safeEqual}={}){
 return async function(request,env){
  if(!authorizedManual(request,env,clock(),equal)||!env.MARKET_SNAPSHOT)return reply(404,{status:'not-found'});
  try{
   const ns=env.MARKET_SNAPSHOT;
   const response=await ns.get(ns.idFromName(INSTANCE)).fetch(INTERNAL,{method:'POST'});
   return reply(response.ok?200:503,metadataOnly(await response.json()));
  }catch{return reply(503,{status:'unavailable'})}
 };
}
export class MarketSnapshot{
 constructor(ctx,env){this.ctx=ctx;this.env=env}
 async fetch(request){
  if(request.method!=='POST'||request.url!==INTERNAL||!manualEnabled(this.env))return reply(404,{status:'not-found'});
  const result=await probeLatestReferenceOnce({store:this.ctx.storage,request:fetch,apiKey:this.env.MARKET_CURRENCY_API_KEY,authorized:true,makeSignal:ms=>AbortSignal.timeout(ms)});
  return reply(200,metadataOnly(result));
 }
}
// No scheduled handler. No automatic execution. Only short-lived authenticated POST can dispatch.
export default {fetch:createManualHandler()};

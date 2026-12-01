// Bounded one-shot server-side diagnostic. Candidate only; not deployed.
// An exact UTC calendar minute is authorized; no repeating upstream requests or public route.
import {probeLatestReferenceOnce,inspectReferenceClaim} from './latest-market-probe.mjs';
const INTERNAL='https://internal.invalid/internal/aggregate-probe-v2104';
const CHECK='https://internal.invalid/internal/aggregate-storage-check-v2104';
const INSTANCE='personal-aggregate-probe-v2104';
const FLAGS=['MARKET_AGGREGATE_PROBE_ONCE','MARKET_MANUAL_PROBE_ONCE','MARKET_PUBLICATION_ALLOWED','MARKET_SCHEDULE_ENABLED','MARKET_PROBE_ONCE','MARKET_PROBE_DIAGNOSTIC_ONCE','MARKET_PROBE_REPAIR_ONCE'];
export function scheduledProbeWindow(env,now=Date.now()){
 if(env?.MARKET_BOUNDED_PROBE_ONCE!=='true'||env.MARKET_QUOTA_VERIFIED!=='true'||!FLAGS.every(k=>env[k]==='false'))return null;
 if(!/^\d{13}$/.test(env.MARKET_BOUNDED_AT_MS||''))return null;
 const at=Number(env.MARKET_BOUNDED_AT_MS);
 if(!Number.isSafeInteger(now)||!Number.isSafeInteger(at)||at%60000!==0||now<at||now>=at+300000)return null;
 const d=new Date(at);
 const cron=[d.getUTCMinutes(),d.getUTCHours(),d.getUTCDate(),d.getUTCMonth()+1,'*'].join(' ');
 if(env.MARKET_BOUNDED_CRON!==cron)return null;
 return {at,cron};
}
// Accept a millisecond timestamp in the authorized UTC calendar minute only.
// The handler must still run within the original five-minute admission window.
export function matchesScheduledMinute(event,window,now){
 const t=event?.scheduledTime;
 return !!window&&event?.cron===window.cron&&Number.isSafeInteger(t)&&t>=window.at&&t<window.at+60000&&t<=now;
}
export function shouldDispatch(event,env,now=Date.now()){
 const w=scheduledProbeWindow(env,now);
 return matchesScheduledMinute(event,w,now);
}
export function diagnoseScheduledEvent(event,env,now=Date.now()){
 if(!env||env.MARKET_QUOTA_VERIFIED!=='true')return 'quota-gate';
 if(!FLAGS.every(k=>env[k]==='false'))return 'conflicting-mode';
 if(env.MARKET_BOUNDED_PROBE_ONCE!=='true')return 'disabled';
 if(!/^\d{13}$/.test(env.MARKET_BOUNDED_AT_MS||''))return 'invalid-config';
 const at=Number(env.MARKET_BOUNDED_AT_MS);
 if(!Number.isSafeInteger(at)||at%60000!==0||!Number.isSafeInteger(now))return 'invalid-clock';
 if(now<at)return 'early';
 if(now>=at+300000)return 'expired';
 const w=scheduledProbeWindow(env,now);
 if(!w)return 'cron-config-mismatch';
 if(event?.cron!==w.cron)return 'event-cron-mismatch';
 if(!matchesScheduledMinute(event,w,now))return 'event-time-mismatch';
 if(!env.MARKET_SNAPSHOT)return 'storage-binding-missing';
 if(env.MARKET_BOUNDED_REDIRECT_REPAIR_ONCE!==undefined&&!['true','false'].includes(env.MARKET_BOUNDED_REDIRECT_REPAIR_ONCE))return 'conflicting-mode';
 if(env.MARKET_BOUNDED_REDIRECT_REPAIR_ONCE==='true'&&(env.MARKET_BOUNDED_DRY_RUN!=='false'||env.MARKET_BOUNDED_STORAGE_CHECK==='true'))return 'conflicting-mode';
 if(env.MARKET_BOUNDED_DRY_RUN==='true')return 'dry-run-ready';
 if(env.MARKET_BOUNDED_DRY_RUN!=='false')return 'dry-run-mode-required';
 return 'ready';
}
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const allowed=new Set(['validated','invalid','invalid-response','already-attempted','disabled','rate-limited','permission-denied','upstream-unavailable','unavailable','claim-storage-failed','result-storage-failed','request-setup-failed','network-failed','redirect-blocked','invalid-json','normalization-failed','response-read-failed','storage-check-clear','storage-check-claimed','storage-check-failed','internal-rejected','internal-call-failed','internal-response-failed']);
export function diagnosticMetadata(raw){
 if(!allowed.has(raw?.status))return {status:'unavailable'};
 if(raw.status!=='validated')return {status:raw.status};
 const count=v=>Number.isSafeInteger(v)&&v>=0&&v<=300?v:0;
 return {status:'validated',currencyCount:count(raw.currencyCount),goldCount:count(raw.goldCount),fuelCount:count(raw.fuelCount),worldGoldAvailable:raw.worldGoldAvailable===true};
}
export class MarketSnapshot{
 constructor(ctx,env){this.ctx=ctx;this.env=env}
 async fetch(request){
  if(request.method==='POST'&&request.url===CHECK&&this.env.MARKET_BOUNDED_DRY_RUN==='true'&&this.env.MARKET_BOUNDED_STORAGE_CHECK==='true'&&scheduledProbeWindow(this.env))return reply(200,await inspectReferenceClaim(this.ctx.storage));
  if(request.method!=='POST'||request.url!==INTERNAL||this.env.MARKET_BOUNDED_DRY_RUN!=='false'||!scheduledProbeWindow(this.env)||this.env.MARKET_BOUNDED_STORAGE_CHECK==='true'||(this.env.MARKET_BOUNDED_REDIRECT_REPAIR_ONCE!==undefined&&!['true','false'].includes(this.env.MARKET_BOUNDED_REDIRECT_REPAIR_ONCE)))return reply(404,{status:'not-found'});
  const result=await probeLatestReferenceOnce({store:this.ctx.storage,request:fetch,apiKey:this.env.MARKET_CURRENCY_API_KEY,authorized:true,repair:this.env.MARKET_BOUNDED_REDIRECT_REPAIR_ONCE==='true',makeSignal:ms=>AbortSignal.timeout(ms)});
  return reply(200,diagnosticMetadata(result));
 }
}
export function createScheduledHandler({clock=Date.now,log=console.log}={}){
 return async function(event,env,ctx){
  const reason=diagnoseScheduledEvent(event,env,clock());
  // Log only a fixed status, never raw event, environment, secrets, prices or errors.
  log('market-bounded-trigger-v2104',reason);
  const checkOnly=reason==='dry-run-ready'&&env.MARKET_BOUNDED_STORAGE_CHECK==='true';
  if(reason!=='ready'&&!checkOnly)return;
  ctx.waitUntil((async()=>{
   try{
    const ns=env.MARKET_SNAPSHOT;
    const response=await ns.get(ns.idFromName(INSTANCE)).fetch(checkOnly?CHECK:INTERNAL,{method:'POST'});
    let result={status:'internal-rejected'};
    if(response.ok){try{result=diagnosticMetadata(await response.json())}catch{result={status:'internal-response-failed'}}}
    log('market-bounded-probe-v2104',JSON.stringify(result));
   }catch{log('market-bounded-probe-v2104','internal-call-failed')}
  })());
 };
}
export default {async fetch(){return reply(404,{status:'not-found'})},scheduled:createScheduledHandler()};

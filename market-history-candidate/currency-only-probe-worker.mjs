// Currency-only one-shot diagnostic; no public endpoint, scheduled production refresh or history.
// Reuse the existing private DO namespace with a separate fixed instance; never clear prior probes.
import {createCurrencyTransport,classifyCurrencyFailure} from './currency-latest-transport.mjs';
import {normalizeCurrencySnapshot} from './currency-snapshot.mjs';
const INSTANCE='personal-currency-only-probe-v2104', CLAIM='currency-only-probe-v2104-once';
const INTERNAL='https://internal.invalid/internal/currency-only-probe-v2104';
const OFF=['MARKET_PROBE_ONCE','MARKET_PROBE_DIAGNOSTIC_ONCE','MARKET_PROBE_REPAIR_ONCE','MARKET_AGGREGATE_PROBE_ONCE','MARKET_MANUAL_PROBE_ONCE','MARKET_BOUNDED_PROBE_ONCE','MARKET_BOUNDED_REDIRECT_REPAIR_ONCE','MARKET_PUBLICATION_ALLOWED','MARKET_SCHEDULE_ENABLED'];
export function currencyProbeWindow(env,now){
 if(env?.MARKET_CURRENCY_ONLY_PROBE!=='true'||env.MARKET_QUOTA_VERIFIED!=='true'||!OFF.every(k=>env[k]==='false'))return null;
 if(!/^\d{13}$/.test(env.MARKET_CURRENCY_ONLY_AT_MS||''))return null;
 const at=Number(env.MARKET_CURRENCY_ONLY_AT_MS);
 if(!Number.isSafeInteger(now)||at%60000!==0||now<at||now>=at+300000)return null;
 const d=new Date(at),cron=[d.getUTCMinutes(),d.getUTCHours(),d.getUTCDate(),d.getUTCMonth()+1,'*'].join(' ');
 return env.MARKET_CURRENCY_ONLY_CRON===cron?{at,cron}:null;
}
export function currencyProbeAdmission(event,env,now){
 const w=currencyProbeWindow(env,now),t=event?.scheduledTime;
 return !!w&&event?.cron===w.cron&&Number.isSafeInteger(t)&&t>=w.at&&t<w.at+60000&&t<=now;
}
// Read-only preflight: fixed timing and status labels, never secrets, payloads or reset.
export function currencyProbePlan(configuredAt,scheduledAt){
 if(!Number.isSafeInteger(configuredAt)||!Number.isSafeInteger(scheduledAt)||scheduledAt%60000!==0)return false;
 return scheduledAt-configuredAt>=20*60000&&scheduledAt-configuredAt<=60*60000;
}
export function diagnoseCurrencyProbe(event,env,now){
 if(env?.MARKET_CURRENCY_ONLY_PROBE!=='true')return 'disabled';
 if(env.MARKET_QUOTA_VERIFIED!=='true')return 'quota-gate';
 if(!OFF.every(k=>env[k]==='false'))return 'conflicting-mode';
 if(!/^\d{13}$/.test(env.MARKET_CURRENCY_ONLY_AT_MS||'')||!/^\d{13}$/.test(env.MARKET_CURRENCY_ONLY_CONFIGURED_AT_MS||''))return 'invalid-config';
 const at=Number(env.MARKET_CURRENCY_ONLY_AT_MS);
 if(!currencyProbePlan(Number(env.MARKET_CURRENCY_ONLY_CONFIGURED_AT_MS),at))return 'insufficient-lead';
 if(now<at)return 'early';
 if(now>=at+300000)return 'expired';
 if(!currencyProbeWindow(env,now))return 'cron-config-mismatch';
 if(!currencyProbeAdmission(event,env,now))return 'event-mismatch';
 if(!env.MARKET_SNAPSHOT)return 'storage-binding-missing';
 return 'ready';
}
export async function probeCurrencyOnly({store,request,apiKey,makeSignal,authorized=false,now=Date.now()}={}){
 if(authorized!==true||!Number.isSafeInteger(now)||now<=0||typeof store?.sync!=='function'||typeof store?.transaction!=='function')return {status:'disabled'};
 const fetchCurrency=createCurrencyTransport({request,apiKey,makeSignal});
 if(!fetchCurrency)return {status:'disabled'};
 let claimed;
 try{
  if(typeof store.transactionSync==='function'&&typeof store.kv?.get==='function'&&typeof store.kv?.put==='function'){
   claimed=store.transactionSync(()=>{if(store.kv.get(CLAIM)!==undefined)return false;store.kv.put(CLAIM,{status:'attempted',at:now});return true});
  }else claimed=await store.transaction(async tx=>{if(await tx.get(CLAIM)!==undefined)return false;await tx.put(CLAIM,{status:'attempted',at:now});return true});
  if(claimed)await store.sync();
 }catch{return {status:'claim-storage-failed'}}
 if(!claimed)return {status:'already-attempted'};
 let result;
 try{
  const raw=await fetchCurrency();
  const s=Array.isArray(raw?.data)?normalizeCurrencySnapshot(raw,now):null;
  const codes=s?Object.keys(s.quotes):[];
  result=codes.length?{status:'validated',currencyCount:codes.length}:{status:'invalid-snapshot'};
 }catch(e){result={status:classifyCurrencyFailure(e)||'upstream-unavailable'}}
 try{await store.transaction(tx=>tx.put(CLAIM,{...result,at:now}));await store.sync()}catch{return {status:'result-storage-failed'}}
 return result;
}
const STATUS=new Set(['validated','invalid-snapshot','disabled','already-attempted','claim-storage-failed','result-storage-failed','request-init','timeout','transport','invalid-response','redirect','rate-limit','permission','upstream-unavailable','body','body-limit','json']);
const safe=x=>STATUS.has(x?.status)?x.status==='validated'?{status:x.status,currencyCount:Number.isSafeInteger(x.currencyCount)&&x.currencyCount>=0&&x.currencyCount<=300?x.currencyCount:0}:{status:x.status}:{status:'unavailable'};
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export class MarketSnapshot{
 constructor(ctx,env){this.ctx=ctx;this.env=env}
 async fetch(req){
  if(req.method!=='POST'||req.url!==INTERNAL||!currencyProbeWindow(this.env,Date.now())||!currencyProbePlan(Number(this.env.MARKET_CURRENCY_ONLY_CONFIGURED_AT_MS),Number(this.env.MARKET_CURRENCY_ONLY_AT_MS)))return reply(404,{status:'not-found'});
  return reply(200,safe(await probeCurrencyOnly({store:this.ctx.storage,request:fetch,apiKey:this.env.MARKET_CURRENCY_API_KEY,makeSignal:ms=>AbortSignal.timeout(ms),authorized:true})));
 }
}
export function createCurrencyProbeHandler({clock=Date.now,log=console.log}={}){
 return async(event,env,ctx)=>{
  const reason=diagnoseCurrencyProbe(event,env,clock());
  log('currency-only-admission-v2104',reason);
  if(reason!=='ready')return;
  ctx.waitUntil((async()=>{try{const ns=env.MARKET_SNAPSHOT,r=await ns.get(ns.idFromName(INSTANCE)).fetch(INTERNAL,{method:'POST'});log('currency-only-probe-v2104',JSON.stringify(r.ok?safe(await r.json()):{status:'internal-rejected'}))}catch{log('currency-only-probe-v2104','unavailable')}})());
 }
}
export default {async fetch(){return reply(404,{status:'not-found'})},scheduled:createCurrencyProbeHandler()};

// Candidate only: fixed currency-only runtime, existing private DO namespace, no deployment config.
// Separate instance from one-shot diagnostics. No public feed, raw archive or account data.
import {createCurrencyLatestOnly} from './currency-latest-only.mjs';
import {createCurrencyTransport} from './currency-latest-transport.mjs';
const INSTANCE='personal-currency-latest-v2104';
const READ='https://mmhvault.com/v1/currencies';
const INTERNAL='https://internal.invalid/internal/currency-latest-scheduled';
const INTERNAL_READ='https://internal.invalid/internal/currency-latest-read';
const OFF=['MARKET_PROBE_ONCE','MARKET_PROBE_DIAGNOSTIC_ONCE','MARKET_PROBE_REPAIR_ONCE','MARKET_AGGREGATE_PROBE_ONCE','MARKET_MANUAL_PROBE_ONCE','MARKET_BOUNDED_PROBE_ONCE','MARKET_BOUNDED_REDIRECT_REPAIR_ONCE','MARKET_CURRENCY_ONLY_PROBE'];
export function currencyWorkerPermissions(env){
 const safe=env?.MARKET_CURRENCY_LATEST_ONLY==='true'&&OFF.every(k=>env[k]==='false');
 return {latest:safe&&env.MARKET_LATEST_ALLOWED==='true',cache:safe&&env.MARKET_CACHE_ALLOWED==='true',quota:safe&&env.MARKET_QUOTA_VERIFIED==='true',publication:safe&&env.MARKET_PUBLICATION_ALLOWED==='true',schedule:safe&&env.MARKET_SCHEDULE_ENABLED==='true'};
}
function budget(env){try{return JSON.parse(env.MARKET_LATEST_BUDGET||'null')}catch{return null}}
function storageAdapter(storage){
 if(typeof storage?.transaction!=='function'||typeof storage.sync!=='function')return null;
 return {transaction:fn=>storage.transaction(fn),sync:()=>storage.sync()};
}
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Vary':'Authorization'}});
const bearer=req=>{const t=req?.headers?.get('Authorization');return typeof t==='string'&&t.length<=8192&&/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(t)?t:null};
export async function authorizeCurrencyRead(req,env){
 const t=bearer(req);if(!t||typeof env?.PERSONAL_MARKET_AUTH?.fetch!=='function')return {authorized:false};
 try{const r=await env.PERSONAL_MARKET_AUTH.fetch('https://internal.invalid/verify-personal-market',{method:'POST',headers:{Authorization:t,Accept:'application/json'}});
 if(!r.ok||!/^application\/json\b/i.test(r.headers?.get('content-type')||''))return {authorized:false};
 const v=await r.json();return v?.authorized===true&&v.audience==='personal'?{authorized:true,audience:'personal'}:{authorized:false};
 }catch{return {authorized:false}}
}
export function currencyService({store,env,request,makeSignal,authorizeRead,clock=Date.now}){
 return createCurrencyLatestOnly({store,permissions:currencyWorkerPermissions(env),budget:budget(env),fetchCurrency:createCurrencyTransport({request,apiKey:env.MARKET_CURRENCY_API_KEY,makeSignal}),authorizeRead,clock});
}
export class MarketSnapshot{
 constructor(ctx,env){this.ctx=ctx;this.env=env}
 async fetch(req){
  const env=this.env,store=storageAdapter(this.ctx.storage),p=currencyWorkerPermissions(env);
  if(req.method==='POST'&&req.url===INTERNAL){
   if(!p.latest||!p.cache||!p.quota||!p.schedule)return reply(503,{status:'disabled'});
   let e;try{e=await req.json()}catch{return reply(400,{status:'invalid'})}
   const service=currencyService({store,env,request:fetch,makeSignal:ms=>AbortSignal.timeout(ms)});
   return reply(200,{status:await service.scheduled(e)});
  }
  if(req.method==='GET'&&req.url===INTERNAL_READ){
   if(!p.latest||!p.cache||!p.publication)return reply(503,{status:'unavailable'});
   const auth=await authorizeCurrencyRead(req,env);if(!auth.authorized)return reply(403,{status:'forbidden'});
   const service=currencyService({store,env,authorizeRead:async()=>auth});
   const v=await service.read({method:'GET',path:'/v1/currencies',search:''});return v?reply(200,v):reply(503,{status:'unavailable'});
  }
  return reply(404,{status:'not-found'});
 }
}
export function createCurrencyWorker({clock=Date.now,log=console.log}={}){
 return {
 async fetch(req,env){
  if(req.method!=='GET'||req.url!==READ)return reply(404,{status:'not-found'});
  const p=currencyWorkerPermissions(env);if(!p.latest||!p.cache||!p.publication||!env.MARKET_SNAPSHOT||!env.PERSONAL_MARKET_AUTH)return reply(503,{status:'unavailable'});
  const t=bearer(req);if(!t)return reply(403,{status:'forbidden'});
  try{const ns=env.MARKET_SNAPSHOT;return await ns.get(ns.idFromName(INSTANCE)).fetch(INTERNAL_READ,{method:'GET',headers:{Authorization:t}})}catch{return reply(503,{status:'unavailable'})}
 },
 async scheduled(e,env,ctx){
  const p=currencyWorkerPermissions(env),now=clock(),t=e?.scheduledTime;
  if(!p.latest||!p.cache||!p.quota||!p.schedule||!env.MARKET_SNAPSHOT||e?.cron!=='0 */2 * * *'||!Number.isSafeInteger(t)||t>now||now-t>=300000||t%7200000>=60000)return;
  ctx.waitUntil((async()=>{try{const ns=env.MARKET_SNAPSHOT,r=await ns.get(ns.idFromName(INSTANCE)).fetch(INTERNAL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({cron:e.cron,scheduledTime:t})});const v=await r.json();const allowed=['updated','already-attempted','paused','invalid-ledger','budget-exhausted','outside-budget-slot','disabled','ignored','invalid-snapshot','upstream-unavailable','superseded','older-snapshot','storage-unavailable'];log('currency-latest-v2104',allowed.includes(v?.status)?v.status:'unavailable')}catch{log('currency-latest-v2104','unavailable')}})());
 }
 };
}
export default createCurrencyWorker();

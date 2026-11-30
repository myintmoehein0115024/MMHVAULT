// Candidate Worker entrypoint; deliberately no deployment configuration or public auth binding.
// Existing isolated MARKET_SNAPSHOT namespace; new fixed object name does not touch probe claims.
import {createPersonalLatestRuntime,createAggregateStorageAdapter,validAggregateSchedule} from './personal-latest-runtime.mjs';
const INSTANCE='personal-market-latest-v2104';
const READ='https://mmhvault.com/v1/market-reference';
const INTERNAL='https://internal.invalid/internal/personal-latest-scheduled';
const INTERNAL_READ='https://internal.invalid/internal/personal-latest-read';
const OFF=['MARKET_PROBE_ONCE','MARKET_PROBE_DIAGNOSTIC_ONCE','MARKET_PROBE_REPAIR_ONCE','MARKET_AGGREGATE_PROBE_ONCE','MARKET_MANUAL_PROBE_ONCE','MARKET_BOUNDED_PROBE_ONCE','MARKET_BOUNDED_REDIRECT_REPAIR_ONCE'];
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Vary':'Authorization, Cookie'}});
function gates(env){const safe=OFF.every(k=>env?.[k]==='false');return {latest:safe&&env.MARKET_LATEST_ALLOWED==='true',cache:safe&&env.MARKET_CACHE_ALLOWED==='true',quota:safe&&env.MARKET_QUOTA_VERIFIED==='true',publication:safe&&env.MARKET_PUBLICATION_ALLOWED==='true',schedule:safe&&env.MARKET_SCHEDULE_ENABLED==='true'}}
function allocation(env){try{const b=JSON.parse(env.MARKET_LATEST_BUDGET||'null');return b&&typeof b==='object'&&!Array.isArray(b)?b:null}catch{return null}}
// Trusted verifier must be provisioned separately; no audience assertion from browser headers.
// No provider credentials sent to verifier. Never log bearer or user identity.
export async function verifyPersonalRead(req,env){
 const token=req?.headers?.get('Authorization');
 if(typeof token!=='string'||!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)||token.length>8192||typeof env?.PERSONAL_MARKET_AUTH?.fetch!=='function')return false;
 try{const r=await env.PERSONAL_MARKET_AUTH.fetch('https://internal.invalid/verify-personal-market',{method:'POST',headers:{Authorization:token,Accept:'application/json'}});
 if(!r.ok||!/^application\/json\b/i.test(r.headers?.get('content-type')||''))return false;
 const value=await r.json();return value?.authorized===true&&value.audience==='personal';
 }catch{return false}
}
export class MarketSnapshot{
 constructor(ctx,env){this.ctx=ctx;this.env=env}
 async fetch(req){
  const env=this.env,permissions=gates(env),store=createAggregateStorageAdapter(this.ctx.storage);
  if(req.method==='POST'&&req.url===INTERNAL){
   if(!permissions.latest||!permissions.cache||!permissions.quota||!permissions.schedule)return reply(503,{status:'disabled'});
   let event;try{event=await req.json()}catch{return reply(400,{status:'invalid'})}
   const runtime=createPersonalLatestRuntime({store,permissions,budget:allocation(env),request:fetch,apiKey:env.MARKET_CURRENCY_API_KEY,makeSignal:ms=>AbortSignal.timeout(ms)});
   const result=await runtime.scheduled(event);return reply(200,{status:result.status});
  }
  if(req.method==='GET'&&req.url===INTERNAL_READ){
   if(!permissions.latest||!permissions.cache||!permissions.publication)return reply(503,{status:'unavailable'});
   const runtime=createPersonalLatestRuntime({store,permissions,authorizeRead:async()=>({authorized:await verifyPersonalRead(req,env),audience:'personal'})});
   const result=await runtime.read({method:'GET',url:READ});return reply(result.status,result.body);
  }
  return reply(404,{status:'not-found'});
 }
}
export function createPersonalLatestWorker({clock=Date.now,log=console.log}={}){
 return Object.freeze({
  async fetch(req,env){
   if(req?.method!=='GET'||req.url!==READ)return reply(404,{status:'not-found'});
   const p=gates(env);if(!p.latest||!p.cache||!p.publication||!env?.MARKET_SNAPSHOT||!env?.PERSONAL_MARKET_AUTH)return reply(503,{status:'unavailable'});
   const token=req.headers?.get('Authorization');if(typeof token!=='string'||!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)||token.length>8192)return reply(403,{status:'forbidden'});
   try{const ns=env.MARKET_SNAPSHOT;return await ns.get(ns.idFromName(INSTANCE)).fetch(INTERNAL_READ,{method:'GET',headers:{Authorization:token}})}catch{return reply(503,{status:'unavailable'})}
  },
  async scheduled(event,env,ctx){
   const p=gates(env);if(!p.latest||!p.cache||!p.quota||!p.schedule||!env?.MARKET_SNAPSHOT||!validAggregateSchedule(event,clock()))return;
   ctx.waitUntil((async()=>{try{const ns=env.MARKET_SNAPSHOT;const r=await ns.get(ns.idFromName(INSTANCE)).fetch(INTERNAL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({cron:event.cron,scheduledTime:event.scheduledTime})});const v=await r.json();const allowed=['updated','already-attempted','quota-paused','quota-budget-exhausted','quota-state-unavailable','disabled','ignored','invalid-snapshot','upstream-unavailable','superseded','older-snapshot','cache-write-failed'];log('personal-latest-v2104',allowed.includes(v?.status)?v.status:'unavailable')}catch{log('personal-latest-v2104','unavailable')}})());
  }
 });
}
export default createPersonalLatestWorker();

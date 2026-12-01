// Staging identity invocation only. No provider transport, public route or live account data.
const ENDPOINT='https://ldivswlhtgmznzwhzsoi.supabase.co/functions/v1/mmh-personal-market-qa-v2104';
const INTERNAL='https://internal.invalid/internal/staging-identity-qa-v2104';
const INSTANCE='personal-identity-qa-transport-v2104';
const CLAIM='staging-identity-qa-transport-v2104-once';
const OFF=['MARKET_PROBE_ONCE','MARKET_PROBE_DIAGNOSTIC_ONCE','MARKET_PROBE_REPAIR_ONCE','MARKET_AGGREGATE_PROBE_ONCE','MARKET_MANUAL_PROBE_ONCE','MARKET_BOUNDED_PROBE_ONCE','MARKET_BOUNDED_REDIRECT_REPAIR_ONCE','MARKET_CURRENCY_ONLY_PROBE','MARKET_CURRENCY_LATEST_ONLY','MARKET_PUBLICATION_ALLOWED','MARKET_SCHEDULE_ENABLED','QA_ENABLED'];
export function admission(env,now){
 if(env?.IDENTITY_QA_ENABLED!=='true'||!OFF.every(k=>env[k]==='false')||env.MARKET_CURRENCY_API_KEY)return null;
 if(!/^\d{13}$/.test(env.IDENTITY_QA_AT_MS||'')||!/^\d{13}$/.test(env.IDENTITY_QA_CONFIGURED_AT_MS||''))return null;
 const at=Number(env.IDENTITY_QA_AT_MS),lead=at-Number(env.IDENTITY_QA_CONFIGURED_AT_MS);
 if(at%60000||lead<1200000||lead>3600000||!Number.isSafeInteger(now)||now<at||now>=at+300000)return null;
 const d=new Date(at),cron=[d.getUTCMinutes(),d.getUTCHours(),d.getUTCDate(),d.getUTCMonth()+1,'*'].join(' ');
 if(env.IDENTITY_QA_CRON!==cron||!/^mmh-market-qa-[a-f0-9]{32}$/.test(env.IDENTITY_QA_RUN_ID||'')||!/^([a-f0-9]{64})$/.test(env.IDENTITY_QA_CAPABILITY||'')||!/^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(env.IDENTITY_QA_STAGING_ANON||''))return null;
 return {at,cron};
}
export async function invokeOnce({env,store,request,signal,clock=Date.now}={}){
 const now=clock();if(!admission(env,now)||typeof store?.transaction!=='function'||typeof store.sync!=='function'||typeof request!=='function'||typeof signal!=='function')return 'closed';
 try{
  const claimed=await store.transaction(async tx=>{if(await tx.get(CLAIM)!==undefined)return false;await tx.put(CLAIM,{attempted:true});return true});
  if(!claimed)return 'already-attempted';await store.sync();
 }catch{return 'claim-failed'}
 if(!admission(env,clock()))return 'expired';
 try{
  const response=await request(ENDPOINT,{method:'POST',headers:{Authorization:'Bearer '+env.IDENTITY_QA_STAGING_ANON,apikey:env.IDENTITY_QA_STAGING_ANON,'X-Market-QA-Capability':env.IDENTITY_QA_CAPABILITY},redirect:'manual',signal:signal(60000)});
  // Never log or store the response body (including temporary identity). HTTP 200 is not proof of QA success.
  try{await response.body?.cancel()}catch{}
  return response.status===200?'http-200-readback-required':response.status===401||response.status===403?'gateway-denied':response.status===404?'closed-endpoint':response.status>=300&&response.status<400?'redirect-denied':'http-unverified';
 }catch{return 'transport-unverified'}
}
const STATUS=new Set(['closed','already-attempted','claim-failed','expired','http-200-readback-required','gateway-denied','closed-endpoint','redirect-denied','http-unverified','transport-unverified']);
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export class MarketSnapshot{
 constructor(ctx,env){this.ctx=ctx;this.env=env}
 async fetch(req){
  if(req.method!=='POST'||req.url!==INTERNAL)return reply(404,{status:'closed'});
  return reply(200,{status:await invokeOnce({env:this.env,store:this.ctx.storage,request:fetch,signal:ms=>AbortSignal.timeout(ms)})});
 }
}
export function createHandler({clock=Date.now,log=console.log}={}){
 return async(event,env,ctx)=>{
  const now=clock(),w=admission(env,now),t=event?.scheduledTime;
  if(!w||event.cron!==w.cron||!Number.isSafeInteger(t)||t<w.at||t>=w.at+60000||t>now||!env.MARKET_SNAPSHOT){log('identity-qa-transport-v2104','admission-denied');return}
  ctx.waitUntil((async()=>{try{const ns=env.MARKET_SNAPSHOT,r=await ns.get(ns.idFromName(INSTANCE)).fetch(INTERNAL,{method:'POST'});const v=await r.json();log('identity-qa-transport-v2104',STATUS.has(v.status)?v.status:'unavailable')}catch{log('identity-qa-transport-v2104','unavailable')}})());
 };
}
export default {async fetch(){return reply(404,{status:'closed'})},scheduled:createHandler()};

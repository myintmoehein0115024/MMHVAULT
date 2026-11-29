// Isolated Personal market-only backend candidate. No deployment configuration.
// A single dedicated Durable Object stores the latest currency snapshot.
// No account access, no ledger access, no client credentials, no user-triggered refresh.
import {refreshMarketSnapshot,readMarketSnapshot} from './snapshot-cache.mjs';
import {normalizeCurrencySnapshot} from './currency-snapshot.mjs';
export const MARKET_ORIGIN='https://mmhvault.com';
const CURRENCY_ENDPOINT='https://setlive.myanmarnode.com/api/v1/market-prices/currencies';
const MAX_BYTES=262144;
export function marketEnabled(env){
 return env.MARKET_PUBLICATION_ALLOWED==='true'&&env.MARKET_SCHEDULE_ENABLED==='true'&&env.MARKET_QUOTA_VERIFIED==='true'&&[env.MARKET_PROBE_ONCE,env.MARKET_PROBE_DIAGNOSTIC_ONCE,env.MARKET_PROBE_REPAIR_ONCE].every(v=>v===undefined||v==='false');
}
export function isolatedProbeEnabled(env){
 const flags=[env.MARKET_PROBE_ONCE,env.MARKET_PROBE_DIAGNOSTIC_ONCE,env.MARKET_PROBE_REPAIR_ONCE];
 return flags.filter(v=>v==='true').length===1&&flags.every(v=>v===undefined||v==='false'||v==='true')&&(env.MARKET_PROBE_ONCE==='true'||env.MARKET_PROBE_ONCE==='false')&&env.MARKET_PUBLICATION_ALLOWED==='false'&&env.MARKET_SCHEDULE_ENABLED==='false'&&env.MARKET_QUOTA_VERIFIED==='true';
}
// Allowlisted diagnostics only: never store provider response bodies, headers or raw errors.
const FAILURE_CODES=new Set(['disabled','authentication','permission','rate-limit','http-client','http-server','http-other','transport','request-init','timeout','redirect','content-type','body','body-limit','json','shape']);
class CurrencyFailure extends Error {
 constructor(code){super('currency request failed');this.code=code}
}
const failureCode=error=>error instanceof CurrencyFailure&&FAILURE_CODES.has(error.code)?error.code:'unknown';
export async function fetchCurrencyOnly(env,request=fetch){
 if(!(marketEnabled(env)||isolatedProbeEnabled(env))||typeof env.MARKET_CURRENCY_API_KEY!=='string'||!env.MARKET_CURRENCY_API_KEY.trim())throw new CurrencyFailure('disabled');
 let response,signal;
 try{signal=AbortSignal.timeout(10000)}catch{throw new CurrencyFailure('request-init')}
 // Observe redirects as a status only. Never follow a redirect or forward credentials.
 try{response=await request(CURRENCY_ENDPOINT,{method:'GET',headers:{'X-API-Key':env.MARKET_CURRENCY_API_KEY,'Accept':'application/json'},redirect:'manual',signal})}catch(error){throw new CurrencyFailure(signal.aborted||error?.name==='TimeoutError'?'timeout':'transport')}
 if(response.status>=300&&response.status<=399)throw new CurrencyFailure('redirect');
 if(!response.ok){const status=response.status;throw new CurrencyFailure(status===401?'authentication':status===403?'permission':status===429?'rate-limit':status>=500&&status<=599?'http-server':status>=400&&status<=499?'http-client':'http-other')}
 if(!/^application\/json(?:;|$)/i.test(response.headers.get('content-type')||''))throw new CurrencyFailure('content-type');
 const reader=response.body?.getReader();
 if(!reader)throw new CurrencyFailure('body');
 const chunks=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_BYTES)throw new CurrencyFailure('body-limit');chunks.push(value)}}catch(error){throw error instanceof CurrencyFailure?error:new CurrencyFailure('body')}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
 const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength}
 let payload;
 try{payload=JSON.parse(new TextDecoder().decode(bytes))}catch{throw new CurrencyFailure('json')}
 if(!Array.isArray(payload?.data))throw new CurrencyFailure('shape');
 return payload;
}
// Claim once persistently before requesting. A failure never resets the claim.
export async function probeCurrencyOnce({store,fetchMarket,now=Date.now(),diagnostic=false,repair=false}){
 const originalKey='isolated-probe-v280-once';
 const diagnosticKey='isolated-probe-v280-diagnostic-once';
 if(diagnostic===true&&repair===true)return {status:'already-attempted'};
 const key=repair===true?'isolated-probe-v280-repair-once':diagnostic===true?diagnosticKey:originalKey;
 const claimed=await store.transaction(async tx=>{
  if(await tx.get(key))return false;
  if((diagnostic===true||repair===true)&&(await tx.get(originalKey))?.status!=='upstream-unavailable')return false;
  if(repair===true){const previous=await tx.get(diagnosticKey);if(previous?.status!=='upstream-unavailable'||previous.reason!=='transport')return false;}
  await tx.put(key,{status:'attempted',at:new Date(now).toISOString()});
  return true;
 });
 if(!claimed)return {status:'already-attempted'};
 let result;
 try{
  const snap=normalizeCurrencySnapshot(await fetchMarket(),now);
  result=snap?{status:'validated',count:Object.keys(snap.quotes).length,asOf:snap.asOf}:{status:'invalid-snapshot'};
 }catch(error){result={status:'upstream-unavailable',reason:failureCode(error)}}
 // Only metadata, never raw quotes, credentials or upstream error bodies.
 await store.transaction(tx=>tx.put(key,{...result,at:new Date(now).toISOString()}));
 return result;
}
export function publicReadAllowed(method,path,search,origin){
 return method==='GET'&&path==='/v1/currencies'&&!search&&origin===MARKET_ORIGIN;
}
const publicHeaders={'Content-Type':'application/json; charset=utf-8','Access-Control-Allow-Origin':MARKET_ORIGIN,'Cache-Control':'no-store','Vary':'Origin','X-Content-Type-Options':'nosniff'};
const reply=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:publicHeaders});
export class MarketSnapshot {
 constructor(ctx,env){this.ctx=ctx;this.env=env}
 async fetch(request){
  const url=new URL(request.url);
  if(request.method==='POST'&&url.pathname==='/internal/probe-once'&&isolatedProbeEnabled(this.env)){
   return reply(await probeCurrencyOnce({store:this.ctx.storage,fetchMarket:()=>fetchCurrencyOnly(this.env),diagnostic:this.env.MARKET_PROBE_DIAGNOSTIC_ONCE==='true',repair:this.env.MARKET_PROBE_REPAIR_ONCE==='true'}));
  }
  if(request.method==='POST'&&url.pathname==='/internal/scheduled'&&marketEnabled(this.env)){
   // This method is reachable only through the private Durable Object binding.
   const result=await refreshMarketSnapshot({store:this.ctx.storage,fetchMarket:()=>fetchCurrencyOnly(this.env),classifyFailure:failureCode});
   return reply(result);
  }
  if(request.method!=='GET'||url.pathname!=='/internal/snapshot'||!marketEnabled(this.env))return reply({status:'unavailable'},503);
  const snapshot=await readMarketSnapshot({store:this.ctx.storage});
  return snapshot?reply(snapshot):reply({status:'unavailable'},503);
 }
}
export default {
 async fetch(request,env){
  const url=new URL(request.url);
  if(!publicReadAllowed(request.method,url.pathname,url.search,request.headers.get('Origin')))return reply({status:'not-found'},404);
  if(!marketEnabled(env)||!env.MARKET_SNAPSHOT)return reply({status:'unavailable'},503);
  return env.MARKET_SNAPSHOT.get(env.MARKET_SNAPSHOT.idFromName('personal-public-currency-v1')).fetch('https://internal.invalid/internal/snapshot');
 },
 async scheduled(event,env,ctx){
  if(!env.MARKET_SNAPSHOT)return;
  if(isolatedProbeEnabled(env)&&['* * * * *','0 */2 * * *'].includes(event.cron)){
   ctx.waitUntil((async()=>{
    const r=await env.MARKET_SNAPSHOT.get(env.MARKET_SNAPSHOT.idFromName('personal-public-currency-v1')).fetch('https://internal.invalid/internal/probe-once',{method:'POST'});
    const result=await r.json();
    console.log('market-currency-probe',result.status,Number.isInteger(result.count)?result.count:0,FAILURE_CODES.has(result.reason)?result.reason:result.reason==='unknown'?'unknown':'none');
   })());
   return;
  }
  if(event.cron!=='0 */2 * * *'||!marketEnabled(env))return;
  ctx.waitUntil((async()=>{
   const r=await env.MARKET_SNAPSHOT.get(env.MARKET_SNAPSHOT.idFromName('personal-public-currency-v1')).fetch('https://internal.invalid/internal/scheduled',{method:'POST'});
   const result=await r.json();
   const allowed=['updated','already-attempted','quota-paused','quota-state-unavailable','quota-budget-exhausted','upstream-unavailable','invalid-snapshot','superseded','older-snapshot'];
   console.log('market-currency-refresh',allowed.includes(result.status)?result.status:'unknown');
  })());
 }
};

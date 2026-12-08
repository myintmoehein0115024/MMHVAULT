// Private, one-shot real-data QA only. Explicit owner approval required before deployment.
// Fixed endpoints via existing loader; no public route or history. Never log raw quotes.
import {createRealQaStore,KEY} from './personal-v2112-landing-board-real-store.mjs';
import {createBoardService,readOnlyBoardResponse} from '../landing-assets/public-market-board-service-v2112.mjs';
import {diagnoseSource} from './personal-v2112-landing-board-real-source-diagnostics.mjs';
import {COINS,validateBoard} from '../landing-assets/public-market-board-v2112.mjs';
import {projectSharedMarket} from '../js/mmhvault-shared-market-display-v2112.mjs';
export const TRIAL_ID='20261208-c';
const TAG='real-board-qa-'+TRIAL_ID,PATH='/__mmh-landing-real-board-qa',INTERNAL='https://internal.market.invalid';
export const OBJECT='mmh-landing-real-board-qa-'+TRIAL_ID;
const CLAIM='landing-board-v2112-real-qa-claimed';
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const reply=(status,body)=>Response.json({tag:TAG,privateRealTrial:true,...body},{status,headers});
const reject=()=>reply(404,{pass:false,stage:'closed'});
function windowOpen(env,now){
 const start=Number(env.MARKET_QA_START_MS),end=Number(env.MARKET_QA_UNTIL_MS);
 return env.MARKET_QA_TRIAL_ID===TRIAL_ID&&env.MARKET_QA_ENABLED==='1'&&env.MARKET_QA_CRON_ENABLED==='1'&&env.MARKET_QA_REAL_ENABLED==='1'&&env.MARKET_QA_FREE_VERIFIED==='1'&&['MARKET_PUBLIC_ENABLED','MARKET_REFRESH_ENABLED','MARKET_CRON_TEST_ENABLED','MARKET_TRIGGER_PROBE_ENABLED'].every(k=>env[k]==='0')&&Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start>0&&start%60000===0&&end-start===300000&&now>=start&&now<end;
}
async function authorized(req,env){
 const u=new URL(req.url),token=req.headers.get('X-MMH-QA-Token')||'',digest=env.MARKET_QA_TOKEN_SHA256||'';
 if(u.origin!==INTERNAL||!windowOpen(env,Date.now())||req.method!=='POST'||u.pathname!==PATH||u.search||!/^([a-f0-9]{64})$/.test(token)||!/^([a-f0-9]{64})$/.test(digest)||req.headers.has('Cookie')||req.headers.has('Authorization'))return false;
 const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)));
 const actual=Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
 let diff=0;for(let i=0;i<64;i++)diff|=actual.charCodeAt(i)^digest.charCodeAt(i);
 return diff===0;
}
export function createRealTrialClass({fetcher}={}){
 if(typeof fetcher!=='function')throw Error('Explicit transport required');
 return class PublicMarketSnapshot{
 constructor(ctx,env){this.storage=ctx.storage;this.env=env}
 async fetch(req){
  if(new URL(req.url).origin!==INTERNAL||!await authorized(req,this.env))return reject();
  const s=this.storage;
  if(typeof s?.kv?.delete!=='function'||typeof s?.transactionSync!=='function'||typeof s?.sync!=='function')return reply(503,{pass:false,stage:'storage-unavailable'});
  let claimed=false;
  try{claimed=s.transactionSync(()=>{if(s.kv.get(CLAIM)!==undefined||s.kv.get(KEY)!==undefined)return false;s.kv.put(CLAIM,true);return true});if(claimed)await s.sync()}catch{return reply(503,{pass:false,stage:'claim-failed'})}
  if(!claimed)return reply(409,{pass:false,stage:'already-consumed'});
  let stage='setup',result={pass:false,stage:'setup'},calls=0,reads=0,now=Date.now(),expiryClock=null;
  const counts={crypto:0,gold:0},sourceStages={crypto:'not-attempted',gold:'not-attempted'};
  const ensure=x=>{if(!x)throw Error('QA assertion')};
  try{
   const make=()=>createBoardService({store:createRealQaStore({storage:s,isolatedRealTrial:true}),clock:()=>expiryClock??Date.now(),policy:{cryptoDisplayApproved:true,goldDisplayApproved:true,freeQuotaVerified:true,refreshEnabled:true,publicEnabled:true},load:async kind=>{
    if(!Object.hasOwn(counts,kind)||counts[kind]!==0||!windowOpen(this.env,Date.now()))return null;
    const outcome=await diagnoseSource(kind,async(url,options)=>{
     if(counts[kind]!==0||!windowOpen(this.env,Date.now()))throw Error('Window closed or consumed');
     counts[kind]++;calls++;return fetcher(url,options);
    },Date.now);
    sourceStages[kind]=outcome.stage;return outcome.quote;
   }});
   stage='empty';const empty=await make().read();ensure(empty.crypto===null&&empty.gold===null);
   stage='concurrency';const runs=await Promise.all(Array.from({length:8},()=>make().refresh()));ensure(runs.reduce((n,r)=>n+r.reserved,0)===2&&calls===2);
   now=Date.now();
   stage='cooldown';ensure((await make().refresh()).reserved===0&&calls===2);
   stage='consumers';const read=async()=>{reads++;const r=await readOnlyBoardResponse(new Request(INTERNAL+'/v1/public-market-board'),make());ensure(r.status===200);return r.json()};
   const [landing,appRaw]=await Promise.all([read(),read()]),app=projectSharedMarket(appRaw,now),validated=validateBoard(landing,now);
   stage='source-validation';
   for(const kind of ['crypto','gold'])if(sourceStages[kind]==='valid'&&(!validated?.[kind]||!appRaw?.[kind]))sourceStages[kind]='cache-validation';
   ensure(validated?.crypto&&validated?.gold);
   stage='consumers';ensure(COINS.every(c=>validated.crypto.quotes[c].price===app.crypto[c].price&&validated.crypto.quotes[c].change24h===app.crypto[c].change&&validated.crypto.at===app.crypto[c].time&&app.crypto[c].unit==='USD')&&validated.gold.price===app.gold.price&&validated.gold.at===app.gold.time&&app.fx===null&&calls===2&&reads===2);
   stage='expiry';expiryClock=now+900000;const expired=await make().read();ensure(expired.crypto===null&&expired.gold===null&&calls===2);
   result={pass:true,stage:'complete',realProviderCalls:calls,cryptoRequests:counts.crypto,goldRequests:counts.gold,consumerReads:reads,concurrentRefreshes:8};
  }catch{result={pass:false,stage,realProviderCalls:calls,cryptoRequests:counts.crypto,goldRequests:counts.gold}}
  try{s.transactionSync(()=>s.kv.delete(KEY));await s.sync();ensure(s.kv.get(KEY)===undefined&&s.kv.get(CLAIM)===true)}
  catch{return reply(503,{pass:false,stage:'cleanup-failed',realProviderCalls:calls,cryptoRequests:counts.crypto,goldRequests:counts.gold,sourceStages})}
  return reply(result.pass?200:503,{...result,sourceStages,cacheCleanup:true,oneShotMarkerRetained:true});
 }
}
}
export const PublicMarketSnapshot=createRealTrialClass({fetcher:(url,options)=>fetch(url,options)});
export default {async fetch(req,env){
 if(!await authorized(req,env)||!env.PUBLIC_MARKET)return reject();
 try{const stub=env.PUBLIC_MARKET.get(env.PUBLIC_MARKET.idFromName(OBJECT));const r=await stub.fetch(INTERNAL+PATH,{method:'POST',headers:{'X-MMH-QA-Token':req.headers.get('X-MMH-QA-Token')}});const body=await r.json();if(body?.tag!==TAG||body.privateRealTrial!==true)return reply(503,{pass:false,stage:'object-version-mismatch'});return reply(r.status,body)}
 catch{return reply(503,{pass:false,stage:'binding-unavailable'})}
}};

// One-shot isolated Worker candidate. Do not deploy without explicit owner approval.
// Reuse existing SQLite class/namespace; no public data route, scheduled handler or external fetch.
import {createDurableBoardQaStore} from './personal-v2112-landing-board-durable-store.mjs';
import {createBoardService,readOnlyBoardResponse} from '../landing-assets/public-market-board-service-v2112.mjs';
import {COINS,validateBoard} from '../landing-assets/public-market-board-v2112.mjs';
import {projectSharedMarket} from '../js/mmhvault-shared-market-display-v2112.mjs';
const TAG='board-qa-20261205-a',PATH='/__mmh-landing-board-qa',INTERNAL='https://internal.market.invalid';
const OBJECT='mmh-landing-board-qa-20261205-a',KEY='landing-board-v2112-synthetic-qa',CLAIM='landing-board-v2112-synthetic-qa-claimed';
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const reply=(status,body)=>Response.json({tag:TAG,syntheticOnly:true,...body},{status,headers});
const reject=()=>reply(404,{pass:false,stage:'closed'});
function windowOpen(env,now){
 const start=Number(env.MARKET_QA_START_MS),end=Number(env.MARKET_QA_UNTIL_MS);
 return env.MARKET_QA_ENABLED==='1'&&['MARKET_PUBLIC_ENABLED','MARKET_REFRESH_ENABLED','MARKET_CRON_TEST_ENABLED','MARKET_TRIGGER_PROBE_ENABLED'].every(k=>env[k]==='0')&&Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&end>start&&end-start<=300000&&now>=start&&now<end;
}
async function authorized(req,env){
 const u=new URL(req.url),token=req.headers.get('X-MMH-QA-Token')||'',digest=env.MARKET_QA_TOKEN_SHA256||'';
 if(!windowOpen(env,Date.now())||req.method!=='POST'||u.pathname!==PATH||u.search||!/^([a-f0-9]{64})$/.test(token)||!/^([a-f0-9]{64})$/.test(digest)||req.headers.has('Cookie')||req.headers.has('Authorization'))return false;
 const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)));
 const actual=Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
 let diff=0;for(let i=0;i<64;i++)diff|=actual.charCodeAt(i)^digest.charCodeAt(i);
 return diff===0;
}
export class PublicMarketSnapshot{
 constructor(ctx,env){this.storage=ctx.storage;this.env=env}
 async fetch(req){
  if(new URL(req.url).origin!==INTERNAL||!await authorized(req,this.env))return reject();
  const s=this.storage;
  if(typeof s?.kv?.delete!=='function'||typeof s?.transactionSync!=='function'||typeof s?.sync!=='function')return reply(503,{pass:false,stage:'storage-unavailable'});
  let claimed=false;
  try{claimed=s.transactionSync(()=>{if(s.kv.get(CLAIM)!==undefined||s.kv.get(KEY)!==undefined)return false;s.kv.put(CLAIM,true);return true});if(claimed)await s.sync()}catch{return reply(503,{pass:false,stage:'claim-failed'})}
  if(!claimed)return reply(409,{pass:false,stage:'already-consumed'});
  let stage='setup',result={pass:false,stage:'setup'},calls=0,reads=0,now=Date.now();
  const ensure=x=>{if(!x)throw Error('QA assertion')};
  try{
   const make=()=>createBoardService({store:createDurableBoardQaStore({storage:s,syntheticOnly:true}),clock:()=>now,policy:{cryptoDisplayApproved:true,goldDisplayApproved:true,freeQuotaVerified:true,refreshEnabled:true,publicEnabled:true},load:async kind=>{calls++;if(calls>2)throw Error('Unexpected mock call');return kind==='crypto'?{source:'CoinXview',at:now,quotes:Object.fromEntries(COINS.map((c,i)=>[c,{price:100+i,change24h:i===0?-2:null}]))}:{source:'Gold API',at:now,price:2000}}});
   stage='empty';const empty=await make().read();ensure(empty.crypto===null&&empty.gold===null);
   stage='concurrency';const runs=await Promise.all(Array.from({length:8},()=>make().refresh()));ensure(runs.reduce((n,r)=>n+r.reserved,0)===2&&calls===2);
   stage='cooldown';ensure((await make().refresh()).reserved===0&&calls===2);
   stage='consumers';const read=async()=>{reads++;const r=await readOnlyBoardResponse(new Request(INTERNAL+'/v1/public-market-board'),make());ensure(r.status===200);return r.json()};
   const [landing,appRaw]=await Promise.all([read(),read()]),app=projectSharedMarket(appRaw,now),validated=validateBoard(landing,now);
   ensure(validated.crypto.quotes.BTC.price===app.crypto.BTC.price&&validated.crypto.at===app.crypto.BTC.time&&validated.gold.price===app.gold.price&&validated.gold.at===app.gold.time&&app.crypto.BTC.unit==='USD'&&app.fx===null&&calls===2&&reads===2);
   stage='expiry';now+=900000;const expired=await make().read();ensure(expired.crypto===null&&expired.gold===null&&calls===2);
   result={pass:true,stage:'complete',mockProviderCalls:calls,consumerReads:reads,concurrentRefreshes:8,realProviderCalls:0};
  }catch{result={pass:false,stage,realProviderCalls:0}}
  try{s.transactionSync(()=>s.kv.delete(KEY));await s.sync();ensure(s.kv.get(KEY)===undefined&&s.kv.get(CLAIM)===true)}
  catch{return reply(503,{pass:false,stage:'cleanup-failed',realProviderCalls:0})}
  return reply(result.pass?200:503,{...result,cacheCleanup:true,oneShotMarkerRetained:true});
 }
}
export default {async fetch(req,env){
 if(!await authorized(req,env)||!env.PUBLIC_MARKET)return reject();
 try{const stub=env.PUBLIC_MARKET.get(env.PUBLIC_MARKET.idFromName(OBJECT));const r=await stub.fetch(INTERNAL+PATH,{method:'POST',headers:{'X-MMH-QA-Token':req.headers.get('X-MMH-QA-Token')}});const body=await r.json();if(body?.tag!==TAG||body.syntheticOnly!==true)return reply(503,{pass:false,stage:'object-version-mismatch'});return reply(r.status,body)}
 catch{return reply(503,{pass:false,stage:'binding-unavailable'})}
}};

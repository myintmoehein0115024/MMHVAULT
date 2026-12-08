// QA ONLY — do not deploy without explicit owner approval. Single-file bundle.
// Existing SQLite PublicMarketSnapshot class, separate object; no outbound provider transport.
// Default public HTTP closed; fresh trial ID and bounded scheduled admission required.
// Landing-only candidate. No provider traffic, user data, auth, or secret keys.
// The shared endpoint must be separately authorized and operational before release.
// Normalizers consume supplied public responses; they do not fetch anything.
const FX=Object.freeze(['THB','CNY','SGD','JPY','MYR','EUR','GBP']);
const COINS=Object.freeze(['BTC','ETH','BNB','SOL','XRP','DOGE']);
const MAX_AGE=Object.freeze({fx:10800000,crypto:900000,gold:900000});
const positive=v=>typeof v==='number'&&Number.isFinite(v)&&v>0&&v<1e12;
const change=v=>typeof v==='number'&&Number.isFinite(v)&&v>=-100&&v<1e6?v:null;
const fresh=(at,now,age)=>Number.isSafeInteger(at)&&at>0&&at<=now&&now-at<age;
const exact=(obj,keys)=>obj!==null&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));
function normalizeFx(raw,now){
 // Require actual timestamp (seconds), not a date or fabricated fetch timestamp.
 if(raw?.base!=='USD'||!Number.isSafeInteger(raw.timestamp)||!fresh(raw.timestamp*1000,now,MAX_AGE.fx)||!raw.rates)return null;
 if(FX.some(c=>!positive(raw.rates[c])))return null;
 return {source:'ExchangeRate.fun',at:raw.timestamp*1000,quotes:Object.fromEntries(FX.map(c=>[c,raw.rates[c]]))};
}
function normalizeCrypto(raw,now){
 if(!fresh(raw?.updated,now,MAX_AGE.crypto)||!Array.isArray(raw.data)||raw.data.length>50)return null;
 const quotes={};
 for(const c of COINS){
  const rows=raw.data.filter(r=>r?.symbol===c);
  if(rows.length!==1||!positive(rows[0].price_usd)||rows[0].wrapped!==false||rows[0].stablecoin!==false)return null;
  quotes[c]={price:rows[0].price_usd,change24h:change(rows[0].change_24h)};
 }
 return {source:'CoinXview',at:raw.updated,quotes};
}
function normalizeGold(raw,now){
 if(raw?.symbol!=='XAU'||!positive(raw.price)||typeof raw.updatedAt!=='string'||!/(?:Z|\+00:00)$/.test(raw.updatedAt))return null;
 const at=Date.parse(raw.updatedAt);
 return fresh(at,now,MAX_AGE.gold)?{source:'Gold API',at,price:raw.price}:null;
}
function validateBoard(raw,now){
 if(!Number.isSafeInteger(now)||!exact(raw,['version','fx','crypto','gold'])||raw.version!==1)return null;
 const f=raw.fx,c=raw.crypto,g=raw.gold;
 const fx=exact(f,['source','at','quotes'])&&f.source==='ExchangeRate.fun'&&fresh(f.at,now,MAX_AGE.fx)&&exact(f.quotes,FX)&&FX.every(k=>positive(f.quotes[k]))?{source:f.source,at:f.at,quotes:{...f.quotes}}:null;
 const crypto=exact(c,['source','at','quotes'])&&c.source==='CoinXview'&&fresh(c.at,now,MAX_AGE.crypto)&&exact(c.quotes,COINS)&&COINS.every(k=>exact(c.quotes[k],['price','change24h'])&&positive(c.quotes[k].price)&&(c.quotes[k].change24h===null||change(c.quotes[k].change24h)!==null))?{source:c.source,at:c.at,quotes:Object.fromEntries(COINS.map(k=>[k,{...c.quotes[k]}]))}:null;
 const gold=exact(g,['source','at','price'])&&g.source==='Gold API'&&fresh(g.at,now,MAX_AGE.gold)&&positive(g.price)?{...g}:null;
 return {version:1,fx,crypto,gold};
}
function mergeBoard(previous,next,now){
 const a=validateBoard(previous,now),b=validateBoard(next,now);
 return {version:1,...Object.fromEntries(['fx','crypto','gold'].map(k=>[k,b?.[k]&&(!a?.[k]||b[k].at>=a[k].at)?b[k]:a?.[k]??null]))};
}
function goldWeights(price){return positive(price)?[price/31.1034768,price,price*16.329325/31.1034768]:[null,null,null]}


// Undeployed public display service. No automatic scheduling or calls on import.
// Require explicit entitlement/display approval and a genuinely durable atomic store.
// Never route a visitor request to a refresh; FX disabled until a source is cleared.
const PERIOD=Object.freeze({crypto:300000,gold:600000});
const kinds=['crypto','gold'];
const blank=()=>({version:1,seq:0,crypto:{nextAt:0,ticket:0,quote:null},gold:{nextAt:0,ticket:0,quote:null}});
function stateOf(raw){
 if(raw===undefined)return blank();
 if(!raw||raw.version!==1||!Number.isSafeInteger(raw.seq)||raw.seq<0||!kinds.every(k=>{const s=raw[k];return s&&Number.isSafeInteger(s.nextAt)&&s.nextAt>=0&&Number.isSafeInteger(s.ticket)&&s.ticket>=0&&s.ticket<=raw.seq&&Object.hasOwn(s,'quote')}))throw Error('Invalid board state');
 return raw;
}
function createBoardService({store,load,clock=Date.now,policy={}}={}){
 if(typeof store?.read!=='function'||typeof store?.mutate!=='function'||typeof store?.flush!=='function'||typeof load!=='function')throw Error('Explicit durable store and source adapter required');
 const enabled=Object.freeze({crypto:policy.cryptoDisplayApproved===true,gold:policy.goldDisplayApproved===true});
 const free=policy.freeQuotaVerified===true,refreshEnabled=policy.refreshEnabled===true,publicEnabled=policy.publicEnabled===true;
 const time=()=>{const n=clock();if(!Number.isSafeInteger(n)||n<=0||n>Number.MAX_SAFE_INTEGER-600000)throw Error('Invalid clock');return n};
 async function read(){
  if(!free||!publicEnabled)throw Error('Public delivery disabled');
  const s=stateOf(await store.read());
  return validateBoard({version:1,fx:null,crypto:enabled.crypto?s.crypto.quote:null,gold:enabled.gold?s.gold.quote:null},time());
 }
 async function refresh(){
  if(!free||!refreshEnabled)return {reserved:0};
  const now=time();
  const tickets=await store.mutate(raw=>{
   const s=stateOf(raw),claims=[];
   for(const kind of kinds){if(!enabled[kind]||s[kind].nextAt>now)continue;
    if(s.seq===Number.MAX_SAFE_INTEGER)throw Error('Ticket overflow');
    s[kind].ticket=++s.seq;s[kind].nextAt=now+PERIOD[kind];claims.push({kind,ticket:s[kind].ticket});}
   return {state:s,value:claims,write:claims.length>0};
  });
  // Storage contract: mutate is atomic across all instances; flush acknowledges durability.
  // A failed flush stops upstream I/O. No retry or early release of reservation.
  if(tickets.length)await store.flush();
  await Promise.all(tickets.map(async({kind,ticket})=>{
   let quote;try{quote=await load(kind)}catch{return}
   const safe=validateBoard({version:1,fx:null,crypto:kind==='crypto'?quote:null,gold:kind==='gold'?quote:null},time())?.[kind];
   if(!safe)return;
   const written=await store.mutate(raw=>{
    const s=stateOf(raw),slot=s[kind];
    if(slot.ticket!==ticket||slot.quote&&slot.quote.at>safe.at)return {state:s,value:false,write:false};
    slot.quote=safe;return {state:s,value:true,write:true};
   });
   if(written)await store.flush();
  }));
  return {reserved:tickets.length};
 }
 return Object.freeze({read,refresh});
}
async function readOnlyBoardResponse(request,service){
 const u=new URL(request.url),headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
 const deny=(status)=>new Response(null,{status,headers});
 if(u.pathname!=='/v1/public-market-board'||u.search||request.method!=='GET')return deny(404);
 if(request.headers.has('Cookie')||request.headers.has('Authorization'))return deny(400);
 try{
  const data=await service.read();
  if(!data||data.fx!==null)throw Error('Unexpected source');
  return Response.json(data,{headers:{...headers,'Cache-Control':'public, max-age=30, s-maxage=30'}});
 }catch{return deny(503)}
}


function projectSharedMarket(raw,now){
 const board=validateBoard(raw,now);
 const crypto=Object.fromEntries(Object.entries(board?.crypto?.quotes??{}).map(([symbol,q])=>[symbol,{price:q.price,change:q.change24h,unit:'USD',time:board.crypto.at,source:board.crypto.source,stale:false}]));
 const gold=board?.gold?{price:board.gold.price,unit:'USD/troy oz',time:board.gold.at,source:board.gold.source,weights:goldWeights(board.gold.price),stale:false}:null;
 return {crypto,gold,fx:board?.fx?{unit:'currency per USD',time:board.fx.at,source:board.fx.source,quotes:{...board.fx.quotes}}:null};
}


// QA-only SQLite Durable Object adapter. No route, deployment, provider or scheduler.
// Supply only an isolated object's storage. Never call on the existing live cache.
const STORE_KEY="landing-board-v2112-synthetic-qa";
const storeExact=(o,keys)=>o!==null&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const count=v=>Number.isSafeInteger(v)&&v>=0;
const storeBlank=()=>({version:1,seq:0,crypto:{nextAt:0,ticket:0,quote:null},gold:{nextAt:0,ticket:0,quote:null}});
function copy(raw){
 if(!storeExact(raw,["version","seq","crypto","gold"])||raw.version!==1||!count(raw.seq))throw Error("Invalid isolated board state");
 for(const kind of ["crypto","gold"]){
  const s=raw[kind];
  if(!storeExact(s,["nextAt","ticket","quote"])||!count(s.nextAt)||!count(s.ticket)||s.ticket>raw.seq||s.quote!==null&&(typeof s.quote!=="object"||Array.isArray(s.quote)))throw Error("Invalid isolated slot");
 }
 const data=JSON.stringify(raw);
 if(new TextEncoder().encode(data).length>16384)throw Error("Isolated state too large");
 return JSON.parse(data);
}
function createDurableBoardQaStore({storage,syntheticOnly=false}={}){
 if(syntheticOnly!==true||typeof storage?.transactionSync!=="function"||typeof storage?.sync!=="function"||typeof storage?.kv?.get!=="function"||typeof storage?.kv?.put!=="function")throw Error("Isolated SQLite storage required");
 const read=()=>copy(storage.kv.get(STORE_KEY)??storeBlank());
 return Object.freeze({
  read:async()=>read(),
  mutate:async fn=>{
   if(typeof fn!=="function")throw Error("Synchronous callback required");
   return storage.transactionSync(()=>{
    const result=fn(read());
    if(!storeExact(result,["state","value","write"])||typeof result.write!=="boolean")throw Error("Invalid mutation");
    if(result.write)storage.kv.put(STORE_KEY,copy(result.state));
    return result.value;
   });
  },
  flush:async()=>{await storage.sync()}
 });
}


// One-shot isolated Worker candidate. Do not deploy without explicit owner approval.
// Reuse existing SQLite class/namespace; no public data route, scheduled handler or external fetch.
const BOARD_TAG='board-qa-20261209-dashboard-a',PATH='/__mmh-landing-board-qa',INTERNAL='https://internal.market.invalid';
const OBJECT='mmh-landing-board-qa-20261209-dashboard-a',KEY='landing-board-v2112-synthetic-qa',CLAIM='landing-board-v2112-synthetic-qa-claimed';
const qaHeaders={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const reply=(status,body)=>Response.json({tag:BOARD_TAG,syntheticOnly:true,...body},{status,headers:qaHeaders});
const reject=()=>reply(404,{pass:false,stage:'closed'});
function windowOpen(env,now){
 const start=Number(env.MARKET_QA_START_MS),end=Number(env.MARKET_QA_UNTIL_MS);
 return env.MARKET_QA_DASHBOARD_TRIAL==='20261209-dashboard-a'&&env.MARKET_QA_ENABLED==='1'&&['MARKET_PUBLIC_ENABLED','MARKET_REFRESH_ENABLED','MARKET_CRON_TEST_ENABLED','MARKET_TRIGGER_PROBE_ENABLED'].every(k=>env[k]==='0')&&Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&end>start&&end-start<=300000&&now>=start&&now<end;
}
async function authorized(req,env){
 const u=new URL(req.url),token=req.headers.get('X-MMH-QA-Token')||'',digest=env.MARKET_QA_TOKEN_SHA256||'';
 if(!windowOpen(env,Date.now())||req.method!=='POST'||u.pathname!==PATH||u.search||!/^([a-f0-9]{64})$/.test(token)||!/^([a-f0-9]{64})$/.test(digest)||req.headers.has('Cookie')||req.headers.has('Authorization'))return false;
 const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)));
 const actual=Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
 let diff=0;for(let i=0;i<64;i++)diff|=actual.charCodeAt(i)^digest.charCodeAt(i);
 return diff===0;
}
class PublicMarketSnapshot{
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
const boardWorker={async fetch(req,env){
 if(!await authorized(req,env)||!env.PUBLIC_MARKET)return reject();
 try{const stub=env.PUBLIC_MARKET.get(env.PUBLIC_MARKET.idFromName(OBJECT));const r=await stub.fetch(INTERNAL+PATH,{method:'POST',headers:{'X-MMH-QA-Token':req.headers.get('X-MMH-QA-Token')}});const body=await r.json();if(body?.tag!==BOARD_TAG||body.syntheticOnly!==true)return reply(503,{pass:false,stage:'object-version-mismatch'});return reply(r.status,body)}
 catch{return reply(503,{pass:false,stage:'binding-unavailable'})}
}};


// QA-only Cron wrapper around the already tested synthetic Worker.
// No HTTP trigger, no external provider calls, no active schedule/configuration.
export {PublicMarketSnapshot};
const TAG='landing-cron-qa-20261209-dashboard-a';
const MAX_WINDOW=300000,MIN_LEAD=1200000;
const flags=['MARKET_PUBLIC_ENABLED','MARKET_REFRESH_ENABLED','MARKET_CRON_TEST_ENABLED','MARKET_TRIGGER_PROBE_ENABLED'];
const fixedStages=new Set(['closed','storage-unavailable','claim-failed','already-consumed','setup','empty','concurrency','cooldown','consumers','expiry','cleanup-failed','object-version-mismatch','binding-unavailable','complete']);
function cronFor(at){
 if(!Number.isSafeInteger(at)||at<=0||at%60000!==0||at>8640000000000000)throw Error('Invalid exact UTC minute');
 const d=new Date(at);
 return [d.getUTCMinutes(),d.getUTCHours(),d.getUTCDate(),d.getUTCMonth()+1,'*'].join(' ');
}
function prepareCronWindow({now,at}={}){
 if(!Number.isSafeInteger(now)||!Number.isSafeInteger(at)||at-now<MIN_LEAD||at-now>3600000)throw Error('Propagation lead invalid');
 return Object.freeze({cron:cronFor(at),scheduledTime:at,until:at+MAX_WINDOW,leadMinutes:(at-now)/60000,enabled:false});
}
function eventAllowed(event,env,now){
 try{
  const at=Number(env.MARKET_QA_START_MS),until=Number(env.MARKET_QA_UNTIL_MS);
  return env.MARKET_QA_DASHBOARD_TRIAL==='20261209-dashboard-a'&&env.MARKET_QA_CRON_ENABLED==='1'&&env.MARKET_QA_ENABLED==='1'&&flags.every(k=>env[k]==='0')&&Number.isSafeInteger(now)&&until===at+MAX_WINDOW&&now>=at&&now<until&&Number.isSafeInteger(event?.scheduledTime)&&event.scheduledTime>=at&&event.scheduledTime<at+60000&&event.scheduledTime<=now&&event.cron===cronFor(at)&&/^[a-f0-9]{64}$/.test(env.MARKET_QA_INTERNAL_TOKEN||'')&&/^[a-f0-9]{64}$/.test(env.MARKET_QA_TOKEN_SHA256||'');
 }catch{return false}
}
function createCronHandler({invoke=(req,env)=>boardWorker.fetch(req,env),clock=Date.now,emit=record=>console.log(JSON.stringify(record))}={}){
 const record=(result)=>{const safe=Object.freeze({tag:TAG,syntheticOnly:true,...result});emit(safe);return safe};
 return {
  async fetch(){return new Response(null,{status:404,headers:{'Cache-Control':'no-store'}})},
  async scheduled(event,env){
   if(!eventAllowed(event,env,clock()))return record({pass:false,stage:'cron-gate-closed',invoked:false});
   let r,data;
   try{
    r=await invoke(new Request('https://internal.market.invalid/__mmh-landing-board-qa',{method:'POST',headers:{'X-MMH-QA-Token':env.MARKET_QA_INTERNAL_TOKEN}}),env);
    data=await r.json();
   }catch{record({pass:false,stage:'cron-invoke-failed',invoked:true});throw Error('Isolated Cron QA failed')}
   if(data?.tag!=='board-qa-20261209-dashboard-a'||data.syntheticOnly!==true||!fixedStages.has(data.stage)){
    record({pass:false,stage:'cron-version-mismatch',invoked:true});throw Error('Isolated Cron QA failed');
   }
   if(r.status===409&&data.stage==='already-consumed')return record({pass:false,stage:'already-consumed',invoked:true});
   if(r.status===200&&data.pass===true&&data.stage==='complete'&&data.mockProviderCalls===2&&data.consumerReads===2&&data.concurrentRefreshes===8&&data.realProviderCalls===0&&data.cacheCleanup===true&&data.oneShotMarkerRetained===true){
    return record({pass:true,stage:'complete',invoked:true,mockProviderCalls:2,consumerReads:2,concurrentRefreshes:8,realProviderCalls:0,cacheCleanup:true,oneShotMarkerRetained:true});
   }
   record({pass:false,stage:data.stage==='complete'?'cron-invalid-result':data.stage,invoked:true});throw Error('Isolated Cron QA failed');
  }
 };
}
export default createCronHandler();

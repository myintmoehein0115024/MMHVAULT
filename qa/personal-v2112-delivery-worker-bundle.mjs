// Generated deployment candidate — NOT APPROVED FOR DEPLOYMENT.
// Exact source modules concatenated in dependency order; no external module imports.
// Shared delivery URL: keep null until the exact independent HTTPS endpoint is approved.
// Never derive this URL from user input, query strings or local storage.
const BOARD_DISPLAY_ENDPOINT_V2112=null;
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
const URLS=Object.freeze({crypto:'https://coinxview.com/api/v1/coins?symbols=BTC,ETH,BNB,SOL,XRP,DOGE',gold:'https://api.gold-api.com/price/XAU'});
const kinds=['crypto','gold'],MAX_BYTES=131072;
const blank=()=>({version:1,seq:0,crypto:{nextAt:0,ticket:0,quote:null},gold:{nextAt:0,ticket:0,quote:null}});
function stateOf(raw){
 if(raw===undefined)return blank();
 if(!raw||raw.version!==1||!Number.isSafeInteger(raw.seq)||raw.seq<0||!kinds.every(k=>{const s=raw[k];return s&&Number.isSafeInteger(s.nextAt)&&s.nextAt>=0&&Number.isSafeInteger(s.ticket)&&s.ticket>=0&&s.ticket<=raw.seq&&Object.hasOwn(s,'quote')}))throw Error('Invalid board state');
 return raw;
}
async function loadBoardSource(kind,fetcher,clock=Date.now){
 if(!Object.hasOwn(URLS,kind)||typeof fetcher!=='function')throw Error('Source disabled');
 const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),8000);
 try{
  const r=await fetcher(URLS[kind],{method:'GET',credentials:'omit',redirect:'manual',cache:'no-store',headers:{accept:'application/json'},signal:ctl.signal});
  // Workers-compatible: never follow redirects or make a second provider request.
  if([301,302,303,307,308].includes(r.status))return null;
  if(!r.ok||!/^application\/json\b/i.test(r.headers.get('content-type')||'')||!r.body?.getReader)return null;
  const reader=r.body.getReader(),parts=[];let length=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>MAX_BYTES)return null;parts.push(value)}}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
  const data=new Uint8Array(length);let pos=0;for(const chunk of parts){data.set(chunk,pos);pos+=chunk.byteLength}
  const parsed=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data));
  return (kind==='crypto'?normalizeCrypto:normalizeGold)(parsed,clock());
 }catch{return null}finally{clearTimeout(timer)}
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


// Optional workers.dev delivery wrapper. Not mounted; explicit separate approval
// required for public JSON distribution and cross-origin delivery. CORS controls
// browser access only; it is not authentication or protection against direct abuse.
function createCrossOriginBoardHandler({service,enabled=false,distributionApproved=false}={}){
 const origin='https://mmhvault.com',path='/v1/public-market-board';
 if(typeof service?.read!=='function')throw TypeError('Explicit read-only service required');
 const reject=(status)=>new Response(null,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin'}});
 return async request=>{
  const u=new URL(request.url);
  if(!enabled||!distributionApproved)return reject(404);
  if(u.protocol!=='https:'||u.pathname!==path||u.search||request.method!=='GET')return reject(404);
  if(request.headers.get('Origin')!==origin||request.headers.has('Cookie')||request.headers.has('Authorization'))return reject(403);
  const response=await readOnlyBoardResponse(request,service);
  // Errors must remain readable by the approved browser origin and must not cache.
  const headers=new Headers(response.headers);
  headers.set('Access-Control-Allow-Origin',origin);
  headers.set('Vary','Origin');
  return new Response(response.body,{status:response.status,headers});
 };
}

// Admission budget for a future independent delivery runtime. Use a separate,
// globally serialized durable counter, never the quote store or per-isolate RAM.
// Counts admitted origin reads, including failed reads; cannot cap Worker ingress
// or account-wide metering. No budget is active until explicitly configured.
function createBudgetedBoardReader({service,store,dailyLimit=0,clock=Date.now}={}){
 if(typeof service?.read!=='function'||typeof store?.mutate!=='function'||typeof store?.flush!=='function')throw TypeError('Explicit read service and atomic budget store required');
 if(!Number.isSafeInteger(dailyLimit)||dailyLimit<0||dailyLimit>10000)throw RangeError('Invalid approved read budget');
 return Object.freeze({async read(){
  if(dailyLimit===0)throw Error('Read budget closed');
  const now=clock();
  if(!Number.isSafeInteger(now)||now<=0)throw Error('Invalid budget clock');
  const day=Math.floor(now/86400000);
  const admitted=await store.mutate(raw=>{
   if(raw!==undefined&&(!raw||Object.keys(raw).length!==2||!Number.isSafeInteger(raw.day)||raw.day<0||!Number.isSafeInteger(raw.used)||raw.used<0||raw.used>10000))throw Error('Invalid read budget state');
   if(raw&&raw.day>day)throw Error('Budget clock reversed');
   const current=raw?.day===day?raw:{day,used:0};
   if(current.used>=dailyLimit)return {state:current,value:false,write:false};
   return {state:{day,used:current.used+1},value:true,write:true};
  });
  if(admitted!==true)throw Error('Read budget exhausted');
  await store.flush();
  return service.read();
 }});
}


// Undeployed delivery candidate. Never deploy or activate without exact owner approval.
// Reuses existing class name; separate named object and fixed keys, no migrations.
const OBJECT='mmh-personal-v2112-delivery-v1',INTERNAL='https://internal.market.invalid';
const KEYS=Object.freeze({quotes:'delivery-v1-quotes',reads:'delivery-v1-reads',crypto:'delivery-v1-crypto-budget',gold:'delivery-v1-gold-budget'});
const closed=()=>new Response(null,{status:404,headers:{'Cache-Control':'no-store'}});
const unavailable=()=>new Response(null,{status:503,headers:{'Cache-Control':'no-store'}});
function limit(value,max){return typeof value==='string'&&/^[1-9][0-9]*$/.test(value)&&Number(value)<=max?Number(value):0}
function policy(env,now){
 const until=Number(env.MARKET_DELIVERY_APPROVED_UNTIL_MS);
 const legacyClosed=['MARKET_PUBLIC_ENABLED','MARKET_REFRESH_ENABLED','MARKET_CRON_TEST_ENABLED','MARKET_TRIGGER_PROBE_ENABLED'].every(k=>env[k]==='0')&&['MARKET_QA_ENABLED','MARKET_QA_CRON_ENABLED','MARKET_QA_REAL_ENABLED'].every(k=>env[k]!=='1');
 const approved=legacyClosed&&env.MARKET_DELIVERY_ENABLED==='1'&&env.MARKET_DELIVERY_DISTRIBUTION_APPROVED==='1'&&env.MARKET_DELIVERY_FREE_VERIFIED==='1'&&Number.isSafeInteger(until)&&until>now&&until-now<=7*86400000;
 const dailyLimit=limit(env.MARKET_DELIVERY_READ_LIMIT,10000);
 const cryptoLimit=limit(env.MARKET_DELIVERY_CRYPTO_LIMIT,288),goldLimit=limit(env.MARKET_DELIVERY_GOLD_LIMIT,144);
 return {approved:approved&&dailyLimit>0,dailyLimit,cryptoLimit,goldLimit,cryptoDisplayApproved:env.MARKET_DELIVERY_CRYPTO_APPROVED==='1'&&cryptoLimit>0,goldDisplayApproved:env.MARKET_DELIVERY_GOLD_APPROVED==='1'&&goldLimit>0,refreshEnabled:env.MARKET_DELIVERY_REFRESH_ENABLED==='1'};
}
function store(storage,key){
 if(!Object.values(KEYS).includes(key)||typeof storage?.transactionSync!=='function'||typeof storage?.sync!=='function'||typeof storage?.kv?.get!=='function'||typeof storage?.kv?.put!=='function')throw Error('SQLite storage required');
 return Object.freeze({
  async read(){return storage.kv.get(key)},
  async mutate(fn){return storage.transactionSync(()=>{const r=fn(storage.kv.get(key));if(!r||typeof r.write!=='boolean')throw Error('Invalid transaction');if(r.write){const json=JSON.stringify(r.state);if(typeof json!=='string'||new TextEncoder().encode(json).length>16384)throw Error('State limit');storage.kv.put(key,r.state)}return r.value})},
  async flush(){await storage.sync()}
 });
}
export class PublicMarketSnapshot{
 constructor(ctx,env){this.storage=ctx.storage;this.env=env}
 async fetch(req){
  const url=new URL(req.url),p=policy(this.env,Date.now());
  if(!p.approved||url.origin!==INTERNAL||url.search||req.headers.has('Cookie')||req.headers.has('Authorization'))return closed();
  const read=url.pathname==='/read'&&req.method==='GET',refresh=url.pathname==='/refresh'&&req.method==='POST';
  if(!read&&!refresh||refresh&&!p.refreshEnabled)return closed();
  try{
   const service=createBoardService({store:store(this.storage,KEYS.quotes),policy:{...p,freeQuotaVerified:true,publicEnabled:true},load:async kind=>{
    if(!policy(this.env,Date.now()).approved||!policy(this.env,Date.now()).refreshEnabled)throw Error('Approval expired');
    const source=createBudgetedBoardReader({store:store(this.storage,KEYS[kind]),dailyLimit:p[kind+'Limit'],service:{read:()=>{const current=policy(this.env,Date.now());if(!current.approved||!current.refreshEnabled||!current[kind+'DisplayApproved'])throw Error('Approval expired before source dispatch');return loadBoardSource(kind,fetch)}}});
    return source.read();
   }});
   if(refresh)return Response.json(await service.refresh(),{headers:{'Cache-Control':'no-store'}});
   const reader=createBudgetedBoardReader({service,store:store(this.storage,KEYS.reads),dailyLimit:p.dailyLimit});
   const board=await reader.read();if(!policy(this.env,Date.now()).approved)return closed();
   return Response.json(board,{headers:{'Cache-Control':'no-store'}});
  }catch{return unavailable()}
 }
}
function stub(env){const binding=env.PUBLIC_MARKET;if(!binding)throw Error('Existing binding required');return binding.get(binding.idFromName(OBJECT))}
export default {
 async fetch(req,env){
  const p=policy(env,Date.now());
  const service={async read(){
   const r=await stub(env).fetch(INTERNAL+'/read',{method:'GET'});
   if(!r.ok||!policy(env,Date.now()).approved)throw Error('Delivery unavailable');
   const board=validateBoard(await r.json(),Date.now());
   if(!board||board.fx!==null)throw Error('Invalid snapshot');
   return board;
  }};
  const response=await createCrossOriginBoardHandler({service,enabled:p.approved,distributionApproved:p.approved})(req);
  // Durable cache remains shared; do not let an intermediary serve past approval expiry.
  const headers=new Headers(response.headers);headers.set('Cache-Control','no-store');
  return new Response(response.body,{status:response.status,headers});
 },
 async scheduled(event,env){
  const now=Date.now(),p=policy(env,now);
  if(!p.approved||!p.refreshEnabled||event?.cron!=='*/5 * * * *'||!Number.isSafeInteger(event.scheduledTime)||event.scheduledTime>now||now-event.scheduledTime>=60000||event.scheduledTime%300000!==0)return;
  // Only this internal invocation can refresh, never a public HTTP request.
  const r=await stub(env).fetch(INTERNAL+'/refresh',{method:'POST'});
  if(!r.ok)throw Error('Delivery refresh unavailable');
 }
};

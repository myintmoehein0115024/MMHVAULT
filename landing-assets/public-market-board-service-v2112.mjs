// Undeployed public display service. No automatic scheduling or calls on import.
// Require explicit entitlement/display approval and a genuinely durable atomic store.
// Never route a visitor request to a refresh; FX disabled until a source is cleared.
import {normalizeCrypto,normalizeGold,validateBoard} from './public-market-board-v2112.mjs';
export const PERIOD=Object.freeze({crypto:300000,gold:600000});
const URLS=Object.freeze({crypto:'https://coinxview.com/api/v1/coins?symbols=BTC,ETH,BNB,SOL,XRP,DOGE',gold:'https://api.gold-api.com/price/XAU'});
const kinds=['crypto','gold'],MAX_BYTES=131072;
const blank=()=>({version:1,seq:0,crypto:{nextAt:0,ticket:0,quote:null},gold:{nextAt:0,ticket:0,quote:null}});
function stateOf(raw){
 if(raw===undefined)return blank();
 if(!raw||raw.version!==1||!Number.isSafeInteger(raw.seq)||raw.seq<0||!kinds.every(k=>{const s=raw[k];return s&&Number.isSafeInteger(s.nextAt)&&s.nextAt>=0&&Number.isSafeInteger(s.ticket)&&s.ticket>=0&&s.ticket<=raw.seq&&Object.hasOwn(s,'quote')}))throw Error('Invalid board state');
 return raw;
}
export async function loadBoardSource(kind,fetcher,clock=Date.now){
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
export function createBoardService({store,load,clock=Date.now,policy={}}={}){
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
export async function readOnlyBoardResponse(request,service){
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
export function createCrossOriginBoardHandler({service,enabled=false,distributionApproved=false}={}){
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
export function createBudgetedBoardReader({service,store,dailyLimit=0,clock=Date.now}={}){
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

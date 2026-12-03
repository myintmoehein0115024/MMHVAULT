// PREVIEW ONLY — DO NOT DEPLOY. Synthetic data only. Approved parent 2330f8b25633e04fc95467a4f2e413763206f76f

// Exact source public-market-v2112.mjs, blob 5dd5d3f32e272ece313a42e6b576e33cc2a74557; imports/exports wrapped for dashboard single-file preview.
const source=(()=>{

// Isolated candidate, not wired into production or APP accounting.
// Public reference data only. Never import member storage, authentication or manual FX.
const FX_CODES=Object.freeze(['THB','CNY','SGD','JPY','MYR','EUR','GBP']);
const ENDPOINTS=Object.freeze({fx:'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml',gold:'https://api.gold-api.com/price/XAU'});
const SOURCE=Object.freeze({fx:'ECB statistics (calculated USD cross-rates)',gold:'Gold API'});
const DAY=86400000, FX_MAX=4*DAY, GOLD_MAX=900000;
const positive=v=>typeof v==='number'&&Number.isFinite(v)&&v>0&&v<1e12;
const dateMs=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(Date.parse(s)).toISOString().slice(0,10)===s?Date.parse(s):NaN;
const exact=(o,keys)=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
function normalizeEcb(xml,now){
 if(typeof xml!=='string'||xml.length>65536||/<!DOCTYPE|<!ENTITY/i.test(xml))return null;
 const dates=[...xml.matchAll(/<Cube\s+time=['"](\d{4}-\d{2}-\d{2})['"]\s*>/g)];
 if(dates.length!==1)return null;
 const date=dates[0][1],at=dateMs(date);
 if(!Number.isFinite(at)||at>now||now-at>=FX_MAX)return null;
 const rates={EUR:1},seen=new Set();
 for(const m of xml.matchAll(/<Cube\s+currency=['"]([A-Z]{3})['"]\s+rate=['"](\d+(?:\.\d+)?)['"]\s*\/>/g)){
  if(seen.has(m[1]))return null;seen.add(m[1]);
  const v=Number(m[2]);if(!positive(v))return null;
  if(m[1]==='USD'||FX_CODES.includes(m[1]))rates[m[1]]=v;
 }
 if(!positive(rates.USD)||FX_CODES.some(code=>!positive(rates[code])))return null;
 const quotes=Object.fromEntries(FX_CODES.map(code=>[code,rates[code]/rates.USD]));
 return Object.values(quotes).every(positive)?{source:SOURCE.fx,date,base:'USD',quotes}:null;
}
function normalizeGold(raw,now){
 if(raw?.symbol!=='XAU'||!positive(raw.price)||typeof raw.updatedAt!=='string'||!/(?:Z|\+00:00)$/.test(raw.updatedAt))return null;
 const at=Date.parse(raw.updatedAt);
 if(!Number.isSafeInteger(at)||at<=0||at>now||now-at>=GOLD_MAX)return null;
 return {source:SOURCE.gold,symbol:'XAU',unit:'USD/troy oz',at,price:raw.price};
}
function validateSnapshot(raw,now){
 if(!Number.isSafeInteger(now)||!exact(raw,['version','fetchedAt','fx','gold'])||raw.version!==1||!Number.isSafeInteger(raw.fetchedAt)||raw.fetchedAt<=0||raw.fetchedAt>now)return null;
 let fx=null,gold=null;
 if(exact(raw.fx,['source','date','base','quotes'])&&raw.fx.source===SOURCE.fx&&raw.fx.base==='USD'&&exact(raw.fx.quotes,FX_CODES)){
  const at=dateMs(raw.fx.date);
  if(Number.isFinite(at)&&at<=raw.fetchedAt&&now-at<FX_MAX&&FX_CODES.every(code=>positive(raw.fx.quotes[code])))fx={source:SOURCE.fx,date:raw.fx.date,base:'USD',quotes:Object.fromEntries(FX_CODES.map(code=>[code,raw.fx.quotes[code]]))};
 }
 if(exact(raw.gold,['source','symbol','unit','at','price'])&&raw.gold.source===SOURCE.gold&&raw.gold.symbol==='XAU'&&raw.gold.unit==='USD/troy oz'&&Number.isSafeInteger(raw.gold.at)&&raw.gold.at>0&&raw.gold.at<=raw.fetchedAt&&now-raw.gold.at<GOLD_MAX&&positive(raw.gold.price))gold={...raw.gold};
 return {version:1,fetchedAt:raw.fetchedAt,fx,gold};
}
function viewMarket(raw,now){
 const s=validateSnapshot(raw,now);
 const g=s?.gold?.price??null;
 return {fx:Object.fromEntries(FX_CODES.map(code=>[code,s?.fx?.quotes[code]??null])),fxDate:s?.fx?.date??null,gold:g,goldAt:s?.gold?.at??null,weights:g===null?[null,null,null]:[g/31.1034768,g,g*16.329325/31.1034768]};
}
// Fetch is dependency-injected. No calls occur during import. No credentials or redirects.
async function boundedRead(fetcher,url,mime){
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),8000);
 try{
  const r=await fetcher(url,{method:'GET',credentials:'omit',redirect:'error',signal:ctrl.signal});
  if(!r.ok||!mime.test(r.headers.get('content-type')||'')||!r.body?.getReader)return null;
  const reader=r.body.getReader(),parts=[];let bytes=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>65536)return null;parts.push(value)}}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
  const all=new Uint8Array(bytes);let i=0;for(const p of parts){all.set(p,i);i+=p.byteLength}
  return new TextDecoder('utf-8',{fatal:true}).decode(all);
 }catch{return null}finally{clearTimeout(timer)}
}
// Process-local single flight and independent request budgets. A future server deployment
// must use ONE designated updater with a durable shared store; this alone is not global caching.
function createPublicMarketUpdater({fetcher,clock=Date.now}={}){
 if(typeof fetcher!=='function')throw new TypeError('explicit fetch adapter required');
 let state={version:1,fetchedAt:1,fx:null,gold:null},flight=null,lastFx=-Infinity,lastGold=-Infinity;
 async function update(){
  if(flight)return flight;
  const now=clock();
  if(!Number.isSafeInteger(now)||now<=0)throw Error('invalid clock');
  const dueFx=now-lastFx>=3600000,dueGold=now-lastGold>=120000;
  if(!dueFx&&!dueGold)return validateSnapshot(state,now);
  if(dueFx)lastFx=now;if(dueGold)lastGold=now;
  flight=(async()=>{
   const [fxText,goldText]=await Promise.all([dueFx?boundedRead(fetcher,ENDPOINTS.fx,/^(?:application|text)\/(?:xml|[^;]+\+xml)\b/i):null,dueGold?boundedRead(fetcher,ENDPOINTS.gold,/^application\/json\b/i):null]);
   const at=clock();
   if(dueFx&&fxText){const v=normalizeEcb(fxText,at);if(v)state.fx=v}
   if(dueGold&&goldText){try{const v=normalizeGold(JSON.parse(goldText),at);if(v)state.gold=v}catch{}}
   state.fetchedAt=at;state=validateSnapshot(state,at)||{version:1,fetchedAt:at,fx:null,gold:null};
   return validateSnapshot(state,at);
  })();
  try{return await flight}finally{flight=null}
 }
 return {update,read:()=>validateSnapshot(state,clock())};
}

async function fetchPublicSource(name,fetcher,clock=Date.now){
 if(name!=='fx'&&name!=='gold')throw new TypeError('unapproved public source');
 const text=await boundedRead(fetcher,ENDPOINTS[name],name==='fx'?/^(?:application|text)\/(?:xml|[^;]+\+xml)\b/i:/^application\/json\b/i);
 if(!text)return null;
 try{return name==='fx'?normalizeEcb(text,clock()):normalizeGold(JSON.parse(text),clock())}catch{return null}
}

return {FX_CODES,ENDPOINTS,SOURCE,normalizeEcb,normalizeGold,validateSnapshot,viewMarket,createPublicMarketUpdater,fetchPublicSource};
})();

// Exact source public-market-v2112-cache.mjs, blob ee9f449d4be8182006b5e68f30cb0bf12fb6f630; imports/exports wrapped for dashboard single-file preview.
const cache=(()=>{
const {validateSnapshot,fetchPublicSource}=source;
// Unbound draft; no Worker creation, scheduled jobs or network on import.

const PERIOD=Object.freeze({fx:3600000,gold:300000});
const KEY='public-market-v2112-state', GOLD_KEY='public-market-v2112-gold-only-state', kinds=['fx','gold'];
const GOLD_ONLY_PERIOD=600000;
const empty=()=>({version:1,seq:0,fx:{nextAt:0,ticket:0,quote:null},gold:{nextAt:0,ticket:0,quote:null}});
function stateOf(raw){
 if(raw===undefined)return empty();
 if(!raw||raw.version!==1||!Number.isSafeInteger(raw.seq)||raw.seq<0||!kinds.every(k=>raw[k]&&Number.isSafeInteger(raw[k].nextAt)&&raw[k].nextAt>=0&&Number.isSafeInteger(raw[k].ticket)&&raw[k].ticket>=0&&raw[k].ticket<=raw.seq&&Object.hasOwn(raw[k],'quote')))throw Error('invalid durable state');
 return raw;
}
function durableStorageAdapter(storage,{goldOnly=false}={}){
 if(typeof goldOnly!=='boolean')throw TypeError('explicit boolean storage policy');const key=goldOnly?GOLD_KEY:KEY;
 if(typeof storage?.transactionSync!=='function'||typeof storage?.kv?.get!=='function'||typeof storage?.kv?.put!=='function'||typeof storage?.sync!=='function')throw TypeError('SQLite durable storage required');
 return {read:()=>storage.kv.get(key),mutate:fn=>storage.transactionSync(()=>{const r=fn(storage.kv.get(key));if(r.write)storage.kv.put(key,r.state);return r.value}),flush:()=>storage.sync()};
}
function createDurablePublicMarket({store,fetcher,clock=Date.now,dailyFxOnly=false,goldOnly=false}={}){
 if(typeof dailyFxOnly!=='boolean'||typeof goldOnly!=='boolean'||dailyFxOnly&&goldOnly)throw TypeError('invalid source policy');
 if(typeof store?.read!=='function'||typeof store?.mutate!=='function'||typeof store?.flush!=='function'||typeof fetcher!=='function')throw TypeError('explicit adapters required');
 const now=()=>{const n=clock();if(!Number.isSafeInteger(n)||n<=0||n>Number.MAX_SAFE_INTEGER-3600000)throw Error('invalid clock');return n};
 async function read(){const t=now(),s=stateOf(await store.read());return validateSnapshot({version:1,fetchedAt:t,fx:goldOnly?null:s.fx.quote,gold:dailyFxOnly?null:s.gold.quote},t)}
 async function reserve(){
  const t=now();
  const claims=await store.mutate(raw=>{
   const s=stateOf(raw),due=[];
   const date=new Date(t),dayStart=Math.floor(t/86400000)*86400000;
   if(dailyFxOnly&&(!Number.isFinite(date.getTime())||date.getUTCDay()===0||date.getUTCDay()===6||t-dayStart<(16*60+37)*60000))return {state:s,value:due,write:false};
   for(const name of goldOnly?['gold']:dailyFxOnly?['fx']:kinds){const slot=s[name];if(t<slot.nextAt)continue;if(s.seq===Number.MAX_SAFE_INTEGER)throw Error('ticket overflow');slot.ticket=++s.seq;slot.nextAt=dailyFxOnly?dayStart+86400000:t+(goldOnly?GOLD_ONLY_PERIOD:PERIOD[name]);due.push({name,ticket:slot.ticket})}
   return {state:s,value:due,write:due.length>0};
  });
  if(claims.length)await store.flush(); // confirm durable reservation BEFORE upstream I/O
  return claims;
 }
 async function publish(name,ticket,quote){
  if(!quote)return;
  const t=now(),safe=validateSnapshot({version:1,fetchedAt:t,fx:name==='fx'?quote:null,gold:name==='gold'?quote:null},t)?.[name];
  if(!safe)return;
  await store.mutate(raw=>{
   const s=stateOf(raw),slot=s[name],prev=slot.quote;
   if(slot.ticket!==ticket||(prev&&(name==='fx'?prev.date>safe.date:prev.at>safe.at)))return {state:s,value:false,write:false};
   slot.quote=safe;return {state:s,value:true,write:true};
  });
  await store.flush();
 }
 // Scheduler-only. A visitor request must never invoke refresh.
 async function refresh(){const claims=await reserve();await Promise.all(claims.map(async({name,ticket})=>publish(name,ticket,await fetchPublicSource(name,fetcher,clock))));return read()}
 return {read,refresh};
}
async function servePublicSnapshot(request,reader,clock=Date.now){
 const u=new URL(request.url);
 if(u.pathname!=='/v1/public-market-reference'||u.search||request.method!=='GET')return new Response(null,{status:404,headers:{'Cache-Control':'no-store'}});
 if(request.headers.has('Authorization')||request.headers.has('Cookie'))return new Response(null,{status:400,headers:{'Cache-Control':'no-store'}});
 try{const snapshot=await reader(),safe=validateSnapshot(snapshot,clock());if(!safe)throw Error('invalid snapshot');return Response.json(safe,{headers:{'Cache-Control':'public, max-age=30, s-maxage=30','X-Content-Type-Options':'nosniff'}})}
 catch{return new Response(null,{status:503,headers:{'Cache-Control':'no-store'}})}
}

return {PERIOD,GOLD_ONLY_PERIOD,durableStorageAdapter,createDurablePublicMarket,servePublicSnapshot};
})();

// Exact source public-market-v2112-static-fx.mjs, blob b956f8e2c92231412af0487eee85afe6147f94f7; imports/exports wrapped for dashboard single-file preview.
const staticFX=(()=>{
const {normalizeEcb,validateSnapshot,FX_CODES}=source;
// Offline reference export only. No scheduler, filesystem writes, provider calls or credentials.
// A static daily FX file can serve both clients without a Cloudflare route.
// Never represent this fallback as a live gold feed or include member-specific rates.

const STATIC_FX_PATH='/landing-assets/public-market-reference.json';
const MAX=16384;
const exact=(o,keys)=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
function readStaticFx(raw,now){
 if(!exact(raw,['version','fetchedAt','fx','gold'])||raw.gold!==null||!exact(raw.fx,['source','date','base','quotes'])||!exact(raw.fx.quotes,FX_CODES))return null;
 const valid=validateSnapshot(raw,now);return valid?.fx?valid:null;
}
function exportStaticFx(xml,now,previous=null){
 if(!Number.isSafeInteger(now)||now<=0)throw Error('invalid clock');
 // Validate the prior file at its original timestamp so an expired but authentic file
 // can be replaced after a holiday/outage, without accepting future or malformed state.
 const old=previous===null?null:(Number.isSafeInteger(previous?.fetchedAt)&&previous.fetchedAt<=now?readStaticFx(previous,previous.fetchedAt):null);
 if(previous!==null&&!old)throw Error('invalid previous snapshot; explicit review required');
 const fx=normalizeEcb(xml,now);
 if(!fx)throw Error('invalid or expired ECB reference');
 if(old&&(fx.date<old.fx.date||now<old.fetchedAt))throw Error('snapshot regression');
 if(old&&fx.date===old.fx.date&&FX_CODES.every(k=>old.fx.quotes[k]===fx.quotes[k]))return {changed:false,snapshot:old,text:JSON.stringify(old)+'\n'};
 const snapshot=readStaticFx({version:1,fetchedAt:now,fx,gold:null},now);
 if(!snapshot)throw Error('invalid export');
 const text=JSON.stringify(snapshot)+'\n';if(text.length>MAX)throw Error('export too large');
 return {changed:true,snapshot,text};
}
function parseStaticFx(text,now){
 if(typeof text!=='string'||text.length>MAX)return null;
 try{return readStaticFx(JSON.parse(text),now)}catch{return null}
}

// Shared pure reader for both public clients; never merges into account/manual FX state.
// Prefer the newest source date; a valid primary wins over a static file on equal dates.
function mergePublicReference(previous,primary,fallback,now){
 const old=validateSnapshot(previous,now),live=validateSnapshot(primary,now),file=readStaticFx(fallback,now);
 let fx=null,gold=null;
 for(const candidate of [old,file,live]){
  if(candidate?.fx&&(!fx||candidate.fx.date>fx.date||(candidate.fx.date===fx.date&&candidate.fetchedAt>=fx.fetchedAt)))fx={...candidate.fx,fetchedAt:candidate.fetchedAt};
  if(candidate?.gold&&(!gold||candidate.gold.at>=gold.at))gold=candidate.gold;
 }
 if(live?.fx&&fx&&live.fx.date===fx.date&&(!old?.fx||old.fx.date!==fx.date||live.fetchedAt>=old.fetchedAt))fx={...live.fx,fetchedAt:live.fetchedAt};
 const latest=Math.max(0,...[old,live,file].filter(Boolean).map(x=>x.fetchedAt));
 if(!latest)return null;
 const publicFx=fx?{source:fx.source,date:fx.date,base:fx.base,quotes:fx.quotes}:null;
 return validateSnapshot({version:1,fetchedAt:latest,fx:publicFx,gold},now);
}

return {STATIC_FX_PATH,readStaticFx,exportStaticFx,parseStaticFx,mergePublicReference};
})();

// Exact source public-market-v2112-shared-reader.mjs, blob e72c5cf299eee543bee91aba39f81771d6861900; imports/exports wrapped for dashboard single-file preview.
const shared=(()=>{
const {FX_CODES,validateSnapshot,viewMarket}=source;
const {STATIC_FX_PATH,readStaticFx,mergePublicReference}=staticFX;
// Public read-only consumer shared by Landing and future Market reference display.
// The GitHub raw transport is intentionally disabled by default; no direct provider,
// account storage, saved rates, token, financial valuation, or auth dependencies.


const PATH='/v1/public-market-reference',RAW='https://raw.githubusercontent.com/myintmoehein0115024/MMHVAULT/personal-market-data-v2112/reference-state.json';
const INTERVAL=300000,MAX_BYTES=16384;
const exact=(o,keys)=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
function readBranchReference(raw,now){
 if(!exact(raw,['version','day','snapshot'])||raw.version!==1||typeof raw.day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(raw.day)||!Number.isFinite(Date.parse(raw.day))||new Date(Date.parse(raw.day)).toISOString().slice(0,10)!==raw.day||raw.day>new Date(now).toISOString().slice(0,10))return null;
 const snapshot=readStaticFx(raw.snapshot,now);
 return snapshot&&snapshot.fx.date<=raw.day&&new Date(snapshot.fetchedAt).toISOString().slice(0,10)<=raw.day?snapshot:null;
}
async function readBounded(response,mime){
 if(!response.ok||!mime.test(response.headers.get('content-type')||'')||!response.body?.getReader)return null;
 const reader=response.body.getReader(),parts=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_BYTES)return null;parts.push(value)}}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
 const bytes=new Uint8Array(size);let n=0;for(const p of parts){bytes.set(p,n);n+=p.byteLength}
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
}
function createSharedReferenceReader({fetcher,clock=Date.now,allowBranch=false,goldOnly=false}={}){
 if(typeof goldOnly!=='boolean'||goldOnly&&allowBranch!==false)throw TypeError('invalid gold-only policy');
 if(typeof fetcher!=='function')throw TypeError('explicit fetch adapter required');
 let snapshot=null,flight=null,lastAttempt=-Infinity;
 const read=()=>validateSnapshot(snapshot,clock());
 function refresh(){
  if(flight)return flight;
  const now=clock();if(!Number.isSafeInteger(now)||now<=0)throw Error('invalid clock');
  if(now-lastAttempt<INTERVAL)return Promise.resolve(read());
  lastAttempt=now;
  const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),8000);
  const load=async(path,raw=false)=>{
   if(ctl.signal.aborted)return null;
   try{return await readBounded(await fetcher(path,{method:'GET',credentials:'omit',redirect:'error',cache:raw?'default':'no-store',...(raw?{mode:'cors',referrerPolicy:'no-referrer'}:{}),signal:ctl.signal}),raw?/^text\/plain\b/i:/^application\/json\b/i)}catch{return null}
  };
  flight=(async()=>{
   const raw=await load(PATH);
   if(goldOnly){const next=raw?.fx===null?validateSnapshot(raw,clock()):null;snapshot=mergePublicReference(snapshot,next,null,clock());return read()}
   const next=validateSnapshot(raw,clock());
   let fallback=!next?.fx?readStaticFx(await load(STATIC_FX_PATH),clock()):null;
   if(allowBranch===true&&!next?.fx&&!fallback)fallback=readBranchReference(await load(RAW,true),clock());
   snapshot=mergePublicReference(snapshot,next,fallback,clock());
   return read();
  })().finally(()=>{clearTimeout(timer);flight=null});
  return flight;
 }
 return Object.freeze({read,refresh});
}
// Separate reference-only Market view: never adapt into the production valuation cache.
function marketReferenceView(snapshot,now,base='USD'){
 const v=viewMarket(snapshot,now),rates={USD:1,...v.fx};
 const anchor=Object.hasOwn(rates,base)?rates[base]:null;
 const quotes=Object.fromEntries(FX_CODES.map(code=>[code,Number.isFinite(anchor)&&anchor>0&&Number.isFinite(rates[code])?rates[code]/anchor:null]));
 return {source:v.fxDate?'ECB statistics (calculated USD cross-rates)':null,date:v.fxDate,base,quotes};
}

// Public Market display shape only; no account, saved rate or valuation writes.
function marketGoldReferenceView(snapshot,now){const safe=snapshot?.fx===null?validateSnapshot(snapshot,now):null,v=viewMarket(safe,now),g=safe?.gold;return {quote:g?{price:g.price,time:g.at,source:g.source,unit:g.unit,stale:false}:null,weights:v.weights}}

// Disabled-by-default transport adapter for the existing App XAU producer.
// Pure quote conversion only: the App retains its existing personal FX and valuation logic.
function createAppGoldSpotReader({enabled=false,fetcher,clock=Date.now}={}){
 if(typeof enabled!=='boolean')throw TypeError('explicit release switch required');
 const reader=enabled?createSharedReferenceReader({fetcher,clock,goldOnly:true}):null;
 return Object.freeze({enabled,async read(){if(!reader)throw Error('shared gold disabled');const v=marketGoldReferenceView(await reader.refresh(),clock()),q=v.quote;if(!q)throw Error('shared gold unavailable');return {symbol:'XAU',currency:'USD',price:q.price,updatedAt:new Date(q.time).toISOString()}}});
}

return {readBranchReference,createSharedReferenceReader,marketReferenceView,marketGoldReferenceView,createAppGoldSpotReader};
})();

const QA_PATH='/__mmh-gold-qa-2330f8b';
const QA_ORIGIN='https://internal.market.invalid';
const TAG='2330f8b';
const closed=e=>['MARKET_PUBLIC_ENABLED','MARKET_REFRESH_ENABLED','MARKET_CRON_TEST_ENABLED'].every(k=>e[k]==='0');
const json=(v,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const fail=(stage,status=503)=>json({pass:false,stage,tag:TAG,syntheticOnly:true},status);
export class PublicMarketSnapshot {
 constructor(ctx,env){this.storage=ctx.storage;this.env=env;}
 async fetch(req){
  const u=new URL(req.url),run=req.headers.get('X-MMH-QA-Run')||'';
  if(!closed(this.env)||req.method!=='POST'||u.origin!==QA_ORIGIN||u.pathname!==QA_PATH||u.search||!/^([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i.test(run))return fail('rejected',404);
  const key='mmh-preview-gold-qa:'+run, s=this.storage;
  if(typeof s?.kv?.delete!=='function'||typeof s?.kv?.get!=='function'||typeof s?.kv?.put!=='function'||typeof s?.transactionSync!=='function'||typeof s?.sync!=='function')return fail('sqlite-kv-unavailable');
  if(s.kv.get(key)!==undefined)return fail('test-key-exists',409);
  let stage='setup',writes=0,result=null;
  const ensure=(v)=>{if(!v)throw Error(stage)};
  const mapped={kv:{get:k=>{ensure(k==='public-market-v2112-gold-only-state');return s.kv.get(key)},put:(k,v)=>{ensure(k==='public-market-v2112-gold-only-state');s.kv.put(key,v);writes++}},transactionSync:fn=>s.transactionSync(fn),sync:()=>s.sync()};
  try{
   let t=Date.now(),mockCalls=0,consumerReads=0,blocked=0;
   const clock=()=>t;
   const store=cache.durableStorageAdapter(mapped,{goldOnly:true});
   const mock=async(url,opts)=>{
    if(url!==source.ENDPOINTS.gold||opts.credentials!=='omit'||opts.method!=='GET'||mockCalls!==0){blocked++;throw Error('unexpected provider attempt')}
    mockCalls++;
    return Response.json({symbol:'XAU',price:2000,updatedAt:new Date(t-1000).toISOString()});
   };
   const make=()=>cache.createDurablePublicMarket({store,fetcher:mock,clock,goldOnly:true});
   stage='empty';ensure((await make().read()).gold===null);
   stage='concurrency';await Promise.all(Array.from({length:8},()=>make().refresh()));ensure(mockCalls===1&&blocked===0);
   stage='durable-read';const saved=await make().read();ensure(saved.gold?.price===2000&&saved.fx===null&&s.kv.get(key)!==undefined);
   stage='cooldown';await make().refresh();ensure(mockCalls===1&&blocked===0);
   const adapter=async(path,opts)=>{
    ensure(path==='/v1/public-market-reference'&&opts.method==='GET'&&opts.credentials==='omit');
    consumerReads++;
    return cache.servePublicSnapshot(new Request('https://qa.invalid'+path),()=>make().read(),clock);
   };
   stage='consumer-parity';
   const landing=shared.createSharedReferenceReader({fetcher:adapter,clock,goldOnly:true});
   const app=shared.createAppGoldSpotReader({enabled:true,fetcher:adapter,clock});
   const [snap,quote]=await Promise.all([landing.refresh(),app.read()]);
   const view=shared.marketGoldReferenceView(snap,t);
   ensure(consumerReads===2&&view.quote?.price===quote.price&&new Date(view.quote.time).toISOString()===quote.updatedAt&&Math.abs(view.weights[0]*31.1034768-quote.price)<1e-8&&Math.abs(view.weights[2]/16.329325-view.weights[0])<1e-8);
   stage='expiry';t+=900000;ensure((await make().read()).gold===null);ensure(landing.read().gold===null);
   result={pass:true,tag:TAG,syntheticOnly:true,mockProviderCalls:mockCalls,concurrentRefreshes:8,consumerReads,cache:true,parity:true,expiry:true,actualSQLite:true,storageWrites:writes,realProviderCalls:0};
  }catch(_e){result={pass:false,stage,tag:TAG,syntheticOnly:true,realProviderCalls:0}}
  try{if(writes||s.kv.get(key)!==undefined){s.kv.delete(key);await s.sync()}if(s.kv.get(key)!==undefined)throw Error('cleanup');}
  catch{return fail('cleanup-failed')}
  return json({...result,cleanup:true},result.pass?200:503);
 }
}
export default {async fetch(req,env){
 const u=new URL(req.url);
 if(!closed(env)||req.method!=='POST'||u.pathname!==QA_PATH||u.search||req.headers.get('X-MMH-QA')!==TAG||!env.PUBLIC_MARKET)return fail('closed-or-invalid-request',404);
 const run=crypto.randomUUID();
 try{
  const object=env.PUBLIC_MARKET.get(env.PUBLIC_MARKET.idFromName('preview-gold-qa-'+run));
  const res=await object.fetch(QA_ORIGIN+QA_PATH,{method:'POST',headers:{'X-MMH-QA-Run':run}});
  const v=await res.json().catch(()=>null);
  if(!v||v.tag!==TAG||v.syntheticOnly!==true)return fail('preview-object-code-not-active');
  return json(v,res.status);
 }catch{return fail('preview-binding-unavailable')}
}};
// No scheduled handler, no actual provider fetch, no credentials, no production data.

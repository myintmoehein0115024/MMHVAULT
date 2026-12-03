// Public read-only consumer shared by Landing and future Market reference display.
// The GitHub raw transport is intentionally disabled by default; no direct provider,
// account storage, saved rates, token, financial valuation, or auth dependencies.
import {FX_CODES,validateSnapshot,viewMarket} from './public-market-v2112.mjs';
import {STATIC_FX_PATH,readStaticFx,mergePublicReference} from './public-market-v2112-static-fx.mjs';
const PATH='/v1/public-market-reference',RAW='https://raw.githubusercontent.com/myintmoehein0115024/MMHVAULT/personal-market-data-v2112/reference-state.json';
const INTERVAL=300000,MAX_BYTES=16384;
const exact=(o,keys)=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
export function readBranchReference(raw,now){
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
export function createSharedReferenceReader({fetcher,clock=Date.now,allowBranch=false,goldOnly=false}={}){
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
export function marketReferenceView(snapshot,now,base='USD'){
 const v=viewMarket(snapshot,now),rates={USD:1,...v.fx};
 const anchor=Object.hasOwn(rates,base)?rates[base]:null;
 const quotes=Object.fromEntries(FX_CODES.map(code=>[code,Number.isFinite(anchor)&&anchor>0&&Number.isFinite(rates[code])?rates[code]/anchor:null]));
 return {source:v.fxDate?'ECB statistics (calculated USD cross-rates)':null,date:v.fxDate,base,quotes};
}

// Public Market display shape only; no account, saved rate or valuation writes.
export function marketGoldReferenceView(snapshot,now){const safe=snapshot?.fx===null?validateSnapshot(snapshot,now):null,v=viewMarket(safe,now),g=safe?.gold;return {quote:g?{price:g.price,time:g.at,source:g.source,unit:g.unit,stale:false}:null,weights:v.weights}}

// Disabled-by-default transport adapter for the existing App XAU producer.
// Pure quote conversion only: the App retains its existing personal FX and valuation logic.
export function createAppGoldSpotReader({enabled=false,fetcher,clock=Date.now}={}){
 if(typeof enabled!=='boolean')throw TypeError('explicit release switch required');
 const reader=enabled?createSharedReferenceReader({fetcher,clock,goldOnly:true}):null;
 return Object.freeze({enabled,async read(){if(!reader)throw Error('shared gold disabled');const v=marketGoldReferenceView(await reader.refresh(),clock()),q=v.quote;if(!q)throw Error('shared gold unavailable');return {symbol:'XAU',currency:'USD',price:q.price,updatedAt:new Date(q.time).toISOString()}}});
}

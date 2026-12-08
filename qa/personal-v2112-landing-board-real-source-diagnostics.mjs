// QA-only bounded source diagnostics. No request on import; no raw response logging.
import {COINS,MAX_AGE,normalizeCrypto,normalizeGold} from '../landing-assets/public-market-board-v2112.mjs';
const URLS=Object.freeze({crypto:'https://coinxview.com/api/v1/coins?symbols=BTC,ETH,BNB,SOL,XRP,DOGE',gold:'https://api.gold-api.com/price/XAU'});
const MAX_BYTES=131072;
const allowed=new Set(['not-attempted','transport','timeout','http-429','http-4xx','http-5xx','http-other','redirect-blocked','content-type','body-missing','body-too-large','body-read','utf8','json','clock','timestamp-format','timestamp-future','timestamp-stale','schema','symbol-count','price-invalid','asset-flags','valid','cache-validation']);
export const safeSourceStage=v=>allowed.has(v)?v:'not-attempted';
const positive=v=>typeof v==='number'&&Number.isFinite(v)&&v>0&&v<1e12;
function timestampStage(at,now,age){
 if(!Number.isSafeInteger(now)||now<=0)return 'clock';
 if(!Number.isSafeInteger(at)||at<=0)return 'timestamp-format';
 if(at>now)return 'timestamp-future';
 if(now-at>=age)return 'timestamp-stale';
 return null;
}
function explain(kind,raw,now){
 if(kind==='crypto'){
  const time=timestampStage(raw?.updated,now,MAX_AGE.crypto);if(time)return time;
  if(!Array.isArray(raw?.data)||raw.data.length>50)return 'schema';
  for(const c of COINS){const rows=raw.data.filter(r=>r?.symbol===c);if(rows.length!==1)return 'symbol-count';const row=rows[0];if(!positive(row.price_usd))return 'price-invalid';if(row.wrapped!==false||row.stablecoin!==false)return 'asset-flags'}
 }else{
  if(raw?.symbol!=='XAU')return 'schema';
  if(!positive(raw.price))return 'price-invalid';
  if(typeof raw.updatedAt!=='string'||!/(?:Z|\+00:00)$/.test(raw.updatedAt))return 'timestamp-format';
  const time=timestampStage(Date.parse(raw.updatedAt),now,MAX_AGE.gold);if(time)return time;
 }
 return 'schema';
}
export async function diagnoseSource(kind,fetcher,clock=Date.now){
 if(!Object.hasOwn(URLS,kind)||typeof fetcher!=='function')throw Error('Source disabled');
 const fail=stage=>({stage,quote:null});
 const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),8000);
 let phase='transport';
 try{
  const r=await fetcher(URLS[kind],{method:'GET',credentials:'omit',redirect:'manual',cache:'no-store',headers:{accept:'application/json'},signal:ctl.signal});
  // Older Workers compatibility dates reject redirect:error before network I/O.
  // Manual mode never follows Location; reject every redirect without a second GET.
  if([301,302,303,307,308].includes(r.status))return fail('redirect-blocked');
  if(!r.ok)return fail(r.status===429?'http-429':r.status>=400&&r.status<500?'http-4xx':r.status>=500&&r.status<600?'http-5xx':'http-other');
  if(!/^application\/json\b/i.test(r.headers.get('content-type')||''))return fail('content-type');
  if(!r.body?.getReader)return fail('body-missing');
  phase='body-read';const reader=r.body.getReader(),parts=[];let length=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>MAX_BYTES)return fail('body-too-large');parts.push(value)}}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
  const data=new Uint8Array(length);let pos=0;for(const chunk of parts){data.set(chunk,pos);pos+=chunk.byteLength}
  phase='utf8';const decoded=new TextDecoder('utf-8',{fatal:true}).decode(data);
  phase='json';const raw=JSON.parse(decoded);
  phase='schema';const now=clock(),quote=(kind==='crypto'?normalizeCrypto:normalizeGold)(raw,now);
  return quote?{stage:'valid',quote}:fail(explain(kind,raw,now));
 }catch{return fail(ctl.signal.aborted?'timeout':phase)}finally{clearTimeout(timer)}
}

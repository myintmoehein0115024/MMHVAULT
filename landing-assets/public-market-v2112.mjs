// Isolated candidate, not wired into production or APP accounting.
// Public reference data only. Never import member storage, authentication or manual FX.
export const FX_CODES=Object.freeze(['THB','CNY','SGD','JPY','MYR','EUR','GBP']);
export const ENDPOINTS=Object.freeze({fx:'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml',gold:'https://api.gold-api.com/price/XAU'});
export const SOURCE=Object.freeze({fx:'ECB statistics (calculated USD cross-rates)',gold:'Gold API'});
const DAY=86400000, FX_MAX=4*DAY, GOLD_MAX=900000;
const positive=v=>typeof v==='number'&&Number.isFinite(v)&&v>0&&v<1e12;
const dateMs=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(Date.parse(s)).toISOString().slice(0,10)===s?Date.parse(s):NaN;
const exact=(o,keys)=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
export function normalizeEcb(xml,now){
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
export function normalizeGold(raw,now){
 if(raw?.symbol!=='XAU'||!positive(raw.price)||typeof raw.updatedAt!=='string'||!/(?:Z|\+00:00)$/.test(raw.updatedAt))return null;
 const at=Date.parse(raw.updatedAt);
 if(!Number.isSafeInteger(at)||at<=0||at>now||now-at>=GOLD_MAX)return null;
 return {source:SOURCE.gold,symbol:'XAU',unit:'USD/troy oz',at,price:raw.price};
}
export function validateSnapshot(raw,now){
 if(!Number.isSafeInteger(now)||!exact(raw,['version','fetchedAt','fx','gold'])||raw.version!==1||!Number.isSafeInteger(raw.fetchedAt)||raw.fetchedAt<=0||raw.fetchedAt>now)return null;
 let fx=null,gold=null;
 if(exact(raw.fx,['source','date','base','quotes'])&&raw.fx.source===SOURCE.fx&&raw.fx.base==='USD'&&exact(raw.fx.quotes,FX_CODES)){
  const at=dateMs(raw.fx.date);
  if(Number.isFinite(at)&&at<=raw.fetchedAt&&now-at<FX_MAX&&FX_CODES.every(code=>positive(raw.fx.quotes[code])))fx={source:SOURCE.fx,date:raw.fx.date,base:'USD',quotes:Object.fromEntries(FX_CODES.map(code=>[code,raw.fx.quotes[code]]))};
 }
 if(exact(raw.gold,['source','symbol','unit','at','price'])&&raw.gold.source===SOURCE.gold&&raw.gold.symbol==='XAU'&&raw.gold.unit==='USD/troy oz'&&Number.isSafeInteger(raw.gold.at)&&raw.gold.at>0&&raw.gold.at<=raw.fetchedAt&&now-raw.gold.at<GOLD_MAX&&positive(raw.gold.price))gold={...raw.gold};
 return {version:1,fetchedAt:raw.fetchedAt,fx,gold};
}
export function viewMarket(raw,now){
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
export function createPublicMarketUpdater({fetcher,clock=Date.now}={}){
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

export async function fetchPublicSource(name,fetcher,clock=Date.now){
 if(name!=='fx'&&name!=='gold')throw new TypeError('unapproved public source');
 const text=await boundedRead(fetcher,ENDPOINTS[name],name==='fx'?/^(?:application|text)\/(?:xml|[^;]+\+xml)\b/i:/^application\/json\b/i);
 if(!text)return null;
 try{return name==='fx'?normalizeEcb(text,clock()):normalizeGold(JSON.parse(text),clock())}catch{return null}
}

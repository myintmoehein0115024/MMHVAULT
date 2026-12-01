// Offline currency-only persistence adapter. No network, runtime binding or deployment.
// Transaction contract: get/put and transaction(callback) must atomically roll back on throw.
import {recordHistory,selectHistory,SLOT_MS} from './history-core.mjs';
const SOURCE='setlive',KEY='market-fx-history-v1',MAX_CURRENCIES=300;
const time=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(v)?Date.parse(v):NaN;
const positive=v=>typeof v==='number'&&Number.isFinite(v)&&v>0;
const codeOK=v=>typeof v==='string'&&/^[A-Z]{3}$/.test(v)&&v!=='MMK';
function pointsFrom(snapshot,now){
 const fetched=time(snapshot?.fetchedAt),asOf=time(snapshot?.asOf);
 if(snapshot?.version!==1||snapshot.base!=='MMK'||!Number.isSafeInteger(now)||now<=0||!Number.isFinite(fetched)||fetched>now||now-fetched>=SLOT_MS||!Number.isFinite(asOf)||asOf>fetched||!snapshot.quotes||typeof snapshot.quotes!=='object'||Array.isArray(snapshot.quotes))return null;
 const entries=Object.entries(snapshot.quotes);
 if(!entries.length||entries.length>MAX_CURRENCIES)return null;
 const points=[];
 for(const [code,q] of entries){
  const at=time(q?.recordedAt);
  if(!codeOK(code)||!Number.isFinite(at)||at>asOf||!positive(q?.buy)||!positive(q?.sell)||q.sell<q.buy||typeof q.stale!=='boolean')return null;
  if(q.stale||now-at>=SLOT_MS)continue;
  points.push({series:'fx:'+code+':MMK',source:SOURCE,at,buy:q.buy,sell:q.sell,stale:false});
 }
 return {fetched,points};
}
export async function saveCurrencyHistory({store,snapshot,now=Date.now(),allowRetention=false}){
 // A separate, trusted server-side entitlement decision is required.
 if(allowRetention!==true)return {status:'disabled',recorded:0};
 const parsed=pointsFrom(snapshot,now);
 if(!parsed)return {status:'invalid-snapshot',recorded:0};
 if(!parsed.points.length)return {status:'no-fresh-quotes',recorded:0};
 return store.transaction(async tx=>{
  const last=await tx.get(KEY+':last');
  if(last!==undefined&&(!Number.isSafeInteger(last)||last>now))throw new TypeError('invalid saved checkpoint');
  if(last!==undefined&&parsed.fetched<=last)return {status:'already-processed',recorded:0};
  let recorded=0;
  for(const q of parsed.points){
   const key=KEY+':'+q.series;
   const previous=await tx.get(key)??[];
   if(!Array.isArray(previous)||previous.some(p=>p?.series!==q.series||p.source!==SOURCE))throw new TypeError('invalid stored series');
   const result=recordHistory(previous,q,now);
   if(result.status==='conflict')throw new Error('conflicting timestamp');
   if(result.status==='recorded'){await tx.put(key,result.points);recorded++}
  }
  await tx.put(KEY+':last',parsed.fetched);
  return {status:'processed',recorded};
 });
}
export async function readCurrencyHistory({store,code,range,now=Date.now(),allowRetention=false}){
 if(allowRetention!==true)return null;
 if(!codeOK(code))throw new TypeError('invalid currency');
 return store.transaction(async tx=>{
  const series='fx:'+code+':MMK',points=await tx.get(KEY+':'+series)??[];
  if(!Array.isArray(points)||points.some(p=>p?.series!==series||p.source!==SOURCE))throw new TypeError('invalid stored series');
  return {...selectHistory(points,range,now),series,source:SOURCE};
 });
}

// One-shot free public data contract inspection. No credentials, retry, redirect or write.
import {normalizeFx,normalizeCrypto,FX,COINS} from '../landing-assets/public-market-board-v2112.mjs';
const endpoints=[['fx','https://api.exchangerate.fun/latest?base=USD',normalizeFx],['crypto','https://coinxview.com/api/v1/coins?symbols=BTC,ETH,BNB,SOL,XRP,DOGE',normalizeCrypto]];
const results=[];
for(const [kind,url,normalize] of endpoints){
 const result={kind,attempts:1,ok:false};const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),12000);
 try{
  const r=await fetch(url,{method:'GET',credentials:'omit',redirect:'error',cache:'no-store',headers:{accept:'application/json'},signal:ctl.signal});
  result.http=r.status;
  result.contentType=r.headers.get('content-type')?.split(';')[0]||null;
  if(!r.ok||result.contentType!=='application/json')throw Error('HTTP_OR_TYPE');
  const reader=r.body.getReader(),chunks=[];let bytes=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>131072)throw Error('BODY_LIMIT');chunks.push(value)}}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
  const data=JSON.parse(Buffer.concat(chunks).toString('utf8')),now=Date.now();
  result.rootKeys=Object.keys(data).filter(k=>/^[a-zA-Z0-9_]{1,40}$/.test(k)).slice(0,30);
  const normalized=normalize(data,now);
  result.normalized=!!normalized;
  if(kind==='fx'){
   result.baseUSD=data.base==='USD';result.hasTimestamp=Number.isSafeInteger(data.timestamp);
   result.coverage=FX.filter(c=>typeof data.rates?.[c]==='number'&&Number.isFinite(data.rates[c])&&data.rates[c]>0);
   result.sourceExplicit=typeof data.source==='string'||Array.isArray(data.sources);
   result.sourceMentionsECB=/\bECB\b|European Central Bank/i.test(JSON.stringify({source:data.source,sources:data.sources,provider:data.provider,attribution:data.attribution}));
  }else{
   result.hasTimestamp=Number.isSafeInteger(data.updated);
   result.coverage=COINS.filter(c=>Array.isArray(data.data)&&data.data.some(q=>q.symbol===c&&typeof q.price_usd==='number'&&Number.isFinite(q.price_usd)&&q.price_usd>0));
   result.changes=COINS.filter(c=>Array.isArray(data.data)&&data.data.some(q=>q.symbol===c&&typeof q.change_24h==='number'&&Number.isFinite(q.change_24h)));
   result.rowKeys=Array.isArray(data.data)&&data.data.length?Object.keys(data.data[0]).filter(k=>/^[a-zA-Z0-9_]{1,40}$/.test(k)).slice(0,30):[];
  }
  if(normalized){result.updatedUTC=new Date(normalized.at).toISOString();result.ageSeconds=Math.round((now-normalized.at)/1000);result.ok=true;}
 }catch(e){result.error=e?.message==='HTTP_OR_TYPE'||e?.message==='BODY_LIMIT'?e.message:e?.name==='AbortError'?'TIMEOUT':'REQUEST_OR_PARSE_FAILED';}
 finally{clearTimeout(timer)}
 results.push(result);
}
console.log(JSON.stringify({oneShot:true,results}));
if(results.some(r=>!r.ok))process.exitCode=1;

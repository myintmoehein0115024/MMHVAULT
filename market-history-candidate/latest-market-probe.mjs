// One-time market-only diagnostic candidate. Never archive or publicly serve upstream data.
import {normalizeLatestMarketReferences,summarizeLatestMarketReferences} from './latest-market-reference.mjs';
const CLAIM='setlive-aggregate-probe-v2104';
const ENDPOINT='https://setlive.myanmarnode.com/api/v1/market-prices?region=yangon';
const MAX_BYTES=262144;
export async function probeLatestReferenceOnce({store,request,apiKey,authorized=false,now=Date.now(),makeSignal}){
 if(authorized!==true||typeof apiKey!=='string'||!apiKey.trim()||typeof request!=='function'||typeof makeSignal!=='function'||!Number.isSafeInteger(now)||now<=0)return {status:'disabled'};
 const claimed=await store.transaction(async tx=>{
  if(await tx.get(CLAIM)!==undefined)return false;
  await tx.put(CLAIM,{status:'attempted',at:now});return true;
 });
 if(!claimed)return {status:'already-attempted'};
 let result={status:'unavailable'};
 try{
  const res=await request(ENDPOINT,{method:'GET',headers:{'X-API-Key':apiKey,Accept:'application/json'},redirect:'error',signal:makeSignal(10000)});
  if(!res.ok){result={status:res.status===429?'rate-limited':res.status===401||res.status===403?'permission-denied':'upstream-unavailable'};}
  else if(/^application\/json(?:;|$)/i.test(res.headers.get('content-type')||'')&&res.body?.getReader){
   const reader=res.body.getReader(),parts=[];let length=0;
   try{
    for(;;){const chunk=await reader.read();if(chunk.done)break;if(!(chunk.value instanceof Uint8Array))throw Error('invalid chunk');length+=chunk.value.byteLength;if(length>MAX_BYTES)throw Error('too large');parts.push(chunk.value);}
    const bytes=new Uint8Array(length);let i=0;for(const part of parts){bytes.set(part,i);i+=part.byteLength}
    const payload=JSON.parse(new TextDecoder().decode(bytes));
    result=summarizeLatestMarketReferences(normalizeLatestMarketReferences(payload,{now,region:'yangon'}));
   }finally{try{await reader.cancel()}catch{}try{reader.releaseLock()}catch{}}
  }else result={status:'invalid-response'};
 }catch{result={status:'unavailable'}}
 // Persist only non-price metadata, including failed attempts. Do not retry.
 await store.transaction(tx=>tx.put(CLAIM,{...result,at:now}));
 return result;
}

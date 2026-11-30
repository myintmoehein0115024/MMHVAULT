// One-shot informational diagnostic. Never archive or publicly serve upstream data.
import {normalizeLatestMarketReferences,summarizeLatestMarketReferences} from './latest-market-reference.mjs';
const CLAIM='setlive-aggregate-probe-v2104';
const ENDPOINT='https://setlive.myanmarnode.com/api/v1/market-prices?region=yangon';
const MAX_BYTES=262144;
// SQLite storage uses synchronous KV inside a synchronous transaction.
// Fall back only when the synchronous API is absent, never after a failed write.
export async function claimReferenceProbe(store,now){
 if(typeof store?.transactionSync==='function'&&typeof store.kv?.get==='function'&&typeof store.kv?.put==='function'){
  const claimed=store.transactionSync(()=>{if(store.kv.get(CLAIM)!==undefined)return false;store.kv.put(CLAIM,{status:'attempted',at:now});return true});
  if(claimed&&typeof store.sync==='function')await store.sync();
  return claimed;
 }
 return store.transaction(async tx=>{if(await tx.get(CLAIM)!==undefined)return false;await tx.put(CLAIM,{status:'attempted',at:now});return true});
}
async function saveProbeResult(store,result,now){
 const value={...result,at:now};
 if(typeof store?.transactionSync==='function'&&typeof store.kv?.put==='function'){
  store.transactionSync(()=>store.kv.put(CLAIM,value));if(typeof store.sync==='function')await store.sync();
 }else await store.transaction(tx=>tx.put(CLAIM,value));
}
// Read-only diagnostic on the existing one-shot key. No payload, writes or reset.
export async function inspectReferenceClaim(store){
 try{
  const value=typeof store?.kv?.get==='function'?store.kv.get(CLAIM):typeof store?.get==='function'?await store.get(CLAIM):await store.transaction(tx=>tx.get(CLAIM));
  return {status:value===undefined?'storage-check-clear':'storage-check-claimed'};
 }catch{return {status:'storage-check-failed'}}
}
export async function probeLatestReferenceOnce({store,request,apiKey,authorized=false,now=Date.now(),makeSignal}){
 if(authorized!==true||typeof apiKey!=='string'||!apiKey.trim()||typeof request!=='function'||typeof makeSignal!=='function'||!Number.isSafeInteger(now)||now<=0)return {status:'disabled'};
 let claimed;try{claimed=await claimReferenceProbe(store,now)}catch{return {status:'claim-storage-failed'}}
 if(!claimed)return {status:'already-attempted'};
 let result={status:'request-setup-failed'},signal;
 try{signal=makeSignal(10000)}catch{}
 if(signal){
  let res;
  try{res=await request(ENDPOINT,{method:'GET',headers:{'X-API-Key':apiKey,Accept:'application/json'},redirect:'manual',signal})}catch{result={status:'network-failed'}}
  if(res){
   if(res.status>=300&&res.status<=399)result={status:'redirect-blocked'};
   else if(!res.ok)result={status:res.status===429?'rate-limited':res.status===401||res.status===403?'permission-denied':'upstream-unavailable'};
   else if(!/^application\/json(?:;|$)/i.test(res.headers?.get('content-type')||'')||!res.body?.getReader)result={status:'invalid-response'};
   else{
    let reader;
    try{
     reader=res.body.getReader();const parts=[];let length=0;
     for(;;){const chunk=await reader.read();if(chunk.done)break;if(!(chunk.value instanceof Uint8Array))throw Error('invalid chunk');length+=chunk.value.byteLength;if(length>MAX_BYTES)throw Error('too large');parts.push(chunk.value)}
     const bytes=new Uint8Array(length);let i=0;for(const part of parts){bytes.set(part,i);i+=part.byteLength}
     let payload;
     try{payload=JSON.parse(new TextDecoder().decode(bytes))}catch{result={status:'invalid-json'}}
     if(payload!==undefined){try{result=summarizeLatestMarketReferences(normalizeLatestMarketReferences(payload,{now,region:'yangon'}))}catch{result={status:'normalization-failed'}}}
    }catch{result={status:'response-read-failed'}}
    finally{try{await reader?.cancel()}catch{}try{reader?.releaseLock()}catch{}}
   }
  }
 }
 // No retry, even when persistence fails after upstream request.
 try{await saveProbeResult(store,result,now)}catch{return {status:'result-storage-failed'}}
 return result;
}

// Isolated one-shot ECB-only read. Import is inert; no filesystem, publication, gold or credentials.
import {ENDPOINTS,FX_CODES,normalizeEcb,validateSnapshot} from './public-market-v2112.mjs';
import {pathToFileURL} from 'node:url';
export async function probeEcbOnce({fetcher,clock=Date.now,onVerified}={}){
 if(typeof fetcher!=='function')throw TypeError('explicit fetch adapter required');
 const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),8000);
 let bytes=0;
 try{
  const response=await fetcher(ENDPOINTS.fx,{method:'GET',credentials:'omit',redirect:'error',cache:'no-store',signal:ctl.signal});
  if(!response.ok||!/^(?:application|text)\/(?:xml|[^;]+\+xml)\b/i.test(response.headers.get('content-type')||'')||!response.body?.getReader)throw Error('ECB response rejected');
  const reader=response.body.getReader(),chunks=[];
  try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>65536)throw Error('ECB response too large');chunks.push(value)}}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
  const buffer=new Uint8Array(bytes);let offset=0;for(const part of chunks){buffer.set(part,offset);offset+=part.byteLength}
  const xml=new TextDecoder('utf-8',{fatal:true}).decode(buffer),now=clock(),fx=normalizeEcb(xml,now);
  const snapshot=validateSnapshot({version:1,fetchedAt:now,fx,gold:null},now);
  if(!snapshot?.fx)throw Error('ECB schema or date rejected');
  // Independent arithmetic check using the raw EUR-denominated input, not the normalized quote.
  const rates={EUR:1};
  for(const tag of xml.matchAll(/<Cube\b([^<>]*)\/>/g)){
   const currency=tag[1].match(/\bcurrency=['"]([A-Z]{3})['"]/),rate=tag[1].match(/\brate=['"]([0-9.]+)['"]/);
   if(currency&&rate)rates[currency[1]]=Number(rate[1]);
  }
  for(const c of FX_CODES){
   const expected=rates[c]/rates.USD;
   if(!Number.isFinite(expected)||expected<=0||Math.abs(snapshot.fx.quotes[c]-expected)>Math.max(1e-12,expected*1e-12))throw Error('ECB cross-rate mismatch');
  }
  if(onVerified!==undefined){if(typeof onVerified!=='function')throw TypeError('invalid verification callback');await onVerified({xml,now,snapshot})}
  return {attempts:1,sourceDate:snapshot.fx.date,currencies:FX_CODES.length,bytes,verified:true};
 }finally{clearTimeout(timer)}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv.length!==3||process.argv[2]!=='--approved-live')throw Error('explicit approved live invocation required');
 try{console.log('ECB_ONLY_PROBE',JSON.stringify(await probeEcbOnce({fetcher:fetch})))}
 catch(e){console.error('ECB_ONLY_PROBE_FAILED',e.name);process.exitCode=1}
}

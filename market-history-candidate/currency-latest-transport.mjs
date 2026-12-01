// Server-only transport candidate: fixed endpoint, no redirects, retries, or response logs.
import {CURRENCY_ENDPOINT} from './currency-latest-only.mjs';
const ENDPOINT=CURRENCY_ENDPOINT;
const MAX_BYTES=262144;
class CurrencyTransportFailure extends Error{
 constructor(code){super('currency reference transport failed');this.code=code}
}
export function classifyCurrencyFailure(error){return error instanceof CurrencyTransportFailure?error.code:null}
export function createCurrencyTransport({request,apiKey,makeSignal}={}){
 if(typeof request!=='function'||typeof apiKey!=='string'||!apiKey.trim()||typeof makeSignal!=='function')return null;
 return async function fetchMarket(){
  let signal;try{signal=makeSignal(10000);if(!signal)throw Error()}catch{throw new CurrencyTransportFailure('request-init')}
  let res;try{res=await request(ENDPOINT,{method:'GET',headers:{'X-API-Key':apiKey,Accept:'application/json'},redirect:'manual',signal})}catch{throw new CurrencyTransportFailure(signal.aborted?'timeout':'transport')}
  if(!res||!Number.isInteger(res.status))throw new CurrencyTransportFailure('invalid-response');
  if(res.status>=300&&res.status<=399)throw new CurrencyTransportFailure('redirect');
  if(!res.ok)throw new CurrencyTransportFailure(res.status===429?'rate-limit':res.status===401||res.status===403?'permission':'upstream-unavailable');
  if(!/^application\/json(?:;|$)/i.test(res.headers?.get('content-type')||'')||!res.body?.getReader)throw new CurrencyTransportFailure('invalid-response');
  let reader,bytes;
  try{reader=res.body.getReader();const parts=[];let size=0;
   for(;;){const chunk=await reader.read();if(chunk.done)break;if(!(chunk.value instanceof Uint8Array))throw new CurrencyTransportFailure('body');size+=chunk.value.byteLength;if(size>MAX_BYTES)throw new CurrencyTransportFailure('body-limit');parts.push(chunk.value)}
   bytes=new Uint8Array(size);let offset=0;for(const p of parts){bytes.set(p,offset);offset+=p.byteLength}
  }catch(error){throw error instanceof CurrencyTransportFailure?error:new CurrencyTransportFailure('body')}
  finally{try{await reader?.cancel()}catch{}try{reader?.releaseLock()}catch{}}
  try{return JSON.parse(new TextDecoder().decode(bytes))}catch{throw new CurrencyTransportFailure('json')}
 };
}

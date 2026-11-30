// Server-only transport candidate: fixed endpoint, no redirects, retries, or response logs.
const ENDPOINT='https://setlive.myanmarnode.com/api/v1/market-prices?region=yangon';
const MAX_BYTES=262144;
class AggregateTransportFailure extends Error{
 constructor(code){super('market reference transport failed');this.code=code}
}
export function classifyAggregateFailure(error){return error instanceof AggregateTransportFailure?error.code:null}
export function createAggregateTransport({request,apiKey,makeSignal}={}){
 if(typeof request!=='function'||typeof apiKey!=='string'||!apiKey.trim()||typeof makeSignal!=='function')return null;
 return async function fetchMarket(){
  let signal;try{signal=makeSignal(10000);if(!signal)throw Error()}catch{throw new AggregateTransportFailure('request-init')}
  let res;try{res=await request(ENDPOINT,{method:'GET',headers:{'X-API-Key':apiKey,Accept:'application/json'},redirect:'manual',signal})}catch{throw new AggregateTransportFailure(signal.aborted?'timeout':'transport')}
  if(!res||!Number.isInteger(res.status))throw new AggregateTransportFailure('invalid-response');
  if(res.status>=300&&res.status<=399)throw new AggregateTransportFailure('redirect');
  if(!res.ok)throw new AggregateTransportFailure(res.status===429?'rate-limit':res.status===401||res.status===403?'permission':'upstream-unavailable');
  if(!/^application\/json(?:;|$)/i.test(res.headers?.get('content-type')||'')||!res.body?.getReader)throw new AggregateTransportFailure('invalid-response');
  let reader,bytes;
  try{reader=res.body.getReader();const parts=[];let size=0;
   for(;;){const chunk=await reader.read();if(chunk.done)break;if(!(chunk.value instanceof Uint8Array))throw new AggregateTransportFailure('body');size+=chunk.value.byteLength;if(size>MAX_BYTES)throw new AggregateTransportFailure('body-limit');parts.push(chunk.value)}
   bytes=new Uint8Array(size);let offset=0;for(const p of parts){bytes.set(p,offset);offset+=p.byteLength}
  }catch(error){throw error instanceof AggregateTransportFailure?error:new AggregateTransportFailure('body')}
  finally{try{await reader?.cancel()}catch{}try{reader?.releaseLock()}catch{}}
  try{return JSON.parse(new TextDecoder().decode(bytes))}catch{throw new AggregateTransportFailure('json')}
 };
}

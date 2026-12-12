// Offline composition candidate; no listener, key, credential or network.
import {isIP} from 'node:net';
const routes=new Set(['login','mfa','status','logout','threads','history','send','read'].map(x=>'/staff/api/'+x));
const auth=new Set(['login','mfa','status','logout'].map(x=>'/staff/api/'+x));
const deny=()=>({trusted:false});
const unavailable=()=>({status:503,body:{error:'service_unavailable'},cookies:[],headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
function canonicalIp(ip){
 if(typeof ip!=='string'||ip.length>45||ip.includes('%'))return null;
 if(isIP(ip)===4)return ip;
 if(isIP(ip)!==6)return null;
 const host=new URL('http://['+ip+']/').hostname.slice(1,-1);
 return host.startsWith('::ffff:')?null:host;
}
async function rawBody(req,max){
 let reader,timer;
 try{
  if(!req.body)return null;
  reader=req.body.getReader();
  const read=async()=>{let size=0;const chunks=[];for(;;){const p=await reader.read();if(p.done)return Buffer.concat(chunks,size);if(!(p.value instanceof Uint8Array))return null;size+=p.value.byteLength;if(size>max)return null;chunks.push(Buffer.from(p.value));}};
  return await Promise.race([read(),new Promise(resolve=>{timer=setTimeout(()=>resolve(null),2000)})]);
 }catch{return null}finally{clearTimeout(timer);if(reader){try{void reader.cancel().catch(()=>{})}catch{}try{reader.releaseLock()}catch{}}}
}
// buildBoundary must be the reviewed staff HTTP boundary. verifyProof must be
// the reviewed HMAC + durable nonce verifier. readProof is server-only context.
export function createGatewayBoundIngress({enabled=false,approvedRuntime=false,origin,service,buildBoundary,verifyProof,readProof}={}){
 const ready=enabled===true&&approvedRuntime===true&&typeof origin==='string'&&/^https:\/\/[a-z0-9.-]+$/.test(origin)&&[service,buildBoundary,verifyProof,readProof].every(x=>typeof x==='function');
 return async function handle(req,context){
  if(!ready)return unavailable();
  let cached=null,attempted=false,delivered=false;
  const attestTransport=async current=>{
   if(current!==req||attempted)return deny();attempted=true;
   try{
    const path=req.url.startsWith(origin)?req.url.slice(origin.length):'';
    if(!routes.has(path)||req.method!=='POST'||req.headers.get('Origin')!==origin)return deny();
    const max=auth.has(path)?4096:8192;
    const proof=await readProof(context);
    const body=await rawBody(req,max);
    if(!body)return deny();
    const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(body);
    const cookie=req.headers.get('Cookie')||'';
    const result=await verifyProof({proof,path,body,cookie});
    const ipKey=result?.trusted===true?canonicalIp(result.ipKey):null;
    if(!ipKey)return deny();
    cached={ok:true,text,bytes:body.length};
    return Object.freeze({trusted:true,ipKey});
   }catch{return deny()}
  };
  const readBody=async(current,max)=>{
   if(current!==req||delivered||!cached||!Number.isInteger(max)||max<1||cached.bytes>max)return {ok:false};
   delivered=true;const result=cached;cached=null;return result;
  };
  try{
   const boundary=buildBoundary({enabled:true,approvedRuntime:true,origin,service,attestTransport,readBody});
   return await boundary(req,context);
  }catch{return unavailable()}
 };
}

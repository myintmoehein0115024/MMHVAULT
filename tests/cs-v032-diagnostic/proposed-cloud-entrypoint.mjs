// V0.3.2 diagnostic-only candidate. Never use for staff or member authentication.
import {scryptSync,timingSafeEqual} from 'node:crypto';
import {Buffer} from 'node:buffer';
import {performance} from 'node:perf_hooks';
const RPC='https://ldivswlhtgmznzwhzsoi.supabase.co/rest/v1/rpc/mmh_cs_v032_diag_consume';
const BODY='{"operation":"scrypt_fixture"}';
const EXPECTED=Buffer.from('bff2ee3168b32dd6c66c2d04b969bbda24f5a6ec3fd9bb03167d288663d23f50','hex');
export function fixedProbe(){
 const start=performance.now();const actual=scryptSync('MMHVAULT-v028-public-fixture','mmh-v028-test-001',32,{N:131072,r:8,p:1,maxmem:192*1024*1024});
 try{return {matched:timingSafeEqual(actual,EXPECTED),elapsedMs:Math.round(performance.now()-start)}}finally{actual.fill(0)}
}
// Bound both bytes and elapsed time, including a response that stalls after headers.
async function boundedText(stream,max,timeoutMs){
 if(!stream)throw Error('missing body');
 const reader=stream.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let size=0,value='',timer;
 const read=async()=>{while(true){const r=await reader.read();if(r.done)return value+decoder.decode();size+=r.value.byteLength;if(size>max)throw Error('size');value+=decoder.decode(r.value,{stream:true})}};
 try{return await Promise.race([read(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),timeoutMs)})]);}
 finally{clearTimeout(timer);void reader.cancel().catch(()=>{});reader.releaseLock()}
}
export function createHandler({enabled=false,projectUrl='',serverKey='',fetcher=fetch,probe=fixedProbe,now=Date.now,readTimeoutMs=1000}={}){
 const result=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 const closed=()=>result(503,{error:'service_closed',syntheticOnly:true});
 const open=()=>enabled===true&&projectUrl==='https://ldivswlhtgmznzwhzsoi.supabase.co'&&typeof serverKey==='string'&&serverKey.length>20;
 return async req=>{
  if(!open())return closed();
  if(req.method!=='POST'||req.headers.get('content-type')!=='application/json')return result(400,{error:'invalid_request'});
  const proof=req.headers.get('x-mmh-diagnostic-proof')||'';
  if(!/^[0-9a-f]{64}$/.test(proof))return result(403,{error:'denied'});
  try{
   if(await boundedText(req.body,BODY.length,readTimeoutMs)!==BODY)return result(400,{error:'invalid_request'});
   if(!open())return closed();
   // Gateway JWT verification must be enabled at deployment. The independent one-time
   // proof authorizes only a public fixed-vector diagnostic, never actual authentication.
   const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(proof));
   const digest=Buffer.from(bytes).toString('hex');
   const r=await fetcher(RPC,{method:'POST',headers:{apikey:serverKey,authorization:'Bearer '+serverKey,'Content-Type':'application/json'},body:JSON.stringify({p_digest:digest}),redirect:'error',signal:AbortSignal.timeout(3000)});
   if(!r.ok)return result(403,{error:'denied'});
   const a=JSON.parse(await boundedText(r.body,256,readTimeoutMs));
   if(!a||a.allowed!==true||!Number.isSafeInteger(a.validUntilMs)||a.validUntilMs>now()+300000||Object.keys(a).length!==2||a.validUntilMs<=now())return result(403,{error:'denied'});
   if(!open()||a.validUntilMs-now()<=1000)return closed();
   const p=probe();
   if(!open()||a.validUntilMs<=now()||p.matched!==true||!Number.isFinite(p.elapsedMs)||p.elapsedMs<0||p.elapsedMs>1000)return result(503,{error:'runtime_not_accepted'});
   return result(200,{ok:true,syntheticOnly:true,vectorMatched:true,elapsedMs:p.elapsedMs});
  }catch{return result(503,{error:'runtime_not_accepted'})}
 };
}
// PROPOSED isolated deployment ONLY after explicit approval. No ticket means no KDF.
if(typeof Deno!=='undefined')Deno.serve(createHandler({enabled:true,projectUrl:Deno.env.get('SUPABASE_URL')||'',serverKey:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||''}));

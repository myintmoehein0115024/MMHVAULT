// V0.3.0 integration candidate. No active cloud route or real credentials.
import {scryptSync,timingSafeEqual} from 'node:crypto';
import {Buffer} from 'node:buffer';
import {performance} from 'node:perf_hooks';
const RPC='https://ldivswlhtgmznzwhzsoi.supabase.co/rest/v1/rpc/mmh_cs_v030_consume';
const BODY='{"operation":"scrypt_fixture"}';
const EXPECTED=Buffer.from('bff2ee3168b32dd6c66c2d04b969bbda24f5a6ec3fd9bb03167d288663d23f50','hex');
export function fixedProbe(){
 const start=performance.now();const actual=scryptSync('MMHVAULT-v028-public-fixture','mmh-v028-test-001',32,{N:131072,r:8,p:1,maxmem:192*1024*1024});
 try{return {matched:timingSafeEqual(actual,EXPECTED),elapsedMs:Math.round(performance.now()-start)}}finally{actual.fill(0)}
}
async function exactBody(req){
 if(!req.body)return false;const reader=req.body.getReader(),expected=new TextEncoder().encode(BODY);let i=0;
 try{while(true){const {done,value}=await reader.read();if(done)return i===expected.length;for(const b of value){if(i>=expected.length||b!==expected[i++]){await reader.cancel();return false}}}}finally{reader.releaseLock()}
}
export function createHandler({enabled=false,deadline=0,publishableKey='',fetcher=fetch,probe=fixedProbe,now=Date.now}={}){
 const result=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 const closed=()=>result(503,{error:'service_closed',syntheticOnly:true});
 const open=()=>enabled===true&&Number.isFinite(deadline)&&deadline>now()&&deadline-now()<=300000&&/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey);
 return async req=>{
  if(!open())return closed();
  if(req.method!=='POST'||req.headers.get('content-type')!=='application/json')return result(400,{error:'invalid_request'});
  const token=req.headers.get('authorization')||'';
  if(token.length>8192||!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))return result(403,{error:'denied'});
  try{
   if(!await exactBody(req))return result(400,{error:'invalid_request'});
   if(!open())return closed();
   // The RPC must verify the real user JWT/session and consume the single global ticket atomically.
   // No service-role key, no user-supplied project URL, no automatic retry, no refund.
   const r=await fetcher(RPC,{method:'POST',headers:{apikey:publishableKey,authorization:token,'Content-Type':'application/json'},body:'{}',redirect:'error',signal:AbortSignal.timeout(3000)});
   if(!r.ok||await r.json()!==true)return result(403,{error:'denied'});
   if(!open())return closed();
   const p=probe();
   if(!open()||p.matched!==true||!Number.isFinite(p.elapsedMs)||p.elapsedMs<0||p.elapsedMs>1000)return result(503,{error:'runtime_not_accepted'});
   return result(200,{ok:true,syntheticOnly:true,vectorMatched:true,elapsedMs:p.elapsedMs});
  }catch{return result(503,{error:'runtime_not_accepted'})}
 };
}
// The committed entrypoint is always closed. Activation is a distinct reviewed build.
if(typeof Deno!=='undefined')Deno.serve(createHandler());

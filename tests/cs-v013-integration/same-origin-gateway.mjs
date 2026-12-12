// Offline staging gateway candidate; trusted ingress and server-only transport required.
import {randomBytes} from 'node:crypto';
import {isIP} from 'node:net';
import {makeGatewayProof} from './gateway-proof.mjs';
const endpoint='https://ldivswlhtgmznzwhzsoi.supabase.co/functions/v1/mmh-cs-v013-staff-qa';
const routes=['login','mfa','status','logout','threads','history','send','read'].map(x=>'/staff/api/'+x);
const auth=new Set(routes.slice(0,4));
const reply=(status,error)=>new Response(JSON.stringify({error}),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
const cookiePattern=/^__Host-mmh_staff(?:_pending)?=(?:[A-Za-z0-9_-]{32,128}; Path=\/; Secure; HttpOnly; SameSite=Strict|; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=0)$/;
function staffCookies(raw){
 if(Buffer.byteLength(raw)>8192)throw Error('cookies');
 const seen=new Set(),parts=[];
 for(const part of raw.split(';')){const i=part.indexOf('=');if(i<1)continue;const name=part.slice(0,i).trim();if(!['__Host-mmh_staff','__Host-mmh_staff_pending'].includes(name))continue;const value=part.slice(i+1).trim();if(seen.has(name)||!/^[A-Za-z0-9_-]{32,128}$/.test(value))throw Error('cookies');seen.add(name);parts.push(name+'='+value);}
 return parts.join('; ');
}
async function bytes(stream,max,signal){
 if(!stream)throw Error('body');const reader=stream.getReader();let count=0;const chunks=[];const abort=()=>{void reader.cancel().catch(()=>{})};signal.addEventListener('abort',abort,{once:true});
 try{while(true){if(signal.aborted)throw Error('timeout');const r=await reader.read();if(signal.aborted)throw Error('timeout');if(r.done)return Buffer.concat(chunks,count);if(!(r.value instanceof Uint8Array))throw Error('body');count+=r.value.byteLength;if(count>max)throw Error('size');chunks.push(Buffer.from(r.value));}}
 finally{signal.removeEventListener('abort',abort);void reader.cancel().catch(()=>{});reader.releaseLock();}
}
export function createSameOriginGateway({enabled=false,approvedRuntime=false,approvedIngress=false,origin,key,attestIngress,sendToEdge,clock=Date.now}={}){
 const ready=enabled===true&&approvedRuntime===true&&approvedIngress===true&&typeof origin==='string'&&/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(origin)&&Buffer.isBuffer(key)&&key.length===32&&[attestIngress,sendToEdge,clock].every(f=>typeof f==='function');
 return async function handle(req,platformContext){
  if(!ready)return reply(503,'service_unavailable');
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
  try{
   const path=routes.find(p=>req?.url===origin+p);if(!path)return reply(404,'not_found');
   if(req.method!=='POST'||req.headers.get('Origin')!==origin)return reply(403,'access_denied');
   if(req.headers.has('Content-Encoding')||!/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers.get('Content-Type')||''))return reply(400,'invalid_request');
   const max=auth.has(path)?4096:8192,len=req.headers.get('Content-Length');if(len!==null&&(!/^\d{1,6}$/.test(len)||Number(len)>max))return reply(413,'invalid_request');
   const verified=await attestIngress(req,platformContext);const ip=verified?.ip;
   if(verified?.trusted!==true||typeof ip!=='string'||!isIP(ip)||ip.includes('%')||/^::ffff:/i.test(ip))return reply(403,'access_denied');
   const cookie=staffCookies(req.headers.get('Cookie')||'');const body=await bytes(req.body,max,controller.signal);if(len!==null&&Number(len)!==body.length)return reply(400,'invalid_request');
   const proof=makeGatewayProof({key,origin,path,ip,nonce:randomBytes(16).toString('hex'),time:Math.floor(clock()/1000),body,cookie});
   // sendToEdge is an independently reviewed fixed-target server transport. It supplies
   // the platform authorization internally; never forward browser Authorization or IP headers.
   const headers=new Headers({'Origin':origin,'Content-Type':'application/json','X-MMH-Gateway-Proof':JSON.stringify(proof)});if(cookie)headers.set('Cookie',cookie);
   const upstream=await sendToEdge(endpoint,{method:'POST',headers,body,redirect:'error',signal:controller.signal});
   if(controller.signal.aborted||upstream.redirected||![200,400,403,404,409,429,503].includes(upstream.status)||!/^application\/json(?:;\s*charset=utf-8)?$/i.test(upstream.headers.get('Content-Type')||''))return reply(503,'service_unavailable');
   const cs=upstream.headers.getSetCookie();if(cs.length>2||cs.some(c=>!cookiePattern.test(c))||new Set(cs.map(c=>c.split('=')[0])).size!==cs.length||cs.length&&!auth.has(path))return reply(503,'service_unavailable');
   const data=JSON.parse((await bytes(upstream.body,180000,controller.signal)).toString('utf8'));if(!data||typeof data!=='object'||Array.isArray(data))return reply(503,'service_unavailable');
   const out=reply(upstream.status,'service_unavailable'),outHeaders=new Headers(out.headers);for(const c of cs)outHeaders.append('Set-Cookie',c);
   return new Response(JSON.stringify(data),{status:upstream.status,headers:outHeaders});
  }catch{return reply(503,'service_unavailable')}finally{clearTimeout(timer)}
 };
}

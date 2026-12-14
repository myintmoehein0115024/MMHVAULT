import {probeAuth} from '../lib/guest-auth-qa.mjs';
// R17 restricted database authentication QA. No application rows, sessions or cookies.
const ORIGIN='https://support.mmhvault.com',PATH='/api/guest-auth-qa',ACTION='guest_auth_qa';
const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow','Content-Security-Policy':"default-src 'none'; sandbox"};
const reply=(status,error)=>new Response(JSON.stringify(status===200?{ok:true,result:'staging_connection_verified'}:{ok:false,error}),{status,headers});
export const config={path:'/api/guest-auth-qa',rateLimit:{windowLimit:2,windowSize:60,aggregateBy:['ip','domain']}};
export function makeHandler({getSecret,request=globalThis.fetch,probe=probeAuth}){
 return async req=>{
 const u=new URL(req.url);
 if(u.origin!==ORIGIN||u.pathname!==PATH||u.search)return reply(404,'not_found');
 if(req.method!=='POST')return reply(405,'method_not_allowed');
 if(req.headers.get('origin')!==ORIGIN||req.headers.get('sec-fetch-site')!=='same-origin')return reply(403,'origin_denied');
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')||''))return reply(415,'invalid_content_type');
 const size=req.headers.get('content-length');
 if(size!==null&&(!/^\d+$/.test(size)||Number(size)>4096))return reply(413,'request_too_large');
 let data,reader;
 try{if(!req.body)return reply(400,'invalid_request');reader=req.body.getReader();const b=new Uint8Array(4096);let n=0;while(true){const {value,done}=await reader.read();if(done)break;if(!(value instanceof Uint8Array)||n+value.length>b.length){await reader.cancel();return reply(413,'request_too_large')}b.set(value,n);n+=value.length}data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b.subarray(0,n)))}catch{return reply(400,'invalid_request')}finally{reader?.releaseLock()}
 if(!data||typeof data!=='object'||Array.isArray(data)||Object.keys(data).length!==1||typeof data.token!=='string'||!data.token||data.token.length>2048)return reply(400,'invalid_request');
 try{const secret=getSecret();if(typeof secret!=='string'||!secret.trim())return reply(503,'verification_unavailable');
 const r=await request('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({secret,response:data.token}),redirect:'error',signal:AbortSignal.timeout(8000)});
 if(!r.ok)return reply(503,'verification_unavailable');const d=await r.json();
 if(d.success!==true||d.hostname!=='support.mmhvault.com'||d.action!==ACTION)return reply(422,'verification_failed');
 const result=await probe();
 if(result.ok===true&&result.reason==='staging_connection_verified')return reply(200);
 const stages=['qa_closed','ca_invalid','role_boundary','backend_tls','connection_unavailable'];
 return reply(503,stages.includes(result.reason)?result.reason:'connection_unavailable');
 }catch{return reply(503,'verification_unavailable')}
 };
}
export default makeHandler({getSecret:()=>globalThis.Netlify?.env?.get('GUEST_TURNSTILE_SECRET_KEY')});

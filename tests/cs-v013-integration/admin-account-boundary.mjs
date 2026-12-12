// Isolated Admin account action boundary. No deployment, credential configuration or public route.
// execute MUST be the reviewed Admin service with live AAL2 verification and durable admission.
const reply=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
const denied=()=>reply(403,{ok:false,error:'admin_action_denied'});
const unavailable=()=>reply(503,{ok:false,error:'admin_service_unavailable'});
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const actions=new Set(['create','set_password','reset','enable','disable','revoke','replace_ip_rules']);
const max=8192;
async function readInput(request){
 const len=request.headers.get('Content-Length');
 if(len!==null&&(!/^\d{1,5}$/.test(len)||Number(len)>max))throw Error('length');
 if(!request.body||request.bodyUsed)throw Error('body');
 const reader=request.body.getReader(),chunks=[];let size=0,timer;
 try{
  const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('body_timeout')),2000)});
  while(true){const item=await Promise.race([reader.read(),deadline]);if(item.done)break;if(!(item.value instanceof Uint8Array))throw Error('body');size+=item.value.byteLength;if(size>max)throw Error('size');chunks.push(item.value)}
  if(len!==null&&Number(len)!==size)throw Error('length');
  const bytes=Buffer.concat(chunks.map(x=>Buffer.from(x)),size);
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))}finally{bytes.fill(0)}
 }finally{clearTimeout(timer);void reader.cancel().catch(()=>{});reader.releaseLock()}
}
export function createAdminAccountBoundary({enabled=false,approvedRuntime=false,reviewedIsolation=false,approvedAdmin=false,origin,execute}={}){
 const ready=enabled===true&&approvedRuntime===true&&reviewedIsolation===true&&approvedAdmin===true&&typeof origin==='string'&&/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(origin)&&typeof execute==='function';
 return async function handle(request){
  if(!ready)return unavailable();
  let input;
  try{
   if(!(request instanceof Request)||request.url!==origin+'/staff/admin/account')return reply(404,{ok:false,error:'not_found'});
   if(request.method!=='POST'||request.headers.get('Origin')!==origin)return denied();
   if(request.headers.has('Content-Encoding')||!/^application\/json(?:;\s*charset=utf-8)?$/i.test(request.headers.get('Content-Type')||''))return denied();
   const auth=request.headers.get('Authorization')||'';
   if(auth.length>8199||!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(auth))return denied();
   input=await readInput(request);
   if(!input||typeof input!=='object'||Array.isArray(input)||!actions.has(input.action))return denied();
   if(['adminId','actor','accessToken','trustedBoundary','aal','role','sessionId'].some(k=>Object.hasOwn(input,k)))return denied();
   const action=input.action;
   const result=await execute(input,Object.freeze({trustedBoundary:true,accessToken:auth.slice(7)}));
   if(result?.ok===false&&result.error==='mfa_required')return reply(403,{ok:false,error:'mfa_required'});
   const allowed=action==='set_password'?['credential_saved_disabled']:action==='replace_ip_rules'?['saved','unchanged']:['saved'];
   if(result?.ok!==true||!uuid(result.staffId)||!allowed.includes(result.stage)||(action!=='create'&&result.staffId!==input.staffId))return denied();
   return reply(200,{ok:true,stage:result.stage,staffId:result.staffId});
  }catch{return unavailable()}
  finally{if(input&&typeof input==='object'&&Object.hasOwn(input,'password'))input.password=''}
 };
}

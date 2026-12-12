// Isolated Admin MFA candidate. No listener, live credentials or enrollment grants.
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
const pos=x=>Number.isSafeInteger(x)&&x>0&&x<2147483647;
const shape=(x,k)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')===k;
const reply=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow, noarchive'}});
const unavailable=()=>reply(503,{ok:false,error:'enrollment_unavailable'});
const denied=()=>reply(403,{ok:false,error:'enrollment_denied'});
const principal=x=>x?.verified===true&&x.active===true&&x.aal===2&&uuid(x.id);
function valid(x){
 if(!x||!uuid(x.staffId)||!pos(x.epoch)||x.epoch>=2147483646)return false;
 if(x.action==='stage')return shape(x,'action,epoch,staffId,version')&&pos(x.version);
 if(x.action==='confirm')return shape(x,'action,code,epoch,factorId,staffId,version')&&uuid(x.factorId)&&pos(x.version)&&typeof x.code==='string'&&/^\d{6}$/.test(x.code);
 if(x.action==='revoke')return shape(x,'action,epoch,factorId,staffId')&&uuid(x.factorId);
 return false;
}
async function readInput(req){
 const max=512,len=req.headers.get('Content-Length');
 if(len!==null&&(!/^\d{1,3}$/.test(len)||Number(len)>max))throw Error('length');
 if(!req.body||req.bodyUsed)throw Error('body');
 const reader=req.body.getReader(),buf=new Uint8Array(max);let size=0,timer;
 try{
  const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),2000)});
  while(true){const x=await Promise.race([reader.read(),deadline]);if(x.done)break;if(!(x.value instanceof Uint8Array)||size+x.value.length>max)throw Error('size');buf.set(x.value,size);size+=x.value.length}
  if(len!==null&&Number(len)!==size)throw Error('length');
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buf.subarray(0,size)));
 }finally{clearTimeout(timer);buf.fill(0);void reader.cancel().catch(()=>{});reader.releaseLock()}
}
export function createAdminMfaBoundary({enabled=false,approvedEnrollment=false,approvedRuntime=false,approvedAdmin=false,reviewedIsolation=false,origin,execute,verifyAdmin}={}){
 const ready=[enabled,approvedEnrollment,approvedRuntime,approvedAdmin,reviewedIsolation].every(x=>x===true)&&typeof origin==='string'&&/^https:\/\/[a-z0-9-]+-staging\.netlify\.app$/.test(origin)&&[execute,verifyAdmin].every(x=>typeof x==='function');
 return async function handle(req){
  if(!ready)return unavailable();let input,result;
  try{
   if(!(req instanceof Request)||req.url!==origin+'/staff/admin/mfa')return reply(404,{ok:false,error:'not_found'});
   if(req.method!=='POST'||req.headers.get('Origin')!==origin||req.headers.has('Content-Encoding')||!/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers.get('Content-Type')||''))return denied();
   const token=req.headers.get('Authorization')||'';if(token.length>8199||!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))return denied();
   input=await readInput(req);if(!valid(input))return denied();
   const context=Object.freeze({trustedBoundary:true,accessToken:token.slice(7)});
   const first=await verifyAdmin(context);if(!principal(first))return denied();
   result=await execute(input,context);
   if(result?.ok!==true)return denied();
   const current=await verifyAdmin(context);if(!principal(current)||current.id!==first.id)return denied();
   if(input.action==='stage'){
    if(!shape(result,'epoch,factorId,ok,provisioningSecret,stage,version')||result.stage!=='staged-disabled'||!uuid(result.factorId)||result.version!==input.version||result.epoch!==input.epoch+1||typeof result.provisioningSecret!=='string'||!(/^[A-Z2-7]{32}$/).test(result.provisioningSecret))return unavailable();
    return reply(200,{ok:true,stage:result.stage,factorId:result.factorId,version:result.version,epoch:result.epoch,provisioningSecret:result.provisioningSecret});
   }
   if(input.action==='confirm'){
    if(!shape(result,'epoch,ok,stage')||result.stage!=='confirmed-disabled'||result.epoch!==input.epoch+1)return unavailable();
    return reply(200,{ok:true,stage:result.stage,epoch:result.epoch});
   }
   if(!shape(result,'ok,stage')||result.stage!=='revoked-disabled')return unavailable();
   return reply(200,{ok:true,stage:result.stage,epoch:input.epoch+1});
  }catch{return unavailable()}
  finally{if(input&&typeof input==='object'&&Object.hasOwn(input,'code'))input.code=''}
 };
}

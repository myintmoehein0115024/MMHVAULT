// R34: isolated employee HTTP adapter. No deployed route, credentials or automatic activation.
// readStaffSession must use the existing reviewed server cookie parser (not body/header tokens).
// attestIngress must attest the approved platform deployment and return its trusted IP.
// desk must be the R19 adapter with R22 live employee authorization.
const ORIGIN='https://mmhvault-customer-service.netlify.app';
const PATH=/^\/staff\/api\/guest\/(list|history|photo|reply|close)$/;
const MIME=new Set(['image/jpeg','image/png','image/webp']);
const TOKEN=/^[A-Za-z0-9_-]{32,128}$/;
const IP=/^[0-9a-fA-F:.]{1,45}$/;
const MAX_BODY=4000000,MAX_JSON=16384,MAX_PHOTO=3145728;
const headers={'Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin','Content-Security-Policy':"default-src 'none'; sandbox",'X-Robots-Tag':'noindex, nofollow'};
const statuses={denied:403,invalid_request:400,invalid_message:400,invalid_image:400,not_found:404,request_conflict:409,rate_limited:429,unavailable:503};
function fault(status,code){throw Object.assign(Error(code),{status,code})}
async function readBytes(req,limit){
 const size=req.headers.get('content-length');
 if(size!==null&&(!/^\d+$/.test(size)||Number(size)>limit))fault(413,'request_too_large');
 if(!req.body)fault(400,'invalid_request');
 const reader=req.body.getReader(),chunks=[];let length=0;
 try{while(true){const {value,done}=await reader.read();if(done)break;if(!(value instanceof Uint8Array))fault(400,'invalid_request');length+=value.length;if(length>limit){await reader.cancel().catch(()=>{});fault(413,'request_too_large')}chunks.push(value)}}finally{reader.releaseLock()}
 const out=new Uint8Array(length);let offset=0;for(const b of chunks){out.set(b,offset);offset+=b.length}return out;
}
export function createStaffGuestHttp({enabled=false,approvedRuntime=false,desk,readStaffSession,attestIngress,RequestClass=globalThis.Request,ResponseClass=globalThis.Response,URLClass=globalThis.URL,TextDecoderClass=globalThis.TextDecoder}={}){
 const ready=enabled===true&&approvedRuntime===true&&[desk,readStaffSession,attestIngress,RequestClass,ResponseClass,URLClass,TextDecoderClass].every(f=>typeof f==='function');
 const json=(status,value,extra={})=>new ResponseClass(JSON.stringify(value),{status,headers:{...headers,'Content-Type':'application/json; charset=utf-8',...extra}});
 const fail=(status,code,extra)=>json(status,{ok:false,code},extra);
 return async(req,context)=>{
 if(!ready)return fail(503,'unavailable');
 try{
 const u=new URLClass(req.url),action=u.pathname.match(PATH)?.[1];
 if(u.origin!==ORIGIN||!action||u.search||u.hash)return fail(404,'not_found');
 if(req.method!=='POST')return fail(405,'method_not_allowed',{Allow:'POST'});
 if(req.headers.get('origin')!==ORIGIN||req.headers.get('sec-fetch-site')!=='same-origin')return fail(403,'denied');
 const ingress=await attestIngress(req,context);
 if(ingress?.ok!==true||!IP.test(ingress.ip||''))return fail(403,'denied');
 const session=await readStaffSession(req);
 if(typeof session!=='string'||!TOKEN.test(session))return fail(403,'denied');
 const type=req.headers.get('content-type')||'';let params;
 if(action==='reply'){
 if(!/^multipart\/form-data\s*;/i.test(type))return fail(415,'invalid_content_type');
 const bytes=await readBytes(req,MAX_BODY);let form;
 try{form=await new RequestClass(ORIGIN,{method:'POST',headers:{'Content-Type':type},body:bytes}).formData()}catch{return fail(400,'invalid_request')}
 params={photos:[]};let total=0;
 for(const [key,value] of form){
 if(key==='photos'){
 if(params.photos.length>=3||!MIME.has(value?.type)||!Number.isInteger(value.size)||value.size<1||value.size>MAX_PHOTO||typeof value.arrayBuffer!=='function')return fail(400,'invalid_image');
 total+=value.size;if(total>3900000)return fail(400,'invalid_image');
 const b=new Uint8Array(await value.arrayBuffer());if(b.length!==value.size)return fail(400,'invalid_image');params.photos.push({type:value.type,bytes:b});
 }else if(['guestId','requestId','text'].includes(key)&&typeof value==='string'&&!Object.hasOwn(params,key)){params[key]=value}
 else return fail(400,'invalid_request');
 }
 if(!['guestId','requestId','text'].every(k=>typeof params[k]==='string')||params.text.length>4000)return fail(400,'invalid_request');
 }else{
 if(!/^application\/json(?:\s*;|$)/i.test(type))return fail(415,'invalid_content_type');
 const bytes=await readBytes(req,MAX_JSON);
 try{params=JSON.parse(new TextDecoderClass('utf-8',{fatal:true}).decode(bytes))}catch{return fail(400,'invalid_request')}
 if(!params||typeof params!=='object'||Array.isArray(params))return fail(400,'invalid_request');
 const allowed={list:['limit','before'],history:['guestId'],photo:['guestId','photoId'],close:['guestId']}[action];
 if(Object.keys(params).length!==allowed.length||Object.keys(params).some(k=>!allowed.includes(k)))return fail(400,'invalid_request');
 }
 const result=await desk({kind:'Guest',action,params,session,ipKey:ingress.ip});
 if(result?.ok!==true){const code=Object.hasOwn(statuses,result?.code)?result.code:'unavailable';return fail(statuses[code],code)}
 if(action==='photo'){
 if(!MIME.has(result.type)||!(result.bytes instanceof Uint8Array)||!result.bytes.length||result.bytes.length>MAX_PHOTO)return fail(503,'unavailable');
 return new ResponseClass(result.bytes,{status:200,headers:{...headers,'Content-Type':result.type,'Content-Disposition':'inline'}});
 }
 // Only pass the explicit fields belonging to each successful R19 response.
 const keys={list:['threads','hasMore'],history:['kind','guestId','messages'],reply:['kind','messageId'],close:['kind','closed']}[action];
 return json(200,{ok:true,...Object.fromEntries(keys.map(k=>[k,result[k]]))});
 }catch(e){return [400,413].includes(e?.status)?fail(e.status,e.code):fail(503,'unavailable')}
 };
}

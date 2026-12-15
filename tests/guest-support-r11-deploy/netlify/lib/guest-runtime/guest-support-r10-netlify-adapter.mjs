// R10: bounded Netlify Request/Response adapter for the existing R3/R9 transport.
// Not an enabled function deployment. No secrets, provider configuration, or member RPC calls.
import {createSameSiteBoundary} from './guest-support-r9-same-site.mjs';
const ROUTE=/^\/api\/guest-support\/(start|resume|history|send|photo|revoke)$/;
const MAX_BODY=4000000,MAX_JSON=16384,MAX_IMAGE=3145728,MAX_IMAGES=3;
const TYPES=new Set(['image/jpeg','image/png','image/webp']);
const HASH=/^[a-f0-9]{64}$/;
function fault(status,code){const e=Error(code);e.status=status;e.code=code;throw e}
function fail(status,error){return {status,headers:{'Content-Type':'application/json; charset=utf-8'},body:{ok:false,error}}}
function checkLength(value,limit){if(value!==null&&(!/^\d+$/.test(value)||Number(value)>limit))fault(413,'request_too_large')}
async function readBytes(req,limit){
 checkLength(req.headers.get('content-length'),limit);
 if(!req.body)return new Uint8Array();
 const reader=req.body.getReader();const parts=[];let length=0;
 try{
  while(true){const {value,done}=await reader.read();if(done)break;if(!(value instanceof Uint8Array))fault(400,'invalid_request');length+=value.length;if(length>limit){await reader.cancel().catch(()=>{});fault(413,'request_too_large')}parts.push(value)}
 }finally{reader.releaseLock()}
 const bytes=new Uint8Array(length);let offset=0;for(const p of parts){bytes.set(p,offset);offset+=p.length}return bytes;
}
export async function parseGuestRequest(req,route,{decodeJson,decodeForm}){
 const type=req.headers.get('content-type')||'';
 if(route==='send'){
  if(!/^multipart\/form-data\s*;/i.test(type))fault(415,'invalid_content_type');
  const bytes=await readBytes(req,MAX_BODY);
  let form;try{form=await decodeForm(bytes,type)}catch{fault(400,'invalid_request')}
  const fields={photos:[]};let total=0;
  for(const [key,value] of form){
   if(key==='photos'){
    if(fields.photos.length>=MAX_IMAGES||typeof value==='string'||!TYPES.has(value?.type)||!Number.isInteger(value.size)||value.size<1||value.size>MAX_IMAGE||typeof value.arrayBuffer!=='function')fault(400,'invalid_image');
    total+=value.size;if(total>MAX_BODY)fault(413,'request_too_large');
    const data=new Uint8Array(await value.arrayBuffer());if(data.length!==value.size)fault(400,'invalid_image');
    fields.photos.push({type:value.type,bytes:data});
   }else if((key==='requestId'||key==='text')&&typeof value==='string'&&!Object.hasOwn(fields,key)){fields[key]=value}
   else fault(400,'invalid_request');
  }
  if(typeof fields.requestId!=='string'||!fields.requestId||typeof fields.text!=='string'||fields.text.length>4000)fault(400,'invalid_request');
  return fields;
 }
 if(!/^application\/json(?:\s*;|$)/i.test(type))fault(415,'invalid_content_type');
 const bytes=await readBytes(req,MAX_JSON);
 let body;try{body=decodeJson(bytes)}catch{fault(400,'invalid_request')}
 if(!body||typeof body!=='object'||Array.isArray(body))fault(400,'invalid_request');
 const allowed=route==='start'?['email','name','captcha']:route==='photo'?['id']:[];
 if(Object.keys(body).some(k=>!allowed.includes(k)))fault(400,'invalid_request');
 if(Object.values(body).some(v=>typeof v!=='string'))fault(400,'invalid_request');
 return body;
}
export function createNetlifyGuestHandler({siteDomain,pageOrigin,apiOrigin,transport,rateHash,enabled=false,RequestClass=globalThis.Request,ResponseClass=globalThis.Response,URLClass=globalThis.URL,TextDecoderClass=globalThis.TextDecoder}){
 if(typeof transport!=='function'||typeof rateHash!=='function'||typeof RequestClass!=='function'||typeof ResponseClass!=='function'||typeof URLClass!=='function'||typeof TextDecoderClass!=='function')throw Error('missing_runtime');
 const encode=result=>new ResponseClass(result.body===null?null:result.body instanceof Uint8Array?result.body:JSON.stringify(result.body),{status:result.status,headers:result.headers});
 const boundary=createSameSiteBoundary({siteDomain,pageOrigin,apiOrigin,enabled,handle:async input=>{
  try{
   const req=input.rawRequest,route=input.route;
   const body=await parseGuestRequest(req,route,{decodeJson:b=>JSON.parse(new TextDecoderClass('utf-8',{fatal:true}).decode(b)),decodeForm:async(b,t)=>new RequestClass(apiOrigin,{method:'POST',headers:{'Content-Type':t},body:b}).formData()});
   let trustedRateKey;
   if(route==='start'){
    // Only the trusted platform context supplies IP. Never accept a forwarded IP header.
    if(typeof input.platformIP!=='string'||!input.platformIP||input.platformIP.length>128)fault(503,'guest_support_unavailable');
    trustedRateKey=await rateHash(input.platformIP);
    if(!HASH.test(trustedRateKey||''))fault(503,'guest_support_unavailable');
   }
   const {rawRequest,platformIP,...safe}=input;
   return await transport({...safe,body,trustedRateKey});
  }catch(e){return fail([400,413,415,503].includes(e?.status)?e.status:500,[400,413,415,503].includes(e?.status)?e.code:'internal_error')}
 }});
 return async(req,context)=>{
  const u=new URLClass(req.url);const route=u.search||u.hash?undefined:u.pathname.match(ROUTE)?.[1];
  const headers=req.headers;
  return encode(await boundary({route,targetOrigin:u.origin,origin:headers.get('origin'),fetchSite:headers.get('sec-fetch-site'),method:req.method,requestMethod:headers.get('access-control-request-method'),requestHeaders:headers.get('access-control-request-headers'),cookie:headers.get('cookie'),rawRequest:req,platformIP:context?.ip}));
 };
}
// A deployment must explicitly provide a reviewed restricted-role query adapter,
// server-side CAPTCHA verification, real image decoder and HMAC-based rate key.
// No default export that can activate a production Netlify route.
export async function runParserTests(){
 let count=0;const ck=(a,b)=>{if(a!==b)throw Error('expected '+b+' got '+a);count++};
 const decoder={decodeJson:()=>({email:'fixture@example.invalid',captcha:'test'}),decodeForm:async()=>[]};
 const request=(contentType,chunks=[],length=null)=>{let i=0;return {headers:{get:k=>k==='content-type'?contentType:k==='content-length'?length:null},body:{getReader:()=>({read:async()=>i<chunks.length?{done:false,value:chunks[i++]}:{done:true},cancel:async()=>{},releaseLock(){}})}}};
 async function rejects(fn,status){try{await fn();throw Error('unexpected success')}catch(e){ck(e.status,status)}}
 ck((await parseGuestRequest(request('application/json',[new Uint8Array(10)]),'start',decoder)).email,'fixture@example.invalid');
 await rejects(()=>parseGuestRequest(request('text/plain'),'start',decoder),415);
 await rejects(()=>parseGuestRequest(request('application/json',[],'16385'),'start',decoder),413);
 await rejects(()=>parseGuestRequest(request('application/json',[new Uint8Array(9000),new Uint8Array(9000)]),'start',decoder),413);
 await rejects(()=>parseGuestRequest(request('application/json'),'resume',decoder),400);
 await rejects(()=>parseGuestRequest(request('application/json'),'start',{...decoder,decodeJson:()=>({email:1})}),400);
 const img={type:'image/png',size:3,arrayBuffer:async()=>new Uint8Array([1,2,3]).buffer};
 const form=[['requestId','fixture-request-123'],['text','Hello 😊'],['photos',img]];
 const upload=async(list,chunks=[new Uint8Array(10)])=>parseGuestRequest(request('multipart/form-data; boundary=test',chunks),'send',{...decoder,decodeForm:async()=>list});
 ck((await upload(form)).photos[0].bytes.length,3);ck((await upload(form)).text,'Hello 😊');
 await rejects(()=>upload([...form,['text','duplicate']]),400);
 await rejects(()=>upload([...form,['guestId','spoof']]),400);
 await rejects(()=>upload([...form,['photos',{...img,type:'image/svg+xml'}]]),400);
 await rejects(()=>upload([...form,['photos',img],['photos',img],['photos',img]]),400);
 await rejects(()=>upload([...form,['photos',{...img,size:3145729}]]),400);
 await rejects(()=>upload(form,[new Uint8Array(2500000),new Uint8Array(1600000)]),413);
 await rejects(()=>upload([['requestId','fixture-request-123']]),400);
 return count;
}

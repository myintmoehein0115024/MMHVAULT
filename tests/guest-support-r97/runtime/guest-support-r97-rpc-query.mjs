// Server only. Candidate adapter for the existing R5 bridge. No SQL over HTTP.
// The publishable key identifies the project; the independent gateway capability
// authorizes only the closed R97 RPC. Do not inject service_role, secret API keys,
// or this capability into browser bundles. Never log outgoing headers or raw errors.
const queries=new Map([
 ['select mmh_guest_support_r4.active_guest($1) as id',['active_guest',1]],
 ['select mmh_guest_support_r4.claim_challenge($1) as ok',['claim_challenge',1]],
 ['select * from mmh_guest_support_r4.history($1)',['history',1]],
 ['select * from mmh_guest_support_r4.read_photo($1,$2::uuid)',['read_photo',2]],
 ['select mmh_guest_support_r4.resume_guest($1) as id',['resume_guest',1]],
 ['select mmh_guest_support_r4.revoke_guest($1)',['revoke_guest',1]],
 ['select mmh_guest_support_r4.send_guest($1,$2,$3,$4,$5::text[],$6::bytea[]) as id',['send_guest',6]],
 ['select mmh_guest_support_r4.start_guest($1,$2,$3) as id',['start_guest',3]],
 ["select mmh_guest_support_r4.take_rate('verify',$1) as ok",['take_rate',1]]
]);
const cap=/^[a-f0-9]{64}$/;
const maxBytes=5400000;
const known=new Set(['verification_required','invalid_contact','invalid_request','invalid_message','request_conflict','rate_limited','invalid_image']);
const fault=()=>Object.assign(Error('guest_gateway_unavailable'),{code:'guest_gateway_unavailable'});
function allowedKey(key,ref){
 if(typeof key!=='string'||key.length>2048)return false;
 if(/^sb_publishable_[A-Za-z0-9_-]{16,}$/.test(key))return true;
 try{const parts=key.split('.');if(parts.length!==3)return false;const x=JSON.parse(Buffer.from(parts[1],'base64url').toString('utf8'));return x.role==='anon'&&x.ref===ref}catch{return false}
}
async function boundedJson(r){
 const declared=r.headers?.get('content-length');if(declared!==null&&declared!==undefined&&(!/^\d+$/.test(declared)||Number(declared)>maxBytes))throw fault();
 const reader=r.body?.getReader();if(!reader)throw fault();
 const chunks=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;if(!(value instanceof Uint8Array))throw fault();size+=value.length;if(size>maxBytes){await reader.cancel().catch(()=>{});throw fault()}chunks.push(value)}}finally{reader.releaseLock()}
 const bytes=new Uint8Array(size);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length}
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
}
function encodeArgs(op,args){
 if(op==='take_rate')return ['verify',args[0]];
 if(op!=='send_guest')return args.slice();
 const [h,req,fingerprint,body,mimes,images]=args;
 if(!Array.isArray(mimes)||!Array.isArray(images)||images.length>3||mimes.length!==images.length)throw fault();
 let total=0;
 const data=images.map((b,i)=>{if(!['image/jpeg','image/png','image/webp'].includes(mimes[i])||!(b instanceof Uint8Array)||!b.length||b.length>3145728)throw fault();total+=b.length;if(total>3900000)throw fault();return Buffer.from(b).toString('base64')});
 return [h,req,fingerprint,body,mimes.slice(),data];
}
export function createRpcQuery({projectRef,apiKey,capability,fetcher=globalThis.fetch}={}){
 if(typeof projectRef!=='string'||! /^[a-z0-9]{20}$/.test(projectRef)||!allowedKey(apiKey,projectRef)||typeof capability!=='string'||!cap.test(capability)||typeof fetcher!=='function')throw fault();
 const url='https://'+projectRef+'.supabase.co/rest/v1/rpc/mmh_guest_gateway_r97';
 return async(sql,args=[])=>{
  const spec=queries.get(sql);if(!spec||!Array.isArray(args)||args.length!==spec[1])throw fault();
  const [op]=spec,payload=encodeArgs(op,args);
  let r,body;
  try{
   const headers={apikey:apiKey,'x-mmh-guest-capability':capability,'Content-Type':'application/json',Accept:'application/json','Content-Profile':'public'};
   if(!apiKey.startsWith('sb_publishable_'))headers.Authorization='Bearer '+apiKey;
   const data=JSON.stringify({p_op:op,p_args:payload});
   if(Buffer.byteLength(data,'utf8')>maxBytes)throw fault();
   r=await fetcher(url,{method:'POST',headers,body:data,redirect:'error',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(12000)});
   body=await boundedJson(r);
  }catch{throw fault()}
  if(!r.ok){
   if(body?.code==='P0001'&&known.has(body.message))throw Object.assign(Error(body.message),{code:'P0001'});
   throw fault();
  }
  if(!Array.isArray(body)||body.length>200||body.some(x=>!x||typeof x!=='object'||Array.isArray(x)))throw fault();
  if(op==='read_photo'){
   if(body.length>1)throw fault();
   for(const row of body){if(!['image/jpeg','image/png','image/webp'].includes(row.mime)||typeof row.data!=='string'||row.data.length>4194304||! /^[A-Za-z0-9+/]+={0,2}$/.test(row.data))throw fault();const b=Buffer.from(row.data,'base64');if(!b.length||b.length>3145728||b.toString('base64')!==row.data)throw fault();row.data=b}
  }
  return {rows:body};
 };
}

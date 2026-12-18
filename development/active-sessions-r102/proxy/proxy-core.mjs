// R102 isolated proposal. Not deployed. No signed URL ever returned.
const BUCKET_LIMITS=Object.freeze({receipts:10*1024*1024,'mmh-feedback':5*1024*1024,'mmh-business-assets':4*1024*1024});
const TYPES=Object.freeze({png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',gif:'image/gif',pdf:'application/pdf'});
const ORIGINS=new Set(['https://mmhvault.com','https://www.mmhvault.com']);
const NO_CACHE={'Cache-Control':'private, no-store, max-age=0','Pragma':'no-cache','X-Content-Type-Options':'nosniff','Vary':'Origin, Authorization'};
function headers(origin){return {...NO_CACHE,...(ORIGINS.has(origin)?{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS'}:{})};}
function safePath(bucket,path){
 if(!Object.hasOwn(BUCKET_LIMITS,bucket)||typeof path!=='string'||path.length>512||path.length<3||/[\\\u0000-\u001f\u007f]/u.test(path))return null;
 const pieces=path.split('/');if(pieces.length<2||pieces.some(p=>p===''||p==='.'||p==='..'))return null;
 const ext=pieces.at(-1).split('.').at(-1).toLowerCase();
 if(!Object.hasOwn(TYPES,ext))return null;
 if(bucket==='mmh-business-assets'&&ext!=='png')return null;
 if(bucket==='mmh-feedback'&&!['png','jpeg','jpg','webp'].includes(ext))return null;
 return {encoded:pieces.map(encodeURIComponent).join('/'),type:TYPES[ext],limit:BUCKET_LIMITS[bucket]};
}
async function boundedBytes(response,limit){
 if(!response.ok||!response.body)throw Error('upstream');
 const declared=response.headers.get('content-length');
 if(declared&&(!/^\d+$/.test(declared)||Number(declared)>limit))throw Error('too large');
 const reader=response.body.getReader();const chunks=[];let size=0;
 try{while(true){const n=await reader.read();if(n.done)break;size+=n.value.byteLength;if(size>limit)throw Error('too large');chunks.push(n.value);}}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 const out=new Uint8Array(size);let offset=0;for(const chunk of chunks){out.set(chunk,offset);offset+=chunk.length;}return out;
}
export function makePrivateFileHandler({baseUrl,publishableKey,serviceRoleKey,fetchImpl=fetch,nonce=()=>crypto.randomUUID()}){
 const base=new URL(baseUrl);if(base.protocol!=='https:'||base.username||base.password||base.pathname!=='/'||base.search||base.hash||!publishableKey||!serviceRoleKey)throw Error('invalid server configuration');
 const authz=async(token,bucket,path)=>{
   const q=await fetchImpl(new URL('/rest/v1/rpc/mmh_r102_can_read_private_file',base),{method:'POST',headers:{apikey:publishableKey,Authorization:token,'Content-Type':'application/json','Cache-Control':'no-store'},body:JSON.stringify({p_bucket:bucket,p_path:path}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
   return q.ok&&(await q.json())===true;
 };
 return async req=>{
 const origin=req.headers.get('origin')||'',h=headers(origin);
 const deny=(status)=>new Response(null,{status,headers:h});
 if(origin&&!ORIGINS.has(origin))return deny(403);
 if(req.method==='OPTIONS')return deny(204);
 if(req.method!=='POST')return deny(405);
 const token=req.headers.get('authorization')||'';
 if(!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)||token.length>16384)return deny(401);
 try{
  const raw=await boundedBytes(new Response(req.body,{headers:req.headers}),4096);
  const input=JSON.parse(new TextDecoder().decode(raw));
  if(!input||typeof input.bucket!=='string')return deny(400);
  const path=safePath(input.bucket,input.path);if(!path)return deny(400);
  if(!await authz(token,input.bucket,input.path))return deny(403);
  const url=new URL('/storage/v1/object/authenticated/'+encodeURIComponent(input.bucket)+'/'+path.encoded,base);
  url.searchParams.set('r102nonce',nonce());
  // Never send the service-role credential or upstream URL to the browser.
  const upstream=await fetchImpl(url,{method:'GET',headers:{apikey:serviceRoleKey,Authorization:'Bearer '+serviceRoleKey,'Cache-Control':'no-store, no-cache'},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
  const bytes=await boundedBytes(upstream,path.limit);
  // Check again after fetching; any failed/removed session returns no file bytes.
  if(!await authz(token,input.bucket,input.path))return deny(403);
  return new Response(bytes,{status:200,headers:{...h,'Content-Type':path.type,'Content-Length':String(bytes.length),'Content-Security-Policy':"default-src 'none'; sandbox"}});
 }catch{return deny(403);}
 };
}

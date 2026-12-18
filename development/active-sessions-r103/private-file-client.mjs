// R103 candidate. Not loaded by production. Client state is not authorization.
export function sessionKey(session){
 try{
 const part=session.access_token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
 const claims=JSON.parse(atob(part.padEnd(Math.ceil(part.length/4)*4,'=')));
 if(claims.sub!==session.user.id||!/^[-0-9a-f]{36}$/i.test(claims.session_id))return null;
 return session.user.id+':'+claims.session_id.toLowerCase();
 }catch{return null;}
}
const MAX={'receipts':10*1024*1024,'mmh-feedback':5*1024*1024,'mmh-business-assets':4*1024*1024};
const TOKEN_TYPE=/^(?:image\/(?:png|jpeg|webp|gif)|application\/pdf)$/i;
export function createPrivateFileClient({client,endpoint,apiKey,fetchImpl=fetch,createUrl=URL.createObjectURL.bind(URL),revokeUrl=URL.revokeObjectURL.bind(URL)}){
 const target=new URL(endpoint);
 if(target.protocol!=='https:'||target.username||target.password||target.hash||target.search||!apiKey)throw Error('invalid proxy configuration');
 const leases=new Set(),pending=new Set();let epoch=0,closed=false,identity=null;
 const drop=()=>{epoch++;for(const c of pending)c.abort();for(const l of [...leases])l.release();};
 const syncIdentity=key=>{if(identity!==key){identity=key;drop();}};
 const readSession=async()=>{const {data,error}=await client.auth.getSession();if(error)throw Error('Session unavailable');const session=data?.session;const key=sessionKey(session);if(!key)throw Error('Session unavailable');return {session,key};};
 const subscription=client.auth.onAuthStateChange?.((event,session)=>{
   if(event==='SIGNED_OUT'||event==='USER_DELETED'){identity=null;drop();return;}
   if(event==='SIGNED_IN'||event==='TOKEN_REFRESHED'||event==='INITIAL_SESSION'||event==='USER_UPDATED')syncIdentity(sessionKey(session));
 });
 return {
 async open(bucket,path){
  if(closed||!Object.hasOwn(MAX,bucket)||typeof path!=='string'||path.length>512||!path.includes('/'))throw Error('Invalid attachment');
  const {session,key}=await readSession();if(closed)throw Error('Attachment client closed');
  syncIdentity(key);const e=epoch,abort=new AbortController();pending.add(abort);
  let timeout=setTimeout(()=>abort.abort(),20000);
  const stillCurrent=()=>!closed&&epoch===e&&identity===key&&!abort.signal.aborted;
  try{
   const res=await fetchImpl(target,{method:'POST',headers:{apikey:apiKey,Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify({bucket,path}),cache:'no-store',redirect:'error',signal:abort.signal});
   if(!res.ok||!stillCurrent())throw Error('Attachment unavailable');
   if(!/\bno-store\b/i.test(res.headers.get('cache-control')||''))throw Error('Unsafe attachment response');
   const type=(res.headers.get('content-type')||'').split(';')[0].trim();if(!TOKEN_TYPE.test(type))throw Error('Invalid attachment type');
   const length=res.headers.get('content-length');if(length&&(!/^\d+$/.test(length)||Number(length)>MAX[bucket]))throw Error('Attachment too large');
   if(!res.body)throw Error('Attachment unavailable');
   const reader=res.body.getReader(),chunks=[];let size=0;
   try{for(;;){const item=await reader.read();if(item.done)break;if(!stillCurrent())throw Error('Attachment cancelled');size+=item.value.byteLength;if(size>MAX[bucket])throw Error('Attachment too large');chunks.push(item.value);}}
   finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
   const after=await readSession();if(!stillCurrent()||after.key!==key)throw Error('Session changed');
   const url=createUrl(new Blob(chunks,{type}));
   let released=false;const lease={url,type,release(){if(released)return;released=true;leases.delete(lease);revokeUrl(url);}};leases.add(lease);return lease;
  }finally{clearTimeout(timeout);pending.delete(abort);}
 },
 invalidate(){identity=null;drop();},
 dispose(){closed=true;identity=null;drop();subscription?.data?.subscription?.unsubscribe?.();}
 };
}

// Server-only staging transport. No credential, deployment or trusted-IP inference.
const project='ldivswlhtgmznzwhzsoi';
const endpoint='https://'+project+'.supabase.co/functions/v1/mmh-cs-v013-staff-qa';
const allowed=new Set(['origin','content-type','x-mmh-gateway-proof','cookie']);
const fail=()=>{throw Error('staff_transport_unavailable')};
function publicJwt(token,now){
 if(typeof token!=='string'||token.length>4096||!/^[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+$/.test(token))fail();
 // Configuration sanity only; the platform must independently verify the signature.
 const [h,p]=token.split('.'),header=JSON.parse(Buffer.from(h,'base64url').toString('utf8')),claims=JSON.parse(Buffer.from(p,'base64url').toString('utf8'));
 if(header?.alg!=='HS256'||claims?.role!=='anon'||claims.ref!==project||!Number.isSafeInteger(claims.exp)||claims.exp<=Math.floor(now/1000))fail();
 return token;
}
export function createCloudflareStaffTransport({enabled=false,approvedRuntime=false,origin,readPublicJwt,fetcher,clock=Date.now}={}){
 const ready=enabled===true&&approvedRuntime===true&&typeof origin==='string'&&/^https:\/\/[a-z0-9.-]+$/.test(origin)&&[readPublicJwt,fetcher,clock].every(f=>typeof f==='function');
 return async function sendToEdge(url,init){
  if(!ready||url!==endpoint||init?.method!=='POST'||init.redirect!=='error'||!(init.headers instanceof Headers)||!(init.body instanceof Uint8Array)||init.body.byteLength>8192||!(init.signal instanceof AbortSignal)||init.signal.aborted)fail();
  let abort;
  try{
   const h=init.headers;
   if([...h.keys()].some(k=>!allowed.has(k))||h.get('Origin')!==origin||h.get('Content-Type')!=='application/json'||!h.get('X-MMH-Gateway-Proof')||h.get('X-MMH-Gateway-Proof').length>2048||(h.get('Cookie')||'').length>8192)fail();
   const now=clock();if(!Number.isSafeInteger(now))fail();
   const token=publicJwt(readPublicJwt(),now),headers=new Headers(h);
   headers.set('Authorization','Bearer '+token);headers.set('apikey',token);
   const cancelled=new Promise((_,reject)=>{abort=()=>reject(Error('staff_transport_unavailable'));init.signal.addEventListener('abort',abort,{once:true});if(init.signal.aborted)abort()});
   // Never follow redirects or retry a request after an uncertain result.
   const res=await Promise.race([cancelled,Promise.resolve().then(()=>{if(init.signal.aborted)fail();return fetcher(endpoint,{method:'POST',headers,body:init.body,redirect:'error',cache:'no-store',signal:init.signal})})]);
   if(init.signal.aborted||!(res instanceof Response)||res.redirected||res.status>=300&&res.status<400)fail();
   return res;
  }catch{fail()}finally{if(abort)init.signal.removeEventListener('abort',abort)}
 };
}

// No token storage, display, logs, or automatic retries. Probe carries no credential.
const adminOrigin='https://mmhvault.com';
const endpoint='https://mmhvault-email-v020-binding-test.myintmoehein0115024.workers.dev/email/auth-check';
const stages=new Set(['CONFIG_DISABLED','METHOD_DENIED','BODY_DENIED','BEARER_REQUIRED','CLOCK_INVALID','CLAIM_FAILED','GRANT_UNAVAILABLE','FINISH_FAILED','IDENTITY_DENIED']);
function stage(r){const v=r.headers.get('x-mmh-auth-stage');return stages.has(v)?v:'RESPONSE_INVALID'}
export function createAdminEmailSessionBridge({client,pageOrigin,fetcher=fetch,onStatus=()=>{}}={}){
 if(pageOrigin!==adminOrigin||typeof client?.auth?.getSession!=='function'||typeof client.auth.onAuthStateChange!=='function')throw Error('UNTRUSTED_ADMIN_CONTEXT');
 let epoch=0,active=null,disposed=false,spent=false;const emit=s=>{try{onStatus(s)}catch{}};
 function invalidate(){epoch++;active?.abort();active=null;emit('idle')}
 const {data:{subscription}}=client.auth.onAuthStateChange(()=>invalidate());
 async function verify(){
  if(disposed||active||spent)return false;
  spent=true;const g=++epoch,c=new AbortController();active=c;emit('checking');let failure='PROBE_TRANSPORT';
  const send=authorization=>fetcher(endpoint,{method:'POST',headers:{authorization},credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',signal:c.signal});
  try{
   const probe=await send('Bearer diagnostic-probe');if(g!==epoch||c.signal.aborted)return false;
   if(probe.status!==401||stage(probe)!=='BEARER_REQUIRED'){failure=stage(probe);throw Error('PROBE_DENIED')}
   failure='SESSION_UNAVAILABLE';const {data,error}=await client.auth.getSession();const token=data?.session?.access_token;
   if(g!==epoch||c.signal.aborted)return false;
   if(error||typeof token!=='string'||token.length>8192||!/^([A-Za-z0-9_-]+\.){2}[A-Za-z0-9_-]+$/.test(token))throw Error('SESSION_REQUIRED');
   failure='AUTH_TRANSPORT';const r=await send('Bearer '+token);if(g!==epoch||c.signal.aborted)return false;
   failure=stage(r);if(r.status!==200||r.headers.get('x-mmh-auth-stage')!=='AUTH_VERIFIED'||!/^application\/json(?:;|$)/i.test(r.headers.get('content-type')||''))throw Error('VERIFY_DENIED');
   failure='RESPONSE_INVALID';const reader=r.body?.getReader();if(!reader)throw Error('RESPONSE_REQUIRED');let size=0,raw='';const d=new TextDecoder('utf-8',{fatal:true});try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>512)throw Error('RESPONSE_LIMIT');raw+=d.decode(value,{stream:true})}raw+=d.decode()}finally{try{await reader.cancel()}catch{}reader.releaseLock()}
   const v=JSON.parse(raw);if(g!==epoch||c.signal.aborted)return false;
   if(v?.verified!==true||v.mode!=='auth-only'||v.mailConnected!==false||Object.keys(v).length!==3)throw Error('VERIFY_DENIED');
   emit('verified');return true;
  }catch{if(g===epoch)emit(failure);return false}finally{if(g===epoch)active=null}
 }
 return Object.freeze({verify,dispose(){disposed=true;invalidate();subscription.unsubscribe()}});
}

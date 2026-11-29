// Intended only for an approved same-origin Admin build. Never load on the public demo.
const adminOrigin='https://mmhvault.com';
const endpoint='https://mmhvault-email-v020-binding-test.myintmoehein0115024.workers.dev/email/auth-check';
export function createAdminEmailSessionBridge({client,pageOrigin,fetcher=fetch,onStatus=()=>{}}={}){
 if(pageOrigin!==adminOrigin||typeof client?.auth?.getSession!=='function'||typeof client.auth.onAuthStateChange!=='function')throw Error('UNTRUSTED_ADMIN_CONTEXT');
 let epoch=0,active=null,disposed=false;const emit=s=>{try{onStatus(s)}catch{}};
 function invalidate(){epoch++;active?.abort();active=null;emit('idle')}
 const {data:{subscription}}=client.auth.onAuthStateChange(()=>invalidate());
 async function verify(){
  if(disposed||active)return false;
  const g=++epoch,c=new AbortController();active=c;emit('checking');
  try{
   const {data,error}=await client.auth.getSession();const s=data?.session,token=s?.access_token;
   if(error||g!==epoch||c.signal.aborted||typeof token!=='string'||token.length>8192||!/^([A-Za-z0-9_-]+\.){2}[A-Za-z0-9_-]+$/.test(token))throw Error('SESSION_REQUIRED');
   const r=await fetcher(endpoint,{method:'POST',headers:{authorization:'Bearer '+token},credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',signal:c.signal});
   if(g!==epoch||c.signal.aborted) return false;
   if(r.status!==200||!/^application\/json(?:;|$)/i.test(r.headers.get('content-type')||''))throw Error('VERIFY_DENIED');
   const reader=r.body?.getReader();if(!reader)throw Error('RESPONSE_REQUIRED');let size=0,raw='';const d=new TextDecoder('utf-8',{fatal:true});try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>512)throw Error('RESPONSE_LIMIT');raw+=d.decode(value,{stream:true})}raw+=d.decode()}finally{try{await reader.cancel()}catch{}reader.releaseLock()}
   const v=JSON.parse(raw);if(g!==epoch||c.signal.aborted)return false;
   if(v?.verified!==true||v.mode!=='auth-only'||v.mailConnected!==false||Object.keys(v).length!==3)throw Error('VERIFY_DENIED');
   emit('verified');return true;
  }catch{if(g===epoch)emit('denied');return false}finally{if(g===epoch)active=null}
 }
 return Object.freeze({verify,dispose(){disposed=true;invalidate();subscription.unsubscribe()}});
}

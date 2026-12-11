// Closed staging-only adapter for a FUTURE approved self-bound authority RPC.
// The endpoint does not exist yet. No caller-provided subject/session arguments
// are transmitted; the database must bind these to the verified JWT itself.
// No legacy recovery helper calls, secret keys or production fallback.
const project='https://ldivswlhtgmznzwhzsoi.supabase.co';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const jwt=x=>typeof x==='string'&&x.length<=8192&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(x);
const deny=()=>({verified:false});
function createStagingLiveAuthority({enabled=false,approvedAdmin=false,reviewedIsolation=false,approvedAuthorityEndpoint=false,createClient,publishableKey}={}){
 const ready=enabled===true&&approvedAdmin===true&&reviewedIsolation===true&&approvedAuthorityEndpoint===true&&typeof createClient==='function'&&typeof publishableKey==='string'&&/^sb_publishable_[A-Za-z0-9_-]{20,100}$/.test(publishableKey);
 return async function check({accessToken,subject,sessionId}={}){
  if(!ready||!jwt(accessToken)||!uuid(subject)||!uuid(sessionId))return deny();
  try{
   const c=createClient(project,publishableKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{headers:{Authorization:'Bearer '+accessToken}}});
   if(typeof c?.rpc!=='function')return deny();
   const a=await c.rpc('mmh_cs_v013_self_authority');
   const v=a?.data;
   if(a?.error||!v||Array.isArray(v)||Object.keys(v).sort().join(',')!=='aal,active,sessionId,subject,verified'||v.verified!==true||v.active!==true||v.aal!==2||v.subject!==subject||v.sessionId!==sessionId)return deny();
   return {verified:true,active:true,aal:2,subject,sessionId};
  }catch{return deny()}
 };
}
export {createStagingLiveAuthority};

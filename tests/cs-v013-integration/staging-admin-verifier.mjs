// Staging-only Admin identity verifier. Not an authentication migration or deployed endpoint.
// SDK client factory must be the reviewed pinned Supabase SDK; fresh client per request.
// checkLiveAuthority is a mandatory independent server-side session/role check.
// Never trust browser claims, user_metadata, cached authorization or caller supplied Admin IDs.
const url='https://ldivswlhtgmznzwhzsoi.supabase.co',issuer=url+'/auth/v1';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const jwt=x=>typeof x==='string'&&x.length<=8192&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(x);
const audience=x=>x==='authenticated'||Array.isArray(x)&&x.length===1&&x[0]==='authenticated';
const denied=()=>({verified:false});
function createStagingAdminVerifier({enabled=false,approvedAdmin=false,reviewedIsolation=false,createClient,publishableKey,checkLiveAuthority,clock=Date.now}={}){
 const ready=enabled===true&&approvedAdmin===true&&reviewedIsolation===true&&typeof createClient==='function'&&typeof checkLiveAuthority==='function'&&typeof clock==='function'&&typeof publishableKey==='string'&&/^sb_publishable_[A-Za-z0-9_-]{20,100}$/.test(publishableKey);
 return async function verifyAdmin(context){
  // Authorization extracted by trusted HTTP boundary, never from the JSON request.
  if(!ready||context?.trustedBoundary!==true||!jwt(context.accessToken))return denied();
  const token=context.accessToken;
  try{
   const client=createClient(url,publishableKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
   if(typeof client?.auth?.getClaims!=='function'||typeof client.auth.getUser!=='function')return denied();
   const verified=await client.auth.getClaims(token);
   const c=verified?.data?.claims;
   const now=Math.floor(clock()/1000);
   if(verified?.error||!c||!Number.isSafeInteger(now)||c.iss!==issuer||!audience(c.aud)||c.role!=='authenticated'||c.aal!=='aal2'||c.is_anonymous!==false||!uuid(c.sub)||!uuid(c.session_id)||!Number.isSafeInteger(c.exp)||!Number.isSafeInteger(c.iat)||c.exp<=now||c.iat>now+5||c.iat>=c.exp)return denied();
   // Deliberately require recent actual second-factor authentication, not a recently refreshed token.
   if(!Array.isArray(c.amr)||!c.amr.some(a=>a?.method==='totp'&&Number.isSafeInteger(a.timestamp)&&a.timestamp<=now+5&&a.timestamp>=now-300))return denied();
   const user=await client.auth.getUser(token);
   if(user?.error||user?.data?.user?.id!==c.sub||user.data.user.is_anonymous!==false)return denied();
   // Must verify that exact session is currently active, the staff Admin entitlement
   // is current and the live factor assurance is still AAL2. A missing RPC or unknown
   // result denies; no production project fallback and no broad privilege key.
   const live=await checkLiveAuthority({accessToken:token,subject:c.sub,sessionId:c.session_id});
   const after=Math.floor(clock()/1000);
   if(!Number.isSafeInteger(after)||after<now||after>=c.exp||after-now>10||live?.verified!==true||live.active!==true||live.aal!==2||live.subject!==c.sub||live.sessionId!==c.session_id)return denied();
   if(!c.amr.some(a=>a?.method==='totp'&&a.timestamp>=after-300&&a.timestamp<=after+5))return denied();
   return {verified:true,active:true,aal:2,id:c.sub};
  }catch{return denied()}
 };
}
export {createStagingAdminVerifier};

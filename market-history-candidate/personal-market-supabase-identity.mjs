// Candidate only. No Supabase client, credentials, deployment, or network route provisioned here.
// auth must be a trusted server-side Supabase Auth client pinned to the expected project.
// sessionActive must independently check the current session in the trusted server store.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const jwt=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
export function createSupabaseIdentityVerifier({auth,expectedIssuer,sessionActive,clock=Date.now}={}){
 const configured=typeof expectedIssuer==='string'&&/^https:\/\/[a-z0-9-]+\.supabase\.co\/auth\/v1$/.test(expectedIssuer)&&typeof auth?.getClaims==='function'&&typeof auth?.getUser==='function'&&typeof sessionActive==='function';
 return async token=>{
  if(!configured||typeof token!=='string'||token.length>8185||!jwt.test(token))return null;
  try{
   const verified=await auth.getClaims(token);
   const c=verified?.data?.claims;
   const now=Math.floor(clock()/1000);
   if(verified?.error||!c||c.iss!==expectedIssuer||c.aud!=='authenticated'||c.role!=='authenticated'||c.is_anonymous!==false||typeof c.sub!=='string'||!uuid.test(c.sub)||typeof c.session_id!=='string'||!uuid.test(c.session_id)||!Number.isSafeInteger(now)||!Number.isSafeInteger(c.exp)||c.exp<=now)return null;
   const result=await auth.getUser(token);
   const user=result?.data?.user;
   if(result?.error||user?.id!==c.sub||user.is_anonymous!==false)return null;
   if(await sessionActive({subject:c.sub,sessionId:c.session_id})!==true)return null;
   if(c.exp<=Math.floor(clock()/1000))return null;
   return {subject:c.sub};
  }catch{return null}
 };
}

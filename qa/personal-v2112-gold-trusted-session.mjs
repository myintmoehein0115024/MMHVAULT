// QA only — trusted session adapter, not an authentication endpoint.
// All three dependencies must be provided by the isolated trusted runner.
// Never use browser-supplied claims, localStorage or unverified JWT decoding.
// No secrets, network requests, database changes, or production authorization.
const ISSUER='https://ldivswlhtgmznzwhzsoi.supabase.co/auth/v1';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const jwt=/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/;
export function createTrustedQaVerifier({owner,email,auth,sessionActive,clock=Date.now}={}){
 if(!uuid.test(owner||'')||typeof email!=='string'||!/^[A-Za-z0-9._+-]*v117qa[A-Za-z0-9._+-]*@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/i.test(email)||typeof auth?.getClaims!=='function'||typeof auth?.getUser!=='function'||typeof sessionActive!=='function'||typeof clock!=='function')throw Error('trusted staging verifier configuration required');
 let closed=false;
 const verify=async authorization=>{
  if(closed||typeof authorization!=='string'||authorization.length>8192)return null;
  const token=jwt.exec(authorization)?.[1];if(!token)return null;
  try{
   const now=clock();if(!Number.isSafeInteger(now)||now<=0)return null;
   const verified=await auth.getClaims(token);const c=verified?.data?.claims;
   if(closed||verified?.error||!c||c.iss!==ISSUER||c.sub!==owner||c.aud!=='authenticated'||c.role!=='authenticated'||c.aal!=='aal2'||c.is_anonymous!==false||!uuid.test(c.session_id||'')||!Number.isSafeInteger(c.exp)||!Number.isSafeInteger(c.exp*1000)||c.exp*1000<=now)return null;
   const remote=await auth.getUser(token);const user=remote?.data?.user;
   if(closed||remote?.error||user?.id!==owner||user?.is_anonymous!==false||typeof user.email!=='string'||user.email.toLowerCase()!==email.toLowerCase())return null;
   if(await sessionActive({subject:owner,sessionId:c.session_id,issuer:ISSUER})!==true)return null;
   const after=clock();if(closed||!Number.isSafeInteger(after)||after<now||c.exp*1000<=after)return null;
   return Object.freeze({subject:owner,issuer:ISSUER,aal:'aal2',active:true,expiresAt:c.exp*1000});
  }catch{return null}
 };
 return Object.freeze({verify,close(){closed=true}});
}

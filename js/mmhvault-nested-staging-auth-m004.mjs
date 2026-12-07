/* Server-only candidate; no SDK instance, credentials, listener or deployment. */
export function createM004VerifiedSession({enabled=false,expectedProject,runtimeProject,auth,now=()=>Date.now()/1000}={}){
 const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
 if(!enabled)return async()=>null;
 if(typeof expectedProject!=="string"||!/^[a-z0-9]{20}$/.test(expectedProject)||runtimeProject!==expectedProject||typeof auth?.getClaims!=="function"||typeof auth?.getUser!=="function")throw Error("Staging auth configuration required");
 const issuer="https://"+expectedProject+".supabase.co/auth/v1";
 return async token=>{
  if(typeof token!=="string"||token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))return null;
  try{
   // The injected server SDK must be created from the independently pinned
   // staging project URL. Never use decoded, unverified claims or getSession.
   const verified=await auth.getClaims(token);
   const c=verified?.data?.claims;
   const valid=()=>!verified?.error&&c?.iss===issuer&&c.aud==="authenticated"&&c.role==="authenticated"&&c.aal==="aal2"&&c.is_anonymous===false&&uuid(c.sub)&&uuid(c.session_id)&&Number.isSafeInteger(c.exp)&&c.exp>now()&&Number.isSafeInteger(c.iat)&&c.iat<=now()+5;
   if(!valid())return null;
   const fresh=await auth.getUser(token);
   if(fresh?.error||fresh?.data?.user?.id!==c.sub||fresh?.data?.user?.is_anonymous!==false||!valid())return null;
   // active here means authenticated candidate, not proof of an unrevoked DB
   // session. The gate separately checks that session inside its transaction.
   return Object.freeze({project:expectedProject,userId:c.sub,sessionId:c.session_id,aal:"aal2",active:true,expiresAt:c.exp});
  }catch{return null}
 };
}
export function createM004SessionCheck({enabled=false,expectedProject,now=()=>Date.now()/1000}={}){
 if(!enabled)return async()=>false;
 if(typeof expectedProject!=="string"||!/^[a-z0-9]{20}$/.test(expectedProject))throw Error("Staging project required");
 return async(c,s)=>{
  const valid=()=>s?.project===expectedProject&&s.active===true&&s.aal==="aal2"&&Number.isSafeInteger(s.expiresAt)&&s.expiresAt>now();
  if(!valid())return false;
  // Private function is a proposed narrow boundary, not installed. Missing
  // function/permissions fails closed. No general auth-table reads by runtime.
  try{
   const r=await c.query("SELECT m004_staging_candidate.session_active($1::uuid,$2::uuid,$3::bigint) AS active",[s.userId,s.sessionId,String(s.expiresAt)]);
   return r?.rows?.length===1&&r.rows[0].active===true&&valid();
  }catch{return false}
 };
}

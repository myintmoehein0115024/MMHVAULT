/* M004 existing Auth read-only staging acceptance. Default closed, no deployment.
 * Operator must independently designate existing synthetic identities and use the
 * exact staging SDK client with the public/anon key, normal Auth, and no elevated
 * credentials. This is a read-only acceptance probe, not an authorization layer.
 * Never log or return UUIDs, emails, sessions, keys or configuration values.
 */
const STAGING='https://ldivswlhtgmznzwhzsoi.supabase.co';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const synthetic=x=>typeof x==='string'&&/^[^@\s]*v117qa[^@\s]*@[^@\s]+\.[^@\s]+$/i.test(x);
const blocked=r=>!!r&&r.data===null&&(!r.error||r.error.code==='42501');
export function createM004ExistingAuthReadiness({enabled=false,projectUrl,client,approvedOwner,approvedEmail,otherOwner,mode='aal2',now=Date.now,expiresAt}={}){
 if(enabled!==true)return Object.freeze({enabled:false,run:async()=>({status:'disabled'})});
 const valid=projectUrl===STAGING&&client?.supabaseUrl===STAGING&&typeof client?.from==='function'&&typeof client?.auth?.getUser==='function'&&typeof client?.auth?.mfa?.getAuthenticatorAssuranceLevel==='function'&&uuid(approvedOwner)&&uuid(otherOwner)&&approvedOwner.toLowerCase()!==otherOwner.toLowerCase()&&synthetic(approvedEmail)&&['aal1','aal2'].includes(mode)&&typeof now==='function'&&Number.isSafeInteger(expiresAt)&&expiresAt>now()&&expiresAt-now()<=600000;
 if(!valid)throw Error('Staging readiness scope unavailable');
 let attempted=false;
 const owner=approvedOwner.toLowerCase(),other=otherOwner.toLowerCase();
 const windowOpen=()=>{if(now()>=expiresAt)throw Error('Window ended')};
 const authenticate=async()=>{
  windowOpen();
  const u=await client.auth.getUser();windowOpen();
  if(u?.error||u?.data?.user?.id?.toLowerCase()!==owner||u.data.user.email?.toLowerCase()!==approvedEmail.toLowerCase()||u.data.user.app_metadata?.mmhvault_auth_kind==='v2_auth_qa')throw Error('Identity unavailable');
  const a=await client.auth.mfa.getAuthenticatorAssuranceLevel();windowOpen();
  if(a?.error||a?.data?.currentLevel!==mode||a?.data?.nextLevel!=='aal2')throw Error('Assurance unavailable');
 };
 async function run(){
  if(attempted)return {status:'already-attempted'};attempted=true;
  try{
   await authenticate();
   const own=await client.from('personal_configuration').select('user_id,subcategories_m004').eq('user_id',owner).maybeSingle();
   await authenticate();
   if(mode==='aal1')return {status:blocked(own)?'aal1-denied':own?.error||!own?.data?'unverified':'aal1-readable'};
   if(own?.error||!own?.data)return {status:'own-row-unverified'};
   if(own.data.user_id!==owner||!Object.hasOwn(own.data,'subcategories_m004')||own.data.subcategories_m004!==null)return {status:'closed-field-unverified'};
   // Cross-owner probe requests only the owner column, not config or finance.
   const foreign=await client.from('personal_configuration').select('user_id').eq('user_id',other).maybeSingle();
   await authenticate();
   return {status:blocked(foreign)?'own-closed-and-cross-owner-denied':foreign?.error||!foreign?.data?'unverified':'cross-owner-readable'};
  }catch{return {status:'unverified'}}
 }
 return Object.freeze({enabled:true,run});
}

/* Read-only staging acceptance controller, unmounted, default closed.
 * Host must independently verify designated synthetic identity and exact staging
 * client; no production client, credential logging, persistent session or writes. */
const STAGING='https://ldivswlhtgmznzwhzsoi.supabase.co';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const synthetic=x=>typeof x==='string'&&/^[^@\s]*v117qa[^@\s]*@[^@\s]+\.[^@\s]+$/i.test(x);
const fail=()=>{throw Error('Staging readiness unavailable')};
export function createReadiness({enabled=false,projectUrl,approvedOwner,approvedEmail,client,now=Date.now,expiresAt}={}){
 if(enabled!==true)return Object.freeze({enabled:false});
 if(projectUrl!==STAGING||!uuid(approvedOwner)||!synthetic(approvedEmail)||!client?.auth?.mfa||typeof client.from!=='function'||typeof now!=='function'||!Number.isSafeInteger(expiresAt)||expiresAt<=now()||expiresAt-now()>600000)fail();
 let phase='idle',busy=false,attempted=false,factor=null,logoutAttempted=false;
 const scope=()=>{if(now()>=expiresAt)fail()};
 const owned=u=>u?.id===approvedOwner&&typeof u.email==='string'&&u.email.toLowerCase()===approvedEmail.toLowerCase()&&u.app_metadata?.mmhvault_auth_kind!=='v2_auth_qa';
 async function run(fn){if(busy)fail();busy=true;try{scope();return await fn()}catch{phase='unverified';factor=null;return {status:phase}}finally{busy=false}}
 async function login(email,password){
  if(phase!=='idle'||attempted||typeof email!=='string'||email.toLowerCase()!==approvedEmail.toLowerCase()||typeof password!=='string'||!password)fail();
  return run(async()=>{
   attempted=true;
   const v=await client.auth.signInWithPassword({email,password});scope();
   if(v?.error||!owned(v?.data?.user))fail();
   const l=await client.auth.mfa.getAuthenticatorAssuranceLevel();scope();
   if(l?.error||l?.data?.nextLevel!=='aal2')fail();
   // A fresh login must verify the existing TOTP; never accept an AAL1 shortcut.
   if(l.data.currentLevel!=='aal1')fail();
   const f=await client.auth.mfa.listFactors();scope();
   const list=f?.data?.totp;
   if(f?.error||!Array.isArray(list))fail();
   const verified=list.filter(x=>x?.status==='verified'&&uuid(x.id));
   if(verified.length!==1)fail();
   factor=verified[0].id;phase='mfa-required';return {status:phase};
  });
 }
 async function verify(code){
  if(phase!=='mfa-required'||!factor||typeof code!=='string'||!/^\d{6}$/.test(code))fail();
  return run(async()=>{
   const id=factor;factor=null;phase='verifying';
   const v=await client.auth.mfa.challengeAndVerify({factorId:id,code});scope();if(v?.error)fail();
   const l=await client.auth.mfa.getAuthenticatorAssuranceLevel();scope();
   if(l?.error||l?.data?.currentLevel!=='aal2'||l?.data?.nextLevel!=='aal2')fail();
   const u=await client.auth.getUser();scope();if(u?.error||!owned(u?.data?.user))fail();
   const q=await client.from('personal_configuration').select('user_id,subcategories_m004').eq('user_id',approvedOwner).maybeSingle();scope();
   if(q?.error)fail();
   if(!q?.data){phase='no-config-row';return {status:phase}}
   if(q.data.user_id!==approvedOwner||!Object.hasOwn(q.data,'subcategories_m004')||q.data.subcategories_m004!==null)fail();
   phase='closed-column-confirmed';return {status:phase};
  });
 }
 async function close(){
  if(busy||logoutAttempted)fail();
  factor=null;busy=true;logoutAttempted=true;
  try{
   if(!attempted){phase='closed';return {status:phase}}
   const v=await client.auth.signOut({scope:'local'});
   phase=v?.error?'logout-unverified':'closed';return {status:phase};
  }catch{phase='logout-unverified';return {status:phase}}finally{busy=false}
 }
 return Object.freeze({enabled:true,login,verify,close,status:()=>phase});
}

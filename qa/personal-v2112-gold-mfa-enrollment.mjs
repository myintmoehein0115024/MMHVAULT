// QA only: prepare enrollment logic; not a deployed login page.
// A trusted runner must provide a staging-only SDK, network gate and exact owner.
// Secrets returned from enroll are private UI data, never logs, storage or Git.
const email='qa_gold_v2112@example.com';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function createGoldEnrollment({auth,owner}={}){
 if(!uuid.test(owner||'')||!auth?.mfa||typeof auth.getUser!=='function'||typeof auth.getSession!=='function'||typeof auth.signOut!=='function')throw Error('isolated Auth client required');
 let busy=false,closed=false,pending=null;
 async function identity(){
  if(closed)throw Error('closed');
  const remote=await auth.getUser(),session=await auth.getSession();
  const u=remote?.data?.user,s=session?.data?.session?.user;
  if(closed||remote?.error||session?.error||u?.id!==owner||s?.id!==owner||u?.email?.toLowerCase()!==email||s?.email?.toLowerCase()!==email||u?.is_anonymous!==false)throw Error('identity denied');
 }
 async function run(fn){
  if(closed||busy)throw Error('not available');
  busy=true;try{return await fn()}finally{busy=false}
 }
 async function start(){return run(async()=>{
  await identity();
  if(pending)throw Error('enrollment already pending');
  const list=await auth.mfa.listFactors();
  if(closed||list?.error||!Array.isArray(list?.data?.all))throw Error('factor inventory unavailable');
  if(list.data.all.length!==0)throw Error('existing factor requires reviewed sign-in or recovery');
  const result=await auth.mfa.enroll({factorType:'totp',friendlyName:'MMHVAULT Gold QA'});
  const f=result?.data;
  if(closed||result?.error||!uuid.test(f?.id||'')||typeof f?.totp?.qr_code!=='string'||!f.totp.qr_code)throw Error('enrollment unavailable');
  pending=f.id;
  // Display only in trusted private UI as an image, never raw SVG/HTML.
  return Object.freeze({qrCode:f.totp.qr_code});
 })}
 async function verify(code){return run(async()=>{
  if(!pending||typeof code!=='string'||!/^\d{6}$/.test(code))throw Error('challenge required');
  await identity();
  const result=await auth.mfa.challengeAndVerify({factorId:pending,code});
  if(closed||result?.error)throw Error('verification denied');
  await identity();
  const level=await auth.mfa.getAuthenticatorAssuranceLevel();
  if(closed||level?.error||level?.data?.currentLevel!=='aal2')throw Error('AAL2 required');
  pending=null;
  // This is enrollment completion, not application authorization.
  return Object.freeze({enrolled:true,aal:'aal2',appAccess:false});
 })}
 async function close(){closed=true;pending=null;const r=await auth.signOut({scope:'local'});return {signedOut:!r?.error}}
 return Object.freeze({start,verify,close});
}

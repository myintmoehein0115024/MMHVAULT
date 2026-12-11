// Server-only TOTP primitive and one-use verifier contract. No enrollment or actual secret store.
import {createHmac,timingSafeEqual} from 'node:crypto';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const stepOk=x=>Number.isSafeInteger(x)&&x>=0;
function totpCode(secret,step){
 if(!Buffer.isBuffer(secret)||secret.length!==20||!stepOk(step))throw Error('invalid_factor');
 const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(step));
 const mac=createHmac('sha1',secret).update(counter).digest();
 try{return String((mac.readUInt32BE(mac[19]&15)&0x7fffffff)%1000000).padStart(6,'0')}
 finally{mac.fill(0);counter.fill(0)}
}
function createStaffTotpVerifier({enabled=false,approvedMfa=false,loadClaimFactor,consumeStep}={}){
 const ready=enabled===true&&approvedMfa===true&&typeof loadClaimFactor==='function'&&typeof consumeStep==='function';
 const denied=()=>({verified:false});
 return async function verify({staffId,claim,code,ipKey}={}){
  if(!ready||!uuid(staffId)||!uuid(claim)||typeof code!=='string'||!/^\d{6}$/.test(code)||typeof ipKey!=='string'||!ipKey||ipKey.length>45)return denied();
  let factor,secret,provided;
  try{
   // Trusted store must bind the enabled staff, live claimed admission, IP,
   // account epoch, credential revision and active enrolled factor. Time from DB.
   // secret is an ephemeral decrypted Buffer owned by this call, not stored plaintext.
   factor=await loadClaimFactor({staffId,claim,ipKey});
   secret=factor?.secret;
   if(factor?.staffId!==staffId||factor?.claim!==claim||factor?.active!==true||!uuid(factor.factorId)||!Number.isSafeInteger(factor.version)||factor.version<1||!stepOk(factor.currentStep)||!Buffer.isBuffer(secret)||secret.length!==20)return denied();
   provided=Buffer.from(code,'ascii');code='';let match=null;
   // Accept the current or immediately previous 30-second step; no future step.
   for(const step of [factor.currentStep,Math.max(0,factor.currentStep-1)]){
    const expected=Buffer.from(totpCode(secret,step),'ascii');
    try{if(timingSafeEqual(provided,expected)&&match===null)match=step}finally{expected.fill(0)}
   }
   if(match===null)return denied();
   // Must atomically recheck claim/IP/factor version/staff/DB clock and advance
   // last accepted step only if strictly greater; commit before returning true.
   // A failure or uncertain commit never returns an authenticated result or retries.
   if(await consumeStep({staffId,claim,ipKey,factorId:factor.factorId,version:factor.version,step:match})!==true)return denied();
   return {verified:true,staffId,claim,aal:2};
  }catch{return denied()}
  finally{code='';if(Buffer.isBuffer(secret))secret.fill(0);provided?.fill(0)}
 };
}
export {totpCode,createStaffTotpVerifier};

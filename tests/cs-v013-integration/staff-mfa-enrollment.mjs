// Server-only isolated candidate. No HTTP route, runtime role, or configured key.
// Admin authorization and durable enrollment admission must be independently implemented.
// Provisioning material can only be delivered once over an approved no-store Admin channel.
import {randomBytes,randomUUID,createCipheriv,timingSafeEqual} from 'node:crypto';
import {aad,openFactor} from './pg-staff-totp-store.mjs';
import {totpCode} from './staff-totp-verifier.mjs';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const pos=x=>Number.isSafeInteger(x)&&x>0&&x<2147483647;
function base32(bytes){const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';let bits=0,value=0,out='';for(const v of bytes){value=(value<<8)|v;bits+=8;while(bits>=5){out+=alphabet[(value>>>(bits-5))&31];bits-=5}}if(bits)out+=alphabet[(value<<(5-bits))&31];return out}
function sealFactor({staffId,factorId,version,keyVersion,secret,key,nonce}){
 if(!Buffer.isBuffer(secret)||secret.length!==20||!Buffer.isBuffer(key)||key.length!==32||!Buffer.isBuffer(nonce)||nonce.length!==12)throw Error('invalid_factor');
 const c=createCipheriv('aes-256-gcm',key,nonce,{authTagLength:16});c.setAAD(aad(staffId,factorId,version,keyVersion));
 return {ciphertext:Buffer.concat([c.update(secret),c.final()]),nonce:Buffer.from(nonce),tag:c.getAuthTag()};
}
function createStaffMfaEnrollment({enabled=false,fixtureOnly=false,approvedMfa=false,verifyAdmin,admit,store,readKey,keyVersion}={}){
 const ready=enabled===true&&fixtureOnly===true&&approvedMfa===true&&[verifyAdmin,admit,readKey].every(x=>typeof x==='function')&&pos(keyVersion)&&['stage','load','confirm','revoke'].every(k=>typeof store?.[k]==='function');
 const fail=()=>({ok:false,error:'enrollment_denied'});
 return async function handle(input,context){
  if(!ready||!input||!uuid(input.staffId)||!pos(input.epoch)||!['stage','confirm','revoke'].includes(input.action))return fail();
  let secret,key,provided;
  try{
   const admin=await verifyAdmin(context);
   if(admin?.verified!==true||admin.aal!==2||!uuid(admin.id)||admin.active!==true)return fail();
   const binding={adminId:admin.id,staffId:input.staffId,epoch:input.epoch};
   if(await admit({...binding,action:input.action})!==true)return fail();
   if(input.action==='stage'){
    if(!pos(input.version))return fail();
    const factorId=randomUUID(),version=input.version,nonce=randomBytes(12);secret=randomBytes(20);key=await readKey(keyVersion);
    const sealed=sealFactor({...binding,factorId,version,keyVersion,secret,key,nonce});
    if(await store.stage({...binding,factorId,version,keyVersion,...sealed})!=='staged')return fail();
    return {ok:true,stage:'staged-disabled',factorId,version,epoch:binding.epoch+1,provisioningSecret:base32(secret)};
   }
   if(!uuid(input.factorId))return fail();
   if(input.action==='revoke')return await store.revoke({...binding,factorId:input.factorId})==='revoked-disabled'?{ok:true,stage:'revoked-disabled'}:fail();
   if(!pos(input.version)||typeof input.code!=='string'||!/^\d{6}$/.test(input.code))return fail();
   const f=await store.load({...binding,factorId:input.factorId});
   if(f?.factorId!==input.factorId||f.version!==input.version||!pos(f.keyVersion)||!Number.isSafeInteger(f.currentStep)||f.currentStep<0)return fail();
   key=await readKey(f.keyVersion);secret=openFactor({...f,staffId:binding.staffId,key});
   provided=Buffer.from(input.code,'ascii');let step=null;
   for(const n of [f.currentStep,Math.max(0,f.currentStep-1)]){const expected=Buffer.from(totpCode(secret,n),'ascii');try{if(timingSafeEqual(provided,expected)&&step===null)step=n}finally{expected.fill(0)}}
   if(step===null)return fail();
   if(await store.confirm({...binding,factorId:f.factorId,version:f.version,step})!=='confirmed-disabled')return fail();
   return {ok:true,stage:'confirmed-disabled',epoch:binding.epoch+1};
  }catch{return fail()}
  finally{if(key&&Buffer.isBuffer(key))key.fill(0);if(secret&&Buffer.isBuffer(secret))secret.fill(0);provided?.fill(0)}
 };
}
export {createStaffMfaEnrollment,sealFactor,base32};

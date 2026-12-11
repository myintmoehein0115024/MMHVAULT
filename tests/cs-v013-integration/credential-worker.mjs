// Disabled server-side orchestration candidate; no real adapter or public route.
import {createCredentialCodec,validCredentialRecord} from './credential-codec.mjs';
export function createCredentialWorker({enabled=false,store}={}){
 const ready=enabled===true&&['reserve','claim','revalidate','finish'].every(k=>typeof store?.[k]==='function');
 const fail=code=>({ok:false,code});
 return async function run({operation,subject,actor,epoch,revision,permit,password}={}){
  if(!ready)return fail('closed');
  if(!['derive','verify'].includes(operation)||![subject,actor,permit].every(x=>typeof x==='string'&&x.length>0&&x.length<=64)||!Number.isSafeInteger(epoch)||epoch<1||!Number.isSafeInteger(revision)||revision<1||typeof password!=='string'||!password||Buffer.byteLength(password,'utf8')>256||(operation==='derive'&&Array.from(password).length<12))return fail('invalid');
  const binding=Object.freeze({operation,subject,actor,epoch,revision,permit});let claimed=false,record;
  try{
   const reservation=await store.reserve(binding);if(reservation?.state!=='reserved')return fail('denied');
   // Only server-owned store results supply credential material. Never use a caller record.
   record=validCredentialRecord(reservation.record)?Object.freeze({...reservation.record}):null;
   const codec=createCredentialCodec({enabled:true,consumePermit:async()=>{const result=await store.claim(binding);claimed=result==='claimed';return claimed},revalidate:()=>store.revalidate(binding)});
   const result=await codec[operation]({subject,revision,permit,password,record});password='';
   // An uncertain claim is NOT permission to finalize or release another worker's slot.
   if(!claimed)return fail('denied');
   const payload=result.ok&&operation==='derive'&&validCredentialRecord(result.record)&&result.record.revision===revision?result.record:null;
   const ok=result.ok===true&&(operation==='verify'||payload!==null);
   const final=await store.finish(binding,{success:ok,record:payload});
   if(ok&&operation==='derive'&&final==='saved')return {ok:true,stage:'credential_saved_disabled'};
   if(ok&&operation==='verify'&&final==='password-verified-only')return {ok:true,stage:'password_verified_only'};
   return fail('denied');
  }catch{return fail('unavailable')}finally{password='';record=null}
 };
}

/* M004 existing personal_configuration transport candidate. Default closed, unmounted.
 * Existing authenticated client only; no credential provisioning or ledger mutation.
 * Server RLS/trigger and schema must be independently verified before activation. */
import {readM004Column,prepareM004ColumnChange,verifyM004ColumnReadback} from './mmhvault-nested-config-column-m004.mjs';
import {changeNestedConfig} from './mmhvault-nested-persistence-m004.mjs';
const fields='user_id,config,updated_at,subcategories_m004';
const fail=m=>{throw Error(m)};
const copy=x=>JSON.parse(JSON.stringify(x));
export function createM004ColumnTransport({enabled=false,db,scope,now=Date.now}={}){
 if(enabled!==true)return Object.freeze({enabled:false});
 if(typeof scope!=='function'||typeof now!=='function'||typeof db?.from!=='function'||typeof db?.auth?.getUser!=='function')fail('Missing existing client');
 let busy=false,pending=null;
 function identity(){
  const s=scope();
  if(!s?.ready||s.conflict||typeof s.owner!=='string'||!s.owner||s.configOwner!==s.owner||!Number.isSafeInteger(s.generation)||s.generation<0)fail('Owner scope unavailable');
  return {owner:s.owner,generation:s.generation};
 }
 function guard(s){const a=identity();if(a.owner!==s.owner||a.generation!==s.generation)fail('Session changed');}
 async function authenticate(s){guard(s);const v=await db.auth.getUser();guard(s);if(v?.error||v?.data?.user?.id!==s.owner)fail('Authenticated owner mismatch');}
 async function read(s){
  guard(s);const v=await db.from('personal_configuration').select(fields).eq('user_id',s.owner).maybeSingle();guard(s);
  if(v?.error||!v?.data)fail('Configuration row unavailable');
  readM004Column(v.data,s.owner);return copy(v.data);
 }
 function nextStamp(old){
  const prior=Date.parse(old),n=now();
  if(!Number.isSafeInteger(n)||!Number.isFinite(prior)||n<prior-300000)fail('Clock out of range');
  return new Date(Math.max(n,prior+1)).toISOString();
 }
 async function load(){if(busy||pending)fail('Resolve previous operation first');busy=true;try{const s=identity();await authenticate(s);return await read(s)}finally{busy=false}}
 async function manage({expectedStamp,expectedRevision,ids,action}={}){
  if(busy||pending)fail('Resolve previous operation first');busy=true;
  try{
   const s=identity();await authenticate(s);const row=await read(s);
   const current=readM004Column(row,s.owner);
   if(current.stamp!==expectedStamp||current.nested.revision!==expectedRevision)return {status:'conflict'};
   const next=changeNestedConfig(current.nested,s.owner,current.graph,ids,action);
   const prepared=prepareM004ColumnChange({owner:s.owner,row,expectedStamp,expectedRevision,candidate:next});
   const updatedAt=nextStamp(expectedStamp);guard(s);
   // Preserve the original config, timestamp CAS, and nested version CAS.
   let q=db.from('personal_configuration').update({...prepared.patch,updated_at:updatedAt}).eq('user_id',s.owner).eq('updated_at',expectedStamp);
   q=prepared.expectedNull?q.is('subcategories_m004',null):q.eq('subcategories_m004->>revision',String(expectedRevision));
   pending={s,prepared,updatedAt};
   try{
    const result=await q.select('user_id,updated_at').maybeSingle();guard(s);
    if(result?.error)return {status:'unverified'};
    if(!result?.data){pending=null;return {status:'conflict'}}
    if(result.data.user_id!==s.owner||Date.parse(result.data.updated_at)!==Date.parse(updatedAt))return {status:'unverified'};
    const confirmed=await read(s);
    if(Date.parse(confirmed.updated_at)!==Date.parse(updatedAt)||!verifyM004ColumnReadback({owner:s.owner,prepared,row:confirmed}))return {status:'unverified'};
    pending=null;return {status:'verified',row:confirmed};
   }catch{return {status:'unverified'}}
  }finally{busy=false}
 }
 async function recover(){
  if(busy||!pending)fail('No pending operation');
  const {s,prepared,updatedAt}=pending;busy=true;
  try{
   await authenticate(s);const row=await read(s);
   if(Date.parse(row.updated_at)===Date.parse(updatedAt)&&verifyM004ColumnReadback({owner:s.owner,prepared,row})){pending=null;return {status:'verified',row}}
   return {status:'unverified'};
  }catch{return {status:'unverified'}}finally{busy=false}
 }
 return Object.freeze({enabled:true,load,manage,recover,hasPending:()=>!!pending});
}

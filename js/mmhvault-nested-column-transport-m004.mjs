/* M004 existing personal_configuration transport candidate. Default closed, unmounted.
 * Existing authenticated client only; no credential provisioning or ledger mutation.
 * Server RLS/trigger and schema must be independently verified before activation.
 * Unknown outcomes are never replayed. Pending reviews are owner-scoped in memory. */
import {readM004Column,prepareM004ColumnChange,verifyM004ColumnReadback} from './mmhvault-nested-config-column-m004.mjs?v=m004-r2-compat';
import {prepareM004LedgerAssociation} from './mmhvault-nested-ledger-association-m004.mjs?v=m004-r2-compat';
import {exactTransactionId} from './mmhvault-nested-atomic-save-m004.mjs';
import {changeNestedConfig} from './mmhvault-nested-persistence-m004.mjs';
const fields='user_id,config,updated_at,subcategories_m004';
const fail=m=>{throw Error(m)};
const copy=x=>JSON.parse(JSON.stringify(x));
const stable=x=>JSON.stringify(x,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
// Generated write stamps have millisecond precision. Do not accept an extra
// nonzero sub-millisecond fraction as an exact write receipt.
function sameWrittenStamp(actual,expected){
 if(typeof actual!=='string'||typeof expected!=='string')return false;
 const m=actual.match(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.(\d{1,6}))?(?:Z|[+-]\d{2}:?\d{2})$/i);
 return !!m&&!/[1-9]/.test((m[1]||'').slice(3))&&Number.isFinite(Date.parse(actual))&&Date.parse(actual)===Date.parse(expected);
}
export function createM004ColumnTransport({enabled=false,db,scope,now=Date.now,syntheticAssociation=null,requireAal2=false}={}){
 if(enabled!==true)return Object.freeze({enabled:false});
 if(typeof scope!=='function'||typeof now!=='function'||typeof db?.from!=='function'||typeof db?.auth?.getUser!=='function')fail('Missing existing client');
 if(![false,true,'if-enrolled'].includes(requireAal2))fail('Invalid MFA policy');
 const checkAssurance=requireAal2!==false;
 if(checkAssurance&&typeof db?.auth?.mfa?.getAuthenticatorAssuranceLevel!=='function')fail('Existing MFA client required');
 if(syntheticAssociation!==null&&(syntheticAssociation.syntheticOnly!==true||typeof syntheticAssociation.readConfirmed!=='function'))fail('Synthetic association source required');
 let busy=false;const pendingByOwner=new Map();
 function identity(){
  const s=scope();
  if(!s?.ready||s.conflict||typeof s.owner!=='string'||!s.owner||s.configOwner!==s.owner||!Number.isSafeInteger(s.generation)||s.generation<0)fail('Owner scope unavailable');
  return {owner:s.owner,generation:s.generation,legacyHistory:s.legacyHistory===true};
 }
 function guard(s){const a=identity();if(a.owner!==s.owner||a.generation!==s.generation||a.legacyHistory!==s.legacyHistory)fail('Session changed');}
 async function authenticate(s){
  guard(s);const v=await db.auth.getUser();guard(s);
  if(v?.error||v?.data?.user?.id!==s.owner)fail('Authenticated owner mismatch');
  if(checkAssurance){
   const a=await db.auth.mfa.getAuthenticatorAssuranceLevel();guard(s);
   const current=a?.data?.currentLevel,next=a?.data?.nextLevel;
   // Candidate policy: only a verified AAL1 session with no enrolled verified
   // factor may proceed at AAL1. Server authorization remains authoritative.
   if(a?.error||!['aal1','aal2'].includes(current)||!['aal1','aal2'].includes(next))fail('MFA required');
   if(current!=='aal2'&&(requireAal2===true||next!=='aal1'))fail('MFA required');
   if(requireAal2==='if-enrolled'&&current==='aal2'&&next!=='aal2')fail('MFA required');
  }
 }
 async function read(s){
  guard(s);const v=await db.from('personal_configuration').select(fields).eq('user_id',s.owner).maybeSingle();guard(s);
  if(v?.error)fail('Cloud configuration request failed');
  if(!v?.data)fail('Configuration row unavailable');
  readM004Column(v.data,s.owner,{legacyHistory:s.legacyHistory});return copy(v.data);
 }
 function nextStamp(old){
  const prior=Date.parse(old),n=now();
  if(!Number.isSafeInteger(n)||!Number.isFinite(prior)||n<prior-300000)fail('Clock out of range');
  return new Date(Math.max(n,prior+1)).toISOString();
 }
 function ownPending(){try{return pendingByOwner.has(identity().owner)}catch{return false}}
 function exact(p,row,s){return sameWrittenStamp(row.updated_at,p.updatedAt)&&verifyM004ColumnReadback({owner:s.owner,prepared:p.prepared,row})}
 async function load(){
  if(busy)fail('Operation in progress');const s=identity();
  if(pendingByOwner.has(s.owner))fail('Resolve previous operation first');
  busy=true;try{await authenticate(s);const row=await read(s);if(checkAssurance)await authenticate(s);return row}finally{busy=false}
 }
 async function writePrepared(s,prepared,kind='manage'){
   const check=()=>kind==='association'?fixtureScope(s):guard(s);
   const expectedStamp=prepared.expectedStamp,expectedRevision=prepared.expectedRevision;
   if(checkAssurance){await authenticate(s);check()}
   const updatedAt=nextStamp(expectedStamp);check();
   let q=db.from('personal_configuration').update({...prepared.patch,updated_at:updatedAt}).eq('user_id',s.owner).eq('updated_at',expectedStamp);
   q=prepared.expectedNull?q.is('subcategories_m004',null):q.eq('subcategories_m004->>revision',String(expectedRevision));
   const p={prepared,updatedAt,review:null,kind};pendingByOwner.set(s.owner,p);
   try{
    const result=await q.select('user_id,updated_at').maybeSingle();check();
    if(result?.error)return {status:'unverified'};
    if(!result?.data){pendingByOwner.delete(s.owner);return {status:'conflict'}}
    if(result.data.user_id!==s.owner||!sameWrittenStamp(result.data.updated_at,updatedAt))return {status:'unverified'};
    const confirmed=await read(s);check();
    if(checkAssurance){await authenticate(s);check()}
    if(!exact(p,confirmed,s))return {status:'unverified'};
    pendingByOwner.delete(s.owner);return {status:'verified',row:confirmed};
   }catch{return {status:'unverified'}}
 }
 function fixtureScope(s){
  guard(s);const v=scope();
  if(!syntheticAssociation||v?.syntheticOnly!==true||v.isolatedWorkspace!==true||v.realSession!==false||!s.owner.startsWith('synthetic-'))fail('Association remains synthetic only');
 }
 async function associateConfirmed({captured,receipt}={}){
  if(busy)fail('Operation in progress');const s=identity();fixtureScope(s);
  if(pendingByOwner.has(s.owner)||pendingByOwner.size>=8)fail('Resolve previous operation first');
  const request=copy({captured,receipt});
  const op=request.captured?.operationId;
  if(typeof op!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(op)||request.receipt?.status!=='ledger-confirmed')return {status:'association-unverified',repeatLedger:false};
  try{exactTransactionId(request.receipt.recordId)}catch{return {status:'association-unverified',repeatLedger:false}}
  busy=true;
  try{
   await authenticate(s);fixtureScope(s);
   if(request.captured?.intent?.owner!==s.owner||request.receipt?.owner!==s.owner||request.receipt?.operationId!==request.captured?.operationId)return {status:'association-unverified',repeatLedger:false};
   const confirmedLedger=await syntheticAssociation.readConfirmed({owner:s.owner,operationId:request.captured.operationId,recordId:request.receipt.recordId});fixtureScope(s);
   const row=await read(s);fixtureScope(s);
   const result=prepareM004LedgerAssociation({owner:s.owner,...request,confirmedLedger,row});
   if(result.status!=='metadata-candidate')return result;
   const out=await writePrepared(s,result.prepared,'association');
   return {...out,repeatLedger:false};
  }finally{busy=false}
 }
 async function manage({expectedStamp,expectedRevision,ids,action}={}){
  if(busy)fail('Operation in progress');const s=identity();
  if(pendingByOwner.has(s.owner)||pendingByOwner.size>=8)fail('Resolve previous operation first');
  busy=true;
  try{
   await authenticate(s);const row=await read(s);
   const current=readM004Column(row,s.owner,{legacyHistory:s.legacyHistory});
   if(current.stamp!==expectedStamp||current.nested.revision!==expectedRevision)return {status:'conflict'};
   const next=changeNestedConfig(current.nested,s.owner,current.graph,ids,action);
   const prepared=prepareM004ColumnChange({owner:s.owner,row,expectedStamp,expectedRevision,candidate:next,legacyHistory:s.legacyHistory});
   return await writePrepared(s,prepared);
  }finally{busy=false}
 }
 async function recover(){
  if(busy)fail('Operation in progress');const s=identity(),p=pendingByOwner.get(s.owner);
  if(!p)fail('No pending operation');busy=true;p.review=null;
  try{
   // A later session for the SAME authenticated owner may recover, but every
   // await is guarded by the current generation. No other owner sees this state.
   if(p.kind==='association')fixtureScope(s);
   await authenticate(s);const row=await read(s);if(checkAssurance)await authenticate(s);if(p.kind==='association')fixtureScope(s);
   if(exact(p,row,s)){pendingByOwner.delete(s.owner);return {status:'verified',row,operationKind:p.kind}}
   const current=readM004Column(row,s.owner,{legacyHistory:s.legacyHistory});
   const matches=current.exists&&stable(current.nested)===stable(p.prepared.patch.subcategories_m004);
   p.review={generation:s.generation,row:copy(row)};
   return {status:'review-required',reason:matches?'candidate-state-matches':'cloud-state-differs',row,operationKind:p.kind};
  }catch{return {status:'unverified'}}finally{busy=false}
 }
 async function acceptCurrent({acknowledge=false,expectedStamp,expectedRevision}={}){
  if(busy)fail('Operation in progress');const s=identity(),p=pendingByOwner.get(s.owner);
  if(acknowledge!==true||!p?.review||p.review.generation!==s.generation)fail('Review current cloud state first');
  const reviewed=p.review.row,prior=readM004Column(reviewed,s.owner,{legacyHistory:s.legacyHistory});
  if(prior.stamp!==expectedStamp||prior.nested.revision!==expectedRevision)fail('Review changed');
  busy=true;
  try{
   if(p.kind==='association')fixtureScope(s);
   await authenticate(s);const row=await read(s);if(checkAssurance)await authenticate(s);if(p.kind==='association')fixtureScope(s);
   if(stable(row)!==stable(reviewed)){p.review=null;return {status:'review-changed'}}
   // This acknowledges only the current cloud snapshot, not that the old
   // operation succeeded. The old action is never replayed.
   pendingByOwner.delete(s.owner);return {status:'reconciled',row,operationKind:p.kind};
  }catch{p.review=null;return {status:'unverified'}}finally{busy=false}
 }
 return Object.freeze({enabled:true,load,manage,associateConfirmed,recover,acceptCurrent,hasPending:ownPending});
}

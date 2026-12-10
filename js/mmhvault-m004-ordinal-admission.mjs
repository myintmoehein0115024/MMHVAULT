/* M004 V2 issuance — no creation of admission here. Server-only, default closed.
 * Ports must verify current session and independently derive exact prepared request
 * bound to an existing one-use admission. No client owner or financial payload.
 */
import {validateM004IssuedPreparation} from './mmhvault-m004-ordinal-dispatch.mjs';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const seq=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x)&&BigInt(x)<=9223372036854775807n;
const valid=s=>s?.authorized===true&&s.aal==='aal2'&&uuid(s.owner)&&uuid(s.sessionId)&&Number.isSafeInteger(s.epoch)&&s.epoch>=0;
const same=(a,b)=>valid(a)&&valid(b)&&a.owner===b.owner&&a.sessionId===b.sessionId&&a.epoch===b.epoch;
const outcome=(status,op)=>Object.freeze({status,...(op?{operationId:op.operationId,issuedSeq:op.issuedSeq,admissionId:op.admissionId,admissionOrdinal:op.admissionOrdinal}:{}),repeatLedger:false});
const configSQL='SELECT user_id::text AS owner, config, config::text AS exact_config, subcategories_m004, subcategories_m004::text AS exact_nested, updated_at::text AS stamp FROM public.personal_configuration WHERE user_id=$1::uuid FOR UPDATE';
const issueSQL='SELECT issued_seq,operation_id::text AS operation_id FROM m004_admission_window_qa.issue($1::uuid,$2::bigint,$3::uuid,$4::text,$5::text,$6::bigint,$7::jsonb)';
const one=x=>{if(!Array.isArray(x)||x.length!==1||!x[0])throw Error('Receipt unavailable');return x[0]};
const copy=x=>JSON.parse(JSON.stringify(x));
export function createM004OrdinalAdmission({enabled=false,ports}={}){
 if(enabled!==true)return Object.freeze({issue:async()=>outcome('closed')});
 if(!ports||!['transaction','authorize','prepare','verifyIssued'].every(k=>typeof ports[k]==='function'))throw Error('Reviewed ports required');
 let busy=false;
 return Object.freeze({async issue(admissionId,admissionOrdinal){
  if(!uuid(admissionId)||!seq(admissionOrdinal))return outcome('invalid-admission');
  if(busy)return outcome('busy');
  busy=true;let scope=null;
  try{
   const authorize=async tx=>{const s=await ports.authorize(tx);if(!valid(s)||scope&&!same(scope,s))throw Error('Session changed');return s};
   const op=await ports.transaction(async tx=>{
    const s=await authorize(tx);scope=copy({authorized:true,aal:'aal2',owner:s.owner,sessionId:s.sessionId,epoch:s.epoch});
    const c=one(await tx.query(configSQL,[scope.owner]));
    const p=validateM004IssuedPreparation(await ports.prepare(tx,{owner:scope.owner,admissionId,admissionOrdinal,config:copy(c)}),scope.owner,c);
    await authorize(tx);
    const r=one(await tx.query(issueSQL,[scope.owner,admissionOrdinal,admissionId,p.requestBinding,c.stamp,p.nestedRevision,JSON.stringify(p.intent)]));
    if(!seq(r.issued_seq)||!uuid(r.operation_id))throw Error('Invalid operation key');
    await authorize(tx);
    return {operationId:r.operation_id,issuedSeq:r.issued_seq,admissionId,admissionOrdinal};
   });
   const v=await ports.verifyIssued({owner:scope.owner,sessionId:scope.sessionId,epoch:scope.epoch,admissionId,admissionOrdinal,...op});
   if(v?.verified!==true||!same(scope,v)||v.admissionId!==admissionId||v.admissionOrdinal!==admissionOrdinal||v.operationId!==op.operationId||v.issuedSeq!==op.issuedSeq)return outcome('issuance-review-required');
   return outcome('issued',op);
  }catch{return outcome('issuance-review-required')}finally{busy=false}
 }});
}

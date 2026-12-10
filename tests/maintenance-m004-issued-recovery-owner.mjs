/* Focused synthetic recovery-port tests. Not real Auth, RLS or database. */
import {createM004IssuedRecovery} from '../js/mmhvault-m004-issued-recovery.mjs';
export async function runIssuedRecoveryOwnerTests(){
 const owner='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002',sessionId='00000000-0000-4000-8000-000000000003',operationId='00000000-0000-4000-8000-000000000004',recordId='9007199254740993';
 const scope={authorized:true,aal:'aal2',owner,sessionId,epoch:1};
 const row=(state='issued',seq='1',op=operationId)=>({owner,issued_seq:seq,operation_id:op,state,revision:{issued:'1',claiming:'2','ledger-confirmed':'3'}[state],record_id:state==='ledger-confirmed'?recordId:null,expected_nested_revision:'1',expected_config_stamp:'stamp',intent:{ids:{type:'expense',transaction:'expense-tx',category:'dining'},canonical:{type:'Expense',group:'Expense',category:'Dining'},path:[{id:'breakfast',name:'Breakfast'}]}});
 const checks=[];const ck=(name,ok)=>checks.push({name,ok:!!ok});
 const run=async(rows,{sc=scope,proofPatch={},mutate=false,after=null}={})=>{let proofs=0;const p={scope:async()=>sc,readPending:async()=>rows,verifyLedger:async x=>{proofs++;if(mutate&&rows[1])rows[1].owner=other;return {...sc,verified:true,operationId:x.operationId,issuedSeq:x.issuedSeq,recordId:x.recordId,...proofPatch}}};return {result:await createM004IssuedRecovery({enabled:true,ports:p}).discover({after}),proofs}};
 let z;
 for(const state of ['issued','claiming','ledger-confirmed']){
  z=await run([{...row(state),owner:other}]);ck('foreign '+state,z.result.status==='unverified'&&z.result.items.length===0&&z.proofs===0);
 }
 z=await run([{...row(),owner:undefined}]);ck('missing stored owner',z.result.status==='unverified'&&z.proofs===0);
 z=await run([row('ledger-confirmed'),{...row('issued','2',other),owner:other}]);ck('mixed page rejected before proof',z.result.status==='unverified'&&z.result.items.length===0&&z.proofs===0);
 z=await run([row(),row('claiming','2')]);ck('duplicate UUID in page',z.result.status==='unverified'&&z.proofs===0);
 z=await run([row()],{sc:{...scope,epoch:-1}});ck('negative session epoch',z.result.status==='closed'&&z.proofs===0);
 z=await run([row('ledger-confirmed')],{proofPatch:{sessionId:other}});ck('mismatched proof session',z.result.items[0]?.status==='ledger-review-required');
 z=await run([row('ledger-confirmed')],{proofPatch:{epoch:2}});ck('mismatched proof epoch',z.result.items[0]?.status==='ledger-review-required');
 z=await run([row('ledger-confirmed')],{proofPatch:{aal:'aal1'}});ck('mismatched proof AAL',z.result.items[0]?.status==='ledger-review-required');
 z=await run([row('ledger-confirmed'),row('claiming','2',other)],{mutate:true});ck('snapshot prevents async row mutation',z.result.status==='read-only'&&z.result.items.length===2&&z.result.items[1]?.status==='outcome-unknown');
 z=await run([row('ledger-confirmed','9007199254740995')],{after:'9007199254740994'});ck('valid exact bigint owner and session',z.result.status==='read-only'&&z.result.items[0]?.recordId===recordId&&z.result.items[0]?.status==='association-pending'&&z.result.repeatLedger===false);
 z=await run([row('issued')]);ck('valid issued remains read-only',z.result.items[0]?.status==='issued-review'&&z.proofs===0);
 return {total:checks.length,passed:checks.filter(x=>x.ok).length,checks};
}

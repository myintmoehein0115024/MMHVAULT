/* Focused synthetic port assertions; no DB, native Auth, network or writes. */
import {createM004AdmissionReconcile} from '../js/mmhvault-m004-admission-reconcile.mjs';
export async function runM004AdmissionReconcileChecks(){
 const owner='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002',sessionId='00000000-0000-4000-8000-000000000003',admissionId='00000000-0000-4000-8000-000000000004',op='00000000-0000-4000-8000-000000000005',issuedSeq='9007199254740993',hash='a'.repeat(64);
 const scope={authorized:true,aal:'aal2',owner,sessionId,epoch:1};
 const fresh=()=>({...scope,verified:true,admission:{owner,admission_id:admissionId,used_seq:issuedSeq,used_operation:op,request_binding:hash},operation:{owner,admission_id:admissionId,issued_seq:issuedSeq,operation_id:op,request_binding:hash,state:'issued',revision:'1'}});
 const results=[],ck=(name,pass)=>results.push({name,pass:!!pass});
 let reads=0,scopes=0;
 const run=async({proof=fresh(),change={},id=admissionId,enabled=true,scope0=scope,throwRead=false,mutate=false}={})=>{
  let calls=0;return createM004AdmissionReconcile({enabled,ports:{scope:async()=>{scopes++;calls++;if(mutate&&calls===2&&proof.operation)proof.operation.owner=other;return calls===1?scope0:{...scope0,...change}},readOriginal:async arg=>{reads++;if(Object.keys(arg).join()!=='admissionId'||arg.admissionId!==admissionId)throw Error('invalid request');if(throwRead)throw Error('fixture error');return proof}}}).reconcile(id);
 };
 let r=await run({enabled:false});ck('default closed without read',r.status==='closed'&&reads===0&&scopes===0);
 r=await run({id:'bad'});ck('invalid ID without read',r.status==='invalid-admission'&&reads===0);
 r=await run({scope0:{...scope,aal:'aal1'}});ck('AAL1 closed without read',r.status==='closed'&&reads===0);
 r=await run();ck('exact bigint original pair, no replay',r.status==='existing-issued'&&r.issuedSeq===issuedSeq&&r.operationId===op&&!r.repeatLedger&&!r.repeatIssue&&Object.keys(r).length===5);
 for(const [state,revision] of [['claiming','2'],['ledger-confirmed','3'],['association-confirmed','4']]){
  const proof=fresh();Object.assign(proof.operation,{state,revision});r=await run({proof});ck('receipt state '+state,r.status==='existing-'+state&&!r.repeatLedger&&!r.repeatIssue);
 }
 for(const [label,patch] of [
  ['missing admission',x=>x.admission=null],['unused admission',x=>{x.admission.used_seq=null;x.admission.used_operation=null}],['retired operation',x=>x.operation=null],
  ['foreign admission',x=>x.admission.owner=other],['foreign operation',x=>x.operation.owner=other],['wrong operation admission',x=>x.operation.admission_id=other],
  ['wrong pair UUID',x=>x.operation.operation_id=other],['rounded pair',x=>x.operation.issued_seq=Number(issuedSeq)],['different binding',x=>x.operation.request_binding='b'.repeat(64)],
  ['wrong revision',x=>x.operation.revision='4'],['unverified source',x=>x.verified=false],['wrong proof session',x=>x.sessionId=other],
  ['unexpected payload',x=>x.operation.record_id='123']
 ]){const proof=fresh();patch(proof);r=await run({proof});ck(label,r.status==='review-required'&&!Object.hasOwn(r,'operationId')&&!r.repeatIssue&&!r.repeatLedger)}
 r=await run({change:{epoch:2}});ck('changed session rejects result',r.status==='session-changed'&&!Object.hasOwn(r,'operationId'));
 r=await run({throwRead:true});ck('read error no replay',r.status==='review-required'&&!r.repeatIssue);
 r=await run({mutate:true});ck('snapshot before freshness await',r.status==='existing-issued');
 let release;const gate=new Promise(resolve=>release=resolve);const m=createM004AdmissionReconcile({enabled:true,ports:{scope:async()=>scope,readOriginal:async()=>{await gate;return fresh()}}});const a=m.reconcile(admissionId);const b=await m.reconcile(admissionId);release();const c=await a;ck('concurrent recovery blocked',b.status==='busy'&&c.status==='existing-issued');
 return {total:results.length,passed:results.filter(x=>x.pass).length,results};
}

/* Closed, read-only issuance reconciliation candidate.
 * Trusted scope and single-snapshot read port required; not authorization,
 * endpoint, driver, issuance or ledger mutation. Never auto-reissue.
 */
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const seq=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x)&&BigInt(x)<=9223372036854775807n;
const valid=s=>s?.authorized===true&&s.aal==='aal2'&&uuid(s.owner)&&uuid(s.sessionId)&&Number.isSafeInteger(s.epoch)&&s.epoch>=0;
const same=(a,b)=>valid(a)&&valid(b)&&a.owner===b.owner&&a.sessionId===b.sessionId&&a.epoch===b.epoch;
const binding=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const stateMap=Object.freeze({issued:'1',claiming:'2','ledger-confirmed':'3','association-confirmed':'4'});
const exact=(x,ks)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const outcome=(status,pair)=>Object.freeze({status,...(pair?{operationId:pair.operation_id,issuedSeq:pair.issued_seq}:{}),repeatLedger:false,repeatIssue:false});
export function createM004AdmissionReconcile({enabled=false,ports}={}){
 if(enabled!==true)return Object.freeze({reconcile:async()=>outcome('closed')});
 if(!ports||!['scope','readOriginal'].every(k=>typeof ports[k]==='function'))throw Error('Reviewed read-only adapters required');
 let busy=false;
 return Object.freeze({async reconcile(admissionId){
  if(!uuid(admissionId))return outcome('invalid-admission');
  if(busy)return outcome('busy');busy=true;
  try{
   const s=await ports.scope();if(!valid(s))return outcome('closed');
   const initial=Object.freeze({authorized:true,aal:'aal2',owner:s.owner,sessionId:s.sessionId,epoch:s.epoch});
   // Port must derive owner and verified session from the request, read actual
   // stored admission and operation in one DB snapshot, and independently
   // validate exact original stamp, revision, intent and keyed binding.
   // No current config, client-supplied owner/binding, or mutable draft.
   const raw=await ports.readOriginal(Object.freeze({admissionId}));
   const proof=JSON.parse(JSON.stringify(raw??null));
   if(!same(initial,await ports.scope()))return outcome('session-changed');
   if(!exact(proof,['verified','authorized','aal','owner','sessionId','epoch','admission','operation'])||proof.verified!==true||!same(initial,proof))return outcome('review-required');
   const a=proof.admission,o=proof.operation;
   // Missing admission/receipt, retired records and unused admissions are
   // intentionally NOT a permission to issue again. No success inference.
   if(!exact(a,['owner','admission_id','used_seq','used_operation','request_binding'])||a.owner!==initial.owner||a.admission_id!==admissionId||!seq(a.used_seq)||!uuid(a.used_operation)||!binding(a.request_binding))return outcome('review-required');
   if(!exact(o,['owner','admission_id','issued_seq','operation_id','request_binding','state','revision'])||o.owner!==initial.owner||o.admission_id!==admissionId||o.issued_seq!==a.used_seq||o.operation_id!==a.used_operation||o.request_binding!==a.request_binding||!Object.hasOwn(stateMap,o.state)||stateMap[o.state]!==o.revision)return outcome('review-required');
   // State describes receipt, not financial success. Never return ledger ID,
   // private binding, config, category names, or permission to replay.
   return outcome('existing-'+o.state,o);
  }catch{return outcome('review-required')}finally{busy=false}
 }});
}

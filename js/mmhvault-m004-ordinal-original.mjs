/* M004 ordinal original receipt recovery — server-only candidate, default closed.
 * Only closed QA fixture contract; no mounting, migration, grants or live calls.
 * A receipt projection is not proof of ledger completion or permission to replay.
 * Producer contract below is intentionally inert until trusted command ownership,
 * immutable expected mark, native validation, and unknown-commit recovery exist.
 */
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const seq=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x)&&BigInt(x)<=9223372036854775807n;
const valid=s=>s?.authorized===true&&s.aal==='aal2'&&uuid(s.owner)&&uuid(s.sessionId)&&Number.isSafeInteger(s.epoch)&&s.epoch>=0;
const snapshot=s=>({authorized:true,aal:'aal2',owner:s.owner,sessionId:s.sessionId,epoch:s.epoch});
const same=(a,b)=>valid(a)&&valid(b)&&a.owner===b.owner&&a.sessionId===b.sessionId&&a.epoch===b.epoch;
const states=Object.freeze({'issued':'1','claiming':'2','ledger-confirmed':'3','association-confirmed':'4'});
const status=(s)=>Object.freeze({status:s,repeatLedger:false,repeatProducer:false});
const originalSQL='SELECT owner,admission_ordinal,admission_id::text AS admission_id,issued_seq,operation_id::text AS operation_id,state,revision FROM m004_admission_window_qa.read_original($1::uuid,$2::bigint,$3::uuid)';
export function createM004OriginalReceiptReader({enabled=false,ports}={}){
 if(enabled!==true)return Object.freeze({read:async()=>status('closed')});
 if(!ports||!['readTransaction','authorize','scope'].every(k=>typeof ports[k]==='function'))throw Error('Trusted read ports required');
 let busy=false;
 return Object.freeze({async read(admissionId,admissionOrdinal){
  if(!uuid(admissionId)||!seq(admissionOrdinal))return status('invalid-admission');
  if(busy)return status('busy');
  busy=true;
  try{
   let initial;
   const r=await ports.readTransaction(async tx=>{
    const s=await ports.authorize(tx);
    if(!valid(s))throw Error('Unauthorized');
    initial=snapshot(s);
    const rows=await tx.query(originalSQL,[initial.owner,admissionOrdinal,admissionId]);
    if(!Array.isArray(rows)||rows.length>1)throw Error('Ambiguous receipt');
    if(!same(initial,await ports.authorize(tx)))throw Error('Session changed');
    if(!rows.length)return null;
    const x=rows[0];
    if(!x||x.owner!==initial.owner||x.admission_id!==admissionId||x.admission_ordinal!==admissionOrdinal||!uuid(x.operation_id)||!seq(x.issued_seq)||!Object.hasOwn(states,x.state)||states[x.state]!==x.revision)throw Error('Original receipt mismatch');
    return Object.freeze({admissionId,admissionOrdinal,operationId:x.operation_id,issuedSeq:x.issued_seq,state:x.state});
   });
   if(!initial||!same(initial,await ports.scope()))return status('review-required');
   if(r===null)return status('unavailable');
   if(!r||r.admissionId!==admissionId||r.admissionOrdinal!==admissionOrdinal||!uuid(r.operationId)||!seq(r.issuedSeq)||!Object.hasOwn(states,r.state))return status('review-required');
   return Object.freeze({...status('original-receipt-found'),...r});
  }catch{return status('review-required')}finally{busy=false}
 }});
}
/* Explicit trusted producer interface requirements, not an enabled write port.
 * 1. Authenticate server-side and bind owner/session/epoch to an immutable
 *    command identity. Read native validation and source configuration under
 *    the same transaction; keep exact decimal amounts and stable category IDs.
 * 2. Capture one expected high-water mark per authorized original command.
 *    Never refresh that mark after an ambiguous reply. DB generates both keys.
 * 3. The fixture produce() has no durable command ID. A same-binding concurrent
 *    producer cannot be distinguished by an ordinal/binding lookup alone.
 *    Therefore do not implement unknown-reply success by guessing next ordinal.
 * 4. A trusted independently correlated original command record, or a reviewed
 *    alternative with equivalent uniqueness, is required before enabling.
 *    Unknown results remain review-required; no automatic replay, no new key.
 * 5. The fixture read_original() requires BOTH known keys and an issued
 *    operation. Missing/unused/retired receipt is not authority to reproduce.
 */
export function createM004OrdinalProducer(){
 return Object.freeze({produce:async()=>status('closed'),recover:async()=>status('review-required')});
}

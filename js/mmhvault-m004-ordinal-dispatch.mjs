/* S2B issued-operation ledger dispatch V2 candidate — server-side only, default closed.
 * No endpoint, SDK, credentials, driver or real connection included.
 * Fixed SQL uses the reviewed staging schema and CLOSED receipt candidate.
 * All ports must be implemented by an independently authorized trusted backend.
 * This module is NOT authorization, native amount validation, or a migration.
 * No runtime may be enabled until receipt storage and session isolation are approved.
 */
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const issuedSeqValid=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x)&&BigInt(x)<=9223372036854775807n;
const id=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x)&&BigInt(x)<=9223372036854775807n;
const decimal=x=>typeof x==='string'&&x.length<=128&&/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/.test(x);
const revision=x=>typeof x==='string'&&/^(0|[1-9][0-9]{0,15})$/.test(x)&&BigInt(x)<=9007199254740991n;
const obj=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const canonical=x=>Array.isArray(x)?x.map(canonical):obj(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
const stable=x=>JSON.stringify(canonical(x));
const same=(a,b)=>stable(a)===stable(b);
const copy=x=>JSON.parse(JSON.stringify(x));
const binding=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const text=(x,max)=>typeof x==='string'&&x.length>0&&x.length<=max&&!/[\u0000-\u001f\u007f]/.test(x);
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&!Number.isNaN(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const fields=['category','from_account','from_amount','note','to_account','to_amount','tx_date','type'];
const scopeValid=s=>s?.authorized===true&&s.aal==='aal2'&&uuid(s.owner)&&uuid(s.sessionId)&&Number.isSafeInteger(s.epoch)&&s.epoch>=0;
const sameScope=(a,b)=>scopeValid(a)&&scopeValid(b)&&a.owner===b.owner&&a.sessionId===b.sessionId&&a.epoch===b.epoch;
const outcome=(status,recordId)=>Object.freeze({status,...(recordId?{recordId}:{}),repeatLedger:false});
const statements=Object.freeze({
 config:'SELECT user_id::text AS owner, config, config::text AS exact_config, subcategories_m004, subcategories_m004::text AS exact_nested, updated_at::text AS stamp FROM public.personal_configuration WHERE user_id=$1::uuid FOR UPDATE',
 gate:'SELECT owner::text AS owner FROM m004_admission_window_qa.owner_gate WHERE owner=$1::uuid FOR UPDATE',
 claim:'SELECT m004_admission_window_qa.claim($1::uuid,$2::bigint,$3::uuid,$4::text) AS claimed',
 lock:'SELECT owner::text AS owner, operation_id::text AS operation_id, issued_seq::text AS issued_seq, admission_id::text AS admission_id, admission_ordinal::text AS admission_ordinal, request_binding, expected_config_stamp, expected_nested_revision::text AS expected_nested_revision, intent, state, revision::text AS revision, record_id::text AS record_id FROM m004_admission_window_qa.operations WHERE owner=$1::uuid AND issued_seq=$2::bigint AND operation_id=$3::uuid FOR UPDATE',
 insert:'INSERT INTO public.transactions(user_id,tx_date,type,category,from_account,from_amount,to_account,to_amount,note) VALUES($1::uuid,$2::date,$3::text,$4::text,$5::text,$6::numeric,$7::text,$8::numeric,$9::text) RETURNING id::text AS record_id',
 record:'SELECT m004_admission_window_qa.record_ledger($1::uuid,$2::bigint,$3::uuid,$4::text,$5::text) AS record_id'
});
function one(rows){if(!Array.isArray(rows)||rows.length!==1||!obj(rows[0]))throw Error('Unexpected database response');return rows[0]}
export function validateM004IssuedPreparation(p,owner,config){
 if(!obj(p)||!obj(p.row)||Object.keys(p.row).sort().join()!==fields.join()||!obj(p.intent)||!obj(p.intent.ids)||!obj(p.intent.canonical)||!Array.isArray(p.intent.path)||p.intent.path.length>64||!revision(p.nestedRevision)||!binding(p.requestBinding)||config.owner!==owner||typeof config.exact_config!=='string'||(config.exact_nested!==null&&typeof config.exact_nested!=='string')||!text(config.stamp,64)||!obj(config.config))throw Error('Invalid prepared command');
 const r=p.row,i=p.intent;
 if(!date(r.tx_date)||!['Income','Expense','Transfer'].includes(r.type)||!text(r.category,180)||!decimal(r.from_amount)||!decimal(r.to_amount)||!(r.from_account===null||text(r.from_account,500))||!(r.to_account===null||text(r.to_account,500))||!(r.note===null||typeof r.note==='string'&&r.note.length<=100000)||r.type!==i.canonical.type||r.category!==i.canonical.category)throw Error('Invalid native row');
 if(r.type==='Income'&&(r.from_account!==null||r.from_amount!=='0')||r.type==='Expense'&&(r.to_account!==null||r.to_amount!=='0'))throw Error('Native zero-side mismatch');
 if(Object.keys(i).sort().join()!=='canonical,ids,path'||Object.keys(i.ids).sort().join()!=='category,transaction,type'||Object.keys(i.canonical).sort().join()!=='category,group,type'||!['type','transaction','category'].every(k=>text(i.ids[k],180))||!text(i.canonical.group,100)||i.path.some(n=>!obj(n)||Object.keys(n).sort().join()!=='id,name'||!text(n.id,128)||!text(n.name,100))||new Set(i.path.map(n=>n.id)).size!==i.path.length)throw Error('Invalid intent');
 if((config.subcategories_m004===null?'0':String(config.subcategories_m004?.revision))!==p.nestedRevision)throw Error('Nested revision mismatch');
 return copy({row:r,intent:i,nestedRevision:p.nestedRevision,requestBinding:p.requestBinding,config});
}
export function createM004OrdinalDispatch({enabled=false,ports}={}){
 if(enabled!==true)return Object.freeze({save:async()=>outcome('closed')});
 if(!ports||!['transaction','authorize','prepare','verifyCommitted'].every(k=>typeof ports[k]==='function'))throw Error('Reviewed server adapters required');
 let busy=false;
 return Object.freeze({async save(operationId,issuedSeq){
  if(!uuid(operationId)||!issuedSeqValid(issuedSeq))return outcome('invalid-operation');
  if(busy)return outcome('busy');busy=true;
  let scope=null,prepared=null,admissionId=null,admissionOrdinal=null;
  const query=(tx,k,args)=>tx.query(statements[k],args);
  const authorize=async tx=>{const s=await ports.authorize(tx);if(!scopeValid(s)||scope&&!sameScope(scope,s))throw Error('Session changed');return s};
  try{
   // transaction() MUST resolve only after confirmed COMMIT, and rollback on
   // any throw; no implicit retry by driver/port. It must not expose a pool
   // connection that changes within a callback. No authority from client flags.
   const claim=await ports.transaction(async tx=>{
    const s=await authorize(tx);scope=copy({authorized:true,aal:'aal2',owner:s.owner,sessionId:s.sessionId,epoch:s.epoch});
    const c=one(await query(tx,'config',[scope.owner]));
    // Trusted prepare derives exact canonical row, verified path, source
    // revisions and keyed binding from privately captured authorized request.
    // It must preserve existing native financial validation, not use raw UI data.
    if(one(await query(tx,'gate',[scope.owner])).owner!==scope.owner)throw Error('Owner gate unavailable');
    const r=one(await query(tx,'lock',[scope.owner,issuedSeq,operationId]));
    if(r.owner!==scope.owner||r.issued_seq!==issuedSeq||r.operation_id!==operationId||!uuid(r.admission_id)||!issuedSeqValid(r.admission_ordinal)||r.state!=='issued'||r.revision!=='1'||r.record_id!==null)return false;
    admissionId=r.admission_id;admissionOrdinal=r.admission_ordinal;
    prepared=validateM004IssuedPreparation(await ports.prepare(tx,{owner:scope.owner,admissionId,admissionOrdinal,config:copy(c)}),scope.owner,c);
    await authorize(tx);
    const p=prepared,k=[scope.owner,issuedSeq,operationId,p.requestBinding];
    if(r.request_binding!==p.requestBinding||r.expected_config_stamp!==c.stamp||r.expected_nested_revision!==p.nestedRevision||!same(r.intent,p.intent))return false;
    const claimed=one(await query(tx,'claim',k)).claimed===true;
    await authorize(tx);
    return claimed;
   });
   // A lost/uncertain commit is thrown, NOT reissued. A previously claimed
   // operation never gets another dispatch, including after reload.
   if(claim!==true)return outcome('review-required');
   const p=prepared,k=[scope.owner,issuedSeq,operationId,p.requestBinding];
   const committedId=await ports.transaction(async tx=>{
    await authorize(tx);
    // Consistent lock order: config, owner gate, receipt, ledger.
    const c=one(await query(tx,'config',[scope.owner]));
    if(one(await query(tx,'gate',[scope.owner])).owner!==scope.owner)throw Error('Owner gate unavailable');
    const r=one(await query(tx,'lock',k.slice(0,3)));
    if(r.owner!==scope.owner||r.operation_id!==operationId||r.issued_seq!==issuedSeq||r.admission_id!==admissionId||r.admission_ordinal!==admissionOrdinal||r.request_binding!==p.requestBinding||r.state!=='claiming'||r.revision!=='2'||r.record_id!==null||r.expected_config_stamp!==p.config.stamp||r.expected_nested_revision!==p.nestedRevision||!same(r.intent,p.intent))throw Error('Claim mismatch');
    // Compare full reviewed source snapshot, not just updated_at; staging
    // metadata showed no noninternal automatic update trigger.
    if(!same(c,p.config))throw Error('Configuration changed');
    await authorize(tx);
    const a=p.row;
    const recordId=one(await query(tx,'insert',[scope.owner,a.tx_date,a.type,a.category,a.from_account,a.from_amount,a.to_account,a.to_amount,a.note])).record_id;
    if(!id(recordId))throw Error('Exact ledger ID unavailable');
    if(one(await query(tx,'record',[...k,recordId])).record_id!==recordId)throw Error('Receipt mismatch');
    await authorize(tx);
    return recordId;
   });
   if(!id(committedId))return outcome('review-required');
   // Independent owner/current-session readback. Must check operation binding,
   // original ledger and canonical meaning, not only receipt existence.
   const v=await ports.verifyCommitted({owner:scope.owner,sessionId:scope.sessionId,epoch:scope.epoch,admissionId,admissionOrdinal,operationId,issuedSeq,recordId:committedId});
   if(v?.verified!==true||!sameScope(scope,v)||v.admissionId!==admissionId||v.admissionOrdinal!==admissionOrdinal||v.operationId!==operationId||v.issuedSeq!==issuedSeq||v.recordId!==committedId)return outcome('review-required');
   return outcome('ledger-confirmed-association-pending',committedId);
  }catch{return outcome('review-required')}finally{busy=false}
 }});
}

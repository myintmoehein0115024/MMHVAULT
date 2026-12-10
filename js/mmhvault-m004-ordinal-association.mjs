/* M004 post-ledger association: server-only, unmounted, default closed.
 * Trusted transaction/session/binding ports required; not a deployed API.
 * No ledger insert/update/delete, no credential or driver, no automatic retry.
 */
import {recordLink,storedLinkMatches} from './mmhvault-v11-manage-hierarchy-model.mjs';
import {readM004Column} from './mmhvault-nested-config-column-m004.mjs';
import {captureNestedIntent,linkConfirmedNestedRecord} from './mmhvault-nested-persistence-m004.mjs';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const issuedSeqValid=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x)&&BigInt(x)<=9223372036854775807n;
const bigint=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x)&&BigInt(x)<=9223372036854775807n;
const rev=x=>typeof x==='string'&&/^(0|[1-9][0-9]{0,15})$/.test(x)&&BigInt(x)<=9007199254740991n;
const binding=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const copy=x=>JSON.parse(JSON.stringify(x));
const sorted=x=>Array.isArray(x)?x.map(sorted):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,sorted(x[k])])):x;
const same=(a,b)=>JSON.stringify(sorted(a))===JSON.stringify(sorted(b));
const valid=s=>s?.authorized===true&&s.aal==='aal2'&&uuid(s.owner)&&uuid(s.sessionId)&&Number.isSafeInteger(s.epoch)&&s.epoch>=0;
const scopeSame=(a,b)=>valid(a)&&valid(b)&&a.owner===b.owner&&a.sessionId===b.sessionId&&a.epoch===b.epoch;
const result=(status,recordId)=>Object.freeze({status,...(recordId?{recordId}:{}),repeatLedger:false});
const sql=Object.freeze({
 config:'SELECT user_id::text AS user_id, config, config::text AS exact_config, subcategories_m004, subcategories_m004::text AS exact_nested, updated_at::text AS updated_at FROM public.personal_configuration WHERE user_id=$1::uuid FOR UPDATE',
 gate:'SELECT owner::text AS owner FROM m004_admission_window_qa.owner_gate WHERE owner=$1::uuid FOR UPDATE',
 receipt:'SELECT owner::text AS owner, operation_id::text AS operation_id, issued_seq::text AS issued_seq, admission_id::text AS admission_id, admission_ordinal::text AS admission_ordinal, request_binding, expected_config_stamp, expected_nested_revision::text AS expected_nested_revision, intent, state, revision::text AS revision, record_id::text AS record_id FROM m004_admission_window_qa.operations WHERE owner=$1::uuid AND issued_seq=$2::bigint AND operation_id=$3::uuid FOR UPDATE',
 ledger:'SELECT id::text AS id,user_id::text AS user_id,type,category FROM public.transactions WHERE user_id=$1::uuid AND id=$2::bigint FOR UPDATE',
 // Only append the missing legacy link; preserve all other JSONB bytes/values
 // within PostgreSQL. Never serialize the complete legacy config back to DB.
 patch:"UPDATE public.personal_configuration SET config=CASE WHEN $2::boolean THEN jsonb_set(config,ARRAY['txHierarchyV11','links',$3::text],$4::jsonb,true) ELSE config END, subcategories_m004=$5::jsonb, updated_at=greatest(clock_timestamp(),updated_at+interval '1 microsecond') WHERE user_id=$1::uuid AND config IS NOT DISTINCT FROM $6::jsonb AND subcategories_m004 IS NOT DISTINCT FROM $7::jsonb AND updated_at=$8::timestamptz RETURNING user_id::text AS user_id, config, subcategories_m004, updated_at::text AS updated_at",
 confirm:'SELECT m004_admission_window_qa.confirm_association($1::uuid,$2::bigint,$3::uuid,$4::text,$5::text) AS confirmed'
});
function one(x){if(!Array.isArray(x)||x.length!==1||!x[0])throw Error('Unexpected response');return x[0]}
function validateReceipt(r,s,op,seq){
 if(r.owner!==s.owner||r.operation_id!==op||r.issued_seq!==seq||!uuid(r.admission_id)||!issuedSeqValid(r.admission_ordinal)||!binding(r.request_binding)||!bigint(r.record_id)||!rev(r.expected_nested_revision)||!r.intent||Object.keys(r.intent).sort().join()!=='canonical,ids,path'||!r.intent.ids||!r.intent.canonical||!Array.isArray(r.intent.path)||r.intent.path.length>64)throw Error('Receipt mismatch');
 if(!((r.state==='ledger-confirmed'&&r.revision==='3')||(r.state==='association-confirmed'&&r.revision==='4')))throw Error('Receipt not committed');
}
function plan(c,r,l,owner){
 const old=readM004Column(c,owner),i=r.intent,recordId=r.record_id;
 if(l.id!==recordId||l.user_id!==owner||l.type!==i.canonical.type||l.category!==i.canonical.category)throw Error('Ledger mismatch');
 const expected={recordId,ids:i.ids,canonical:i.canonical,path:i.path};
 const hit=old.nested.links.find(x=>x.recordId===recordId);
 const rootExists=storedLinkMatches(old.graph,owner,recordId,i.ids,i.canonical);
 if(Object.hasOwn(old.graph.links||{},recordId)&&!rootExists)throw Error('Conflicting historical root');
 if(hit&&!same(hit,expected))throw Error('Conflicting historical path');
 if(hit&&!rootExists)throw Error('Missing historical root');
 if(r.state==='association-confirmed'){
  if(!rootExists||(i.path.length?!hit:!!hit))throw Error('Completed association no longer verified');
  return {complete:true};
 }
 // Exact existing historical link may be accepted without rewriting, even
 // after rename/archive. New links require unchanged revision and active path.
 if(rootExists&&(i.path.length?!!hit:!hit))return {noPatch:true};
 if(String(old.nested.revision)!==r.expected_nested_revision)throw Error('Nested revision conflict');
 const fresh=captureNestedIntent(old.nested,owner,old.graph,i.ids,i.path.map(n=>n.id));
 if(!same({ids:fresh.ids,canonical:fresh.canonical,path:fresh.path},i))throw Error('Path changed');
 const g=copy(old.graph);
 if(!rootExists)recordLink(g,owner,recordId,i.ids.type,i.ids.transaction,i.ids.category);
 const next=linkConfirmedNestedRecord(old.nested,owner,g,fresh,l);
 // A root-only operation should not create a nested extension.
 const nested=i.path.length?next:c.subcategories_m004;
 const legacyLink=g.links[recordId];
 return {noPatch:false,append:!rootExists,legacyLink,nested};
}
export function createM004OrdinalAssociation({enabled=false,ports}={}){
 if(enabled!==true)return Object.freeze({associate:async()=>result('closed')});
 if(!ports||!['transaction','authorize','verifyBinding','verifyCommitted'].every(k=>typeof ports[k]==='function'))throw Error('Reviewed server adapters required');
 let busy=false;
 return Object.freeze({async associate(operationId,issuedSeq){
  if(!uuid(operationId)||!issuedSeqValid(issuedSeq))return result('invalid-operation');
  if(busy)return result('busy');
  busy=true;let scope=null,admissionId=null,admissionOrdinal=null;
  try{
   const auth=async tx=>{const s=await ports.authorize(tx);if(!valid(s)||scope&&!scopeSame(scope,s))throw Error('Session changed');return s};
   const completed=await ports.transaction(async tx=>{
    const s=await auth(tx);scope=copy({authorized:true,aal:'aal2',owner:s.owner,sessionId:s.sessionId,epoch:s.epoch});
    const q=async(k,args)=>one(await tx.query(sql[k],args));
    // Same order as dispatch: configuration, owner gate, receipt, then ledger.
    const c=await q('config',[scope.owner]);
    if(c.user_id!==scope.owner||typeof c.exact_config!=='string'||(c.exact_nested!==null&&typeof c.exact_nested!=='string'))throw Error('Exact source unavailable');
    if((await q('gate',[scope.owner])).owner!==scope.owner)throw Error('Owner gate unavailable');
    const r=await q('receipt',[scope.owner,issuedSeq,operationId]);validateReceipt(r,scope,operationId,issuedSeq);
    admissionId=r.admission_id;admissionOrdinal=r.admission_ordinal;
    const l=await q('ledger',[scope.owner,r.record_id]);
    // Independently validate exact receipt-to-original-ledger binding, not
    // merely the UI category or caller-provided identity.
    if(await ports.verifyBinding(tx,{owner:scope.owner,admissionId,admissionOrdinal,operationId,issuedSeq,receipt:copy(r),ledger:copy(l)})!==true)throw Error('Binding not verified');
    const p=plan(c,r,l,scope.owner);
    await auth(tx);
    if(p.complete)return r.record_id;
    if(!p.noPatch){
     const updated=await q('patch',[scope.owner,p.append,r.record_id,JSON.stringify(p.legacyLink),p.nested===null?null:JSON.stringify(p.nested),c.exact_config,c.exact_nested,c.updated_at]);
     const v=readM004Column(updated,scope.owner);
     const hit=v.nested.links.find(x=>x.recordId===r.record_id);
     if(!storedLinkMatches(v.graph,scope.owner,r.record_id,r.intent.ids,r.intent.canonical)||!same(updated.subcategories_m004,p.nested)||(r.intent.path.length?!same(hit,{recordId:r.record_id,...r.intent}):!!hit))throw Error('Metadata readback mismatch');
    }
    if((await q('confirm',[scope.owner,issuedSeq,operationId,r.request_binding,r.record_id])).confirmed!==true)throw Error('Association receipt failure');
    await auth(tx);
    return r.record_id;
   });
   if(!bigint(completed))return result('association-review-required');
   const v=await ports.verifyCommitted({owner:scope.owner,sessionId:scope.sessionId,epoch:scope.epoch,admissionId,admissionOrdinal,operationId,issuedSeq,recordId:completed});
   if(v?.verified!==true||!scopeSame(scope,v)||v.admissionId!==admissionId||v.admissionOrdinal!==admissionOrdinal||v.operationId!==operationId||v.issuedSeq!==issuedSeq||v.recordId!==completed)return result('association-review-required');
   return result('association-confirmed',completed);
  }catch{return result('association-review-required')}finally{busy=false}
 }});
}

/* Shared synthetic transaction store; no actual database, driver or auth. */
import {createM004OrdinalAdmission} from '../js/mmhvault-m004-ordinal-admission.mjs';
import {createM004OrdinalDispatch} from '../js/mmhvault-m004-ordinal-dispatch.mjs';
import {createM004OrdinalAssociation} from '../js/mmhvault-m004-ordinal-association.mjs';
import {createM004IssuedRecovery} from '../js/mmhvault-m004-issued-recovery.mjs';
import {emptyHierarchy,addType,addTransaction,addCategory} from '../js/mmhvault-v11-manage-hierarchy-model.mjs';
import {emptyNestedConfig,changeNestedConfig} from '../js/mmhvault-nested-persistence-m004.mjs';
export async function runOrdinalSaveIntegration(){
 const owner='00000000-0000-4000-8000-000000000001',sessionId='00000000-0000-4000-8000-000000000002',admissionId='00000000-0000-4000-8000-000000000003',operationId='00000000-0000-4000-8000-000000000004',recordId='9007199254740993',issuedSeq='9007199254740995',admissionOrdinal='9007199254740997';
 const ids={type:'expense',transaction:'expense-tx',category:'dining'},canonical={type:'Expense',group:'Expense',category:'Dining'},intent={ids,canonical,path:[{id:'breakfast',name:'Breakfast'}]},hash='a'.repeat(64);
 const copy=x=>JSON.parse(JSON.stringify(x));
 function fixture(fault=''){
  const graph=emptyHierarchy(owner);addType(graph,owner,'Expense','Expense',()=>ids.type);addTransaction(graph,owner,'Expense',ids.type,'Expense|Expense',()=>ids.transaction);addCategory(graph,owner,'Dining',ids.transaction,()=>ids.category);
  const nested=changeNestedConfig(emptyNestedConfig(owner),owner,graph,ids,{kind:'add',id:'breakfast',name:'Breakfast',parent:null});
  let db={admission:fault!=='missing-admission',consumed:false,receipt:null,ledger:[],config:{user_id:owner,config:{txHierarchyV11:graph,m003:{keep:'123.456'}},subcategories_m004:nested,updated_at:'2026-12-10T00:00:00Z'}},issues=0,inserts=0,patches=0,txs=0;
  const scope=()=>({authorized:fault!=='denied',aal:'aal2',owner,sessionId,epoch:1});
  const proof=x=>({...scope(),verified:true,...x});
  const ports={authorize:async()=>scope(),scope:async()=>scope(),
   prepare:async(_tx,x)=>{if(x.admissionId!==admissionId||x.admissionOrdinal!==admissionOrdinal)throw Error('Admission mismatch');return {row:{tx_date:'2026-12-10',type:'Expense',category:'Dining',from_account:'Cash',from_amount:'123.456789',to_account:null,to_amount:'0',note:null},intent,nestedRevision:'1',requestBinding:hash}},
   verifyIssued:async x=>proof({...x,verified:!!db.receipt&&db.receipt.operation_id===x.operationId&&db.receipt.issued_seq===x.issuedSeq&&db.receipt.admission_ordinal===x.admissionOrdinal&&db.receipt.admission_id===x.admissionId,...(fault==='issue-proof-ordinal'?{admissionOrdinal:'1'}:{})}),
   verifyBinding:async(_tx,x)=>x.receipt.issued_seq===issuedSeq&&x.ledger.id===recordId&&x.admissionOrdinal===admissionOrdinal&&x.admissionId===admissionId,
   verifyCommitted:async x=>proof({...x,verified:!!db.receipt&&db.receipt.record_id===x.recordId&&db.ledger.length===1&&db.receipt.admission_ordinal===x.admissionOrdinal&&db.receipt.admission_id===x.admissionId,...(fault==='commit-proof-ordinal'?{admissionOrdinal:'1'}:{})}),
   verifyLedger:async x=>proof({...x,recordId,verified:!!db.receipt&&db.receipt.state==='ledger-confirmed'&&db.ledger.length===1}),
   readPending:async({after})=>db.receipt&&['issued','claiming','ledger-confirmed'].includes(db.receipt.state)&&(after===null||BigInt(db.receipt.issued_seq)>BigInt(after))?[copy(db.receipt)]:[],
   transaction:async run=>{txs++;const d=copy(db);let issuedNow=false,insertedNow=false,associatedNow=false;const q={query:async(sql,args)=>{
    if(sql.includes('FROM public.personal_configuration')){const c=d.config;return [{...(sql.includes(' AS owner,')?{owner,user_id:undefined,config:copy(c.config),subcategories_m004:copy(c.subcategories_m004),stamp:c.updated_at}:copy(c)),exact_config:JSON.stringify(c.config),exact_nested:JSON.stringify(c.subcategories_m004)}].map(x=>{delete x.user_id;if(!sql.includes(' AS owner,'))x.user_id=owner;return x})}
    if(sql.includes('.owner_gate'))return [{owner}];
    if(sql.includes('.issue(')){if(!d.admission||args[0]!==owner||args[1]!==admissionOrdinal||args[2]!==admissionId||args[3]!==hash||args[4]!==d.config.updated_at||args[5]!=='1'||JSON.stringify(JSON.parse(args[6]))!==JSON.stringify(intent))throw Error('No admission');if(d.consumed){if(!d.receipt)throw Error('Retired');return [{issued_seq:issuedSeq,operation_id:operationId}]}issues++;issuedNow=true;d.consumed=true;d.receipt={owner,issued_seq:issuedSeq,operation_id:operationId,admission_id:admissionId,admission_ordinal:admissionOrdinal,request_binding:hash,expected_config_stamp:d.config.updated_at,expected_nested_revision:'1',intent:copy(intent),state:'issued',revision:'1',record_id:null};return [{issued_seq:issuedSeq,operation_id:operationId}]}
    if(sql.includes('FROM m004_admission_window_qa.operations'))return d.receipt&&args[1]===issuedSeq&&args[2]===operationId?[{...copy(d.receipt),...(fault==='second-ordinal'&&d.receipt.state==='claiming'?{admission_ordinal:'1'}:{})}]:[];
    if(sql.includes('.claim(')){if(!d.receipt||d.receipt.state!=='issued'||args[1]!==issuedSeq||args[2]!==operationId||args[3]!==hash||fault==='expired')return [{claimed:false}];d.receipt.state='claiming';d.receipt.revision='2';return [{claimed:true}]}
    if(sql.startsWith('INSERT INTO public.transactions')){inserts++;insertedNow=true;d.ledger.push({id:recordId,user_id:owner,type:'Expense',category:'Dining'});return [{record_id:recordId}]}
    if(sql.includes('.record_ledger(')){if(fault==='record-failure')throw Error('Rollback');if(args[1]!==issuedSeq||args[2]!==operationId||args[4]!==recordId)throw Error('Binding');d.receipt.state='ledger-confirmed';d.receipt.revision='3';d.receipt.record_id=recordId;return [{record_id:recordId}]}
    if(sql.includes('FROM public.transactions'))return d.ledger.filter(l=>l.id===args[1]&&l.user_id===args[0]);
    if(sql.startsWith('UPDATE public.personal_configuration')){patches++;if(args[1])d.config.config.txHierarchyV11.links[recordId]=JSON.parse(args[3]);d.config.subcategories_m004=JSON.parse(args[4]);d.config.updated_at='2026-12-10T00:00:01Z';return [copy(d.config)]}
    if(sql.includes('.confirm_association(')){associatedNow=true;if(fault==='confirm-failure')throw Error('Rollback');d.receipt.state='association-confirmed';d.receipt.revision='4';return [{confirmed:true}]}
    throw Error('Unexpected query');
   }};const v=await run(q);db=d;if(fault==='issue-response-lost'&&issuedNow||fault==='ledger-response-lost'&&insertedNow||fault==='association-response-lost'&&associatedNow)throw Error('Unknown commit');return v}
  };
  return {ports,issue:(ordinal=admissionOrdinal)=>createM004OrdinalAdmission({enabled:true,ports}).issue(admissionId,ordinal),save:(s=issuedSeq)=>createM004OrdinalDispatch({enabled:true,ports}).save(operationId,s),associate:(s=issuedSeq)=>createM004OrdinalAssociation({enabled:true,ports}).associate(operationId,s),recover:(after=null)=>createM004IssuedRecovery({enabled:true,ports}).discover({after}),db:()=>db,counts:()=>({issues,inserts,patches,txs}),retire:()=>{db.receipt=null;}};
 }
 const checks=[],ck=(name,ok)=>checks.push({name,ok:!!ok});let f=fixture(),r;
 r=await createM004OrdinalAdmission({ports:f.ports}).issue(admissionId,admissionOrdinal);ck('default closed',r.status==='closed'&&f.counts().txs===0);
 r=await f.save();ck('missing key cannot reserve or insert',r.status==='review-required'&&f.counts().issues===0&&f.counts().inserts===0);
 r=await f.issue();ck('server issued exact sequence and UUID',r.status==='issued'&&r.issuedSeq===issuedSeq&&r.operationId===operationId&&r.admissionOrdinal===admissionOrdinal&&r.admissionId===admissionId);
 r=await f.issue();ck('same admission returns same operation',r.status==='issued'&&f.counts().issues===1);
 r=await f.recover();ck('new device discovers issued operation',r.items[0]?.issuedSeq===issuedSeq&&r.items[0]?.status==='issued-review');
 r=await f.save('9007199254740994');ck('incorrect sequence rejected',r.status==='review-required'&&f.counts().inserts===0);
 r=await f.save();ck('issued operation saves once',r.status==='ledger-confirmed-association-pending'&&f.db().ledger.length===1);
 r=await f.recover();ck('read-only recovery returns exact key',r.items[0]?.status==='association-pending'&&r.items[0]?.recordId===recordId&&r.items[0]?.issuedSeq===issuedSeq&&!r.repeatLedger);
 r=await f.recover(issuedSeq);ck('exact bigint cursor',r.items.length===0);
 r=await f.associate();ck('same operation metadata and receipt complete',r.status==='association-confirmed'&&f.db().config.subcategories_m004.links[0]?.recordId===recordId&&f.db().receipt.state==='association-confirmed');
 ck('legacy M003 retained',f.db().config.config.m003.keep==='123.456');
 r=await f.save();ck('completed dispatch not repeated',r.status==='review-required'&&f.counts().inserts===1);
 r=await f.associate();ck('completed association no duplicate patch',r.status==='association-confirmed'&&f.counts().patches===1);
 f.retire();r=await f.save();ck('retired key cannot recreate receipt',r.status==='review-required'&&f.counts().inserts===1);
 r=await f.issue();ck('consumed admission cannot reissue after retirement',r.status==='issuance-review-required'&&f.counts().issues===1);
 for(const fault of ['missing-admission','denied']){f=fixture(fault);r=await f.issue();ck(fault+' blocks issuance',r.status==='issuance-review-required'&&f.counts().issues===0)}
 f=fixture('issue-response-lost');r=await f.issue();ck('unknown issue commit no new key',r.status==='issuance-review-required'&&f.counts().issues===1);r=await f.issue();ck('same admission reconciles issuance',r.status==='issued'&&f.counts().issues===1);
 f=fixture('expired');await f.issue();r=await f.save();ck('expired claim blocked',r.status==='review-required'&&f.counts().inserts===0);
 for(const fault of ['record-failure','ledger-response-lost']){f=fixture(fault);await f.issue();r=await f.save();ck(fault+' no false success',r.status==='review-required'&&f.db().ledger.length===(fault==='record-failure'?0:1));await f.save();ck(fault+' no dispatch replay',f.counts().inserts===1)}
 for(const fault of ['confirm-failure','association-response-lost']){f=fixture(fault);await f.issue();await f.save();r=await f.associate();ck(fault+' no false success',r.status==='association-review-required'&&f.db().receipt.state===(fault==='confirm-failure'?'ledger-confirmed':'association-confirmed')&&f.counts().inserts===1)}
 f=fixture();r=await f.issue(Number(admissionOrdinal));ck('unsafe numeric ordinal denied before transaction',r.status==='invalid-admission'&&f.counts().txs===0);
 f=fixture();r=await f.issue('9007199254740996');ck('wrong ordinal cannot issue',r.status==='issuance-review-required'&&f.counts().issues===0);
 f=fixture('issue-proof-ordinal');r=await f.issue();ck('wrong ordinal in independent issuance proof',r.status==='issuance-review-required'&&f.counts().issues===1);
 f=fixture('second-ordinal');await f.issue();r=await f.save();ck('changed ordinal after claim prevents ledger insert',r.status==='review-required'&&f.counts().inserts===0);
 f=fixture('commit-proof-ordinal');await f.issue();r=await f.save();ck('wrong ordinal in commit proof no false success',r.status==='review-required'&&f.db().ledger.length===1);
 r=await f.associate();ck('wrong ordinal in association proof no false success',r.status==='association-review-required'&&f.db().receipt.state==='association-confirmed');
 return {total:checks.length,passed:checks.filter(x=>x.ok).length,checks};
}

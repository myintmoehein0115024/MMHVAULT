import {createM004NativeAssociation} from '../js/mmhvault-m004-native-association.mjs';
import {emptyHierarchy,addType,addTransaction,addCategory,recordLink} from '../js/mmhvault-v11-manage-hierarchy-model.mjs';
import {emptyNestedConfig,changeNestedConfig} from '../js/mmhvault-nested-persistence-m004.mjs';
export async function runNativeAssociationChecks(){
 const owner='00000000-0000-4000-8000-000000000001',sessionId='00000000-0000-4000-8000-000000000002',operationId='00000000-0000-4000-8000-000000000003',recordId='9007199254740993';
 const ids={type:'expense',transaction:'expense-tx',category:'dining'},canonical={type:'Expense',group:'Expense',category:'Dining'};
 const copy=x=>JSON.parse(JSON.stringify(x));
 function fixture(fault='',rootOnly=false){
  const graph=emptyHierarchy(owner);addType(graph,owner,'Expense','Expense',()=>ids.type);addTransaction(graph,owner,'Expense',ids.type,'Expense|Expense',()=>ids.transaction);addCategory(graph,owner,'Dining',ids.transaction,()=>ids.category);
  let n=rootOnly?null:changeNestedConfig(emptyNestedConfig(owner),owner,graph,ids,{kind:'add',id:'breakfast',name:'Breakfast',parent:null});
  const intent={ids,canonical,path:rootOnly?[]:[{id:'breakfast',name:'Breakfast'}]};
  const receipt={owner,operation_id:operationId,request_binding:'a'.repeat(64),expected_nested_revision:rootOnly?'0':'1',intent,state:'ledger-confirmed',revision:'3',record_id:recordId};
  if(fault==='existing-root')recordLink(graph,owner,recordId,ids.type,ids.transaction,ids.category);
  if(fault==='stale-revision')n=changeNestedConfig(n,owner,graph,ids,{kind:'rename',id:'breakfast',name:'Morning'});
  if(fault==='wrong-path')receipt.intent.path=[{id:'breakfast',name:'Wrong'}];
  if(fault==='rounded-id')receipt.record_id=9007199254740992;
  let db={config:{user_id:owner,config:{txHierarchyV11:graph,m003:{amount:'123.456'},other:{keep:true}},subcategories_m004:n,updated_at:'2026-12-10T00:00:00Z'},receipt};
  let writes=0,confirms=0,txs=0,auth=0,reads=0,queries=[];
  const scope=()=>({authorized:fault!=='denied',aal:'aal2',owner,sessionId,epoch:fault==='session-change'&&++auth>1?2:1});
  const ports={authorize:async()=>scope(),verifyBinding:async()=>fault!=='binding-failure',verifyCommitted:async()=>({...scope(),verified:fault!=='readback-failure',operationId,recordId}),
   transaction:async run=>{txs++;const d=copy(db);const q={query:async(sql,args)=>{
    if(sql.startsWith('SELECT user_id')){queries.push('config');return [{...copy(d.config),exact_config:JSON.stringify(d.config.config),exact_nested:d.config.subcategories_m004===null?null:JSON.stringify(d.config.subcategories_m004)}]}
    if(sql.includes('FROM m004_ledger_receipt_candidate.operations')){queries.push('receipt');return [copy(d.receipt)]}
    if(sql.includes('FROM public.transactions')){queries.push('ledger');reads++;return fault==='deleted'?[]:[{id:recordId,user_id:fault==='wrong-owner'?sessionId:owner,type:'Expense',category:fault==='edited'?'Other':'Dining'}]}
    if(sql.startsWith('UPDATE public.personal_configuration')){writes++;if(fault==='cas-failure')return [];if(args[1])d.config.config.txHierarchyV11.links[recordId]=JSON.parse(args[3]);d.config.subcategories_m004=JSON.parse(args[4]);d.config.updated_at='2026-12-10T00:00:01Z';return [copy(d.config)]}
    if(sql.includes('.confirm_association(')){confirms++;if(fault==='confirm-failure')throw Error('rollback');d.receipt.state='association-confirmed';d.receipt.revision='4';return [{confirmed:true}]}
    throw Error('Unexpected SQL');
   }};const v=await run(q);db=d;if(fault==='lost-response'&&txs===1)throw Error('unknown');return v}};
  return {ports,run:()=>createM004NativeAssociation({enabled:true,ports}).associate(operationId),db:()=>db,writes:()=>writes,confirms:()=>confirms,txs:()=>txs,reads:()=>reads,queries};
 }
 const checks=[],ck=(name,ok)=>checks.push({name,ok:!!ok});
 let f=fixture(),r=await createM004NativeAssociation({ports:f.ports}).associate(operationId);ck('default closed',r.status==='closed'&&f.txs()===0);
 r=await f.run();ck('missing legacy and nested path saved together',r.status==='association-confirmed'&&f.db().config.subcategories_m004.links[0].recordId===recordId&&f.db().receipt.state==='association-confirmed');
 ck('canonical lock order',f.queries.slice(0,3).join()==='config,receipt,ledger');
 ck('unrelated M003 and legacy fields preserved',f.db().config.config.m003.amount==='123.456'&&f.db().config.config.other.keep);
 r=await f.run();ck('confirmed replay is read-only',r.status==='association-confirmed'&&f.writes()===1&&f.confirms()===1);
 f=fixture('existing-root');r=await f.run();ck('existing matching legacy root accepted',r.status==='association-confirmed'&&f.db().config.subcategories_m004.links.length===1);
 f=fixture('',true);r=await f.run();ck('root-only leaves nested field null',r.status==='association-confirmed'&&f.db().config.subcategories_m004===null);
 for(const fault of ['denied','stale-revision','wrong-path','rounded-id','deleted','edited','wrong-owner','binding-failure','session-change']){
  f=fixture(fault);r=await f.run();ck(fault+' blocks metadata write',r.status==='association-review-required'&&f.writes()===0&&f.confirms()===0);
 }
 for(const fault of ['cas-failure','confirm-failure']){
  f=fixture(fault);r=await f.run();ck(fault+' leaves metadata and receipt unchanged',r.status==='association-review-required'&&f.db().config.subcategories_m004.links.length===0&&f.db().receipt.state==='ledger-confirmed');
 }
 for(const fault of ['lost-response','readback-failure']){
  f=fixture(fault);r=await f.run();ck(fault+' no false success',r.status==='association-review-required'&&f.db().receipt.state==='association-confirmed'&&!r.repeatLedger);
  r=await f.run();ck(fault+' recovery no duplicate metadata write',f.writes()===1&&f.confirms()===1&&!r.repeatLedger);
 }
 return {total:checks.length,passed:checks.filter(x=>x.ok).length,checks};
}

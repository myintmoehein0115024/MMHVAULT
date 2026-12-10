/* Repeatable, synthetic-only integrated lifecycle acceptance.
 * No network, Auth provider, real account, browser, financial data or ledger API.
 * Native ledger confirmation is simulated once; the column transport must never insert a ledger row.
 */
import {emptyHierarchy,addType,addTransaction,addCategory,recordLink} from '../js/mmhvault-v11-manage-hierarchy-model.mjs';
import {readM004Column} from '../js/mmhvault-nested-config-column-m004.mjs';
import {createM004ColumnTransport} from '../js/mmhvault-nested-column-transport-m004.mjs';
import {createM004ManagePort} from '../js/mmhvault-nested-manage-port-m004.mjs';
import {captureM004LedgerAssociation} from '../js/mmhvault-nested-ledger-association-m004.mjs';
import {reviewNestedLifecycle} from '../js/mmhvault-nested-lifecycle-m004.mjs';
const A='synthetic-a',B='synthetic-b',ids={type:'type',transaction:'txn',category:'cat'},stamp='2026-12-10T01:00:00.000Z';
const copy=x=>JSON.parse(JSON.stringify(x));
function fixture({association=true}={}){
 const rows=new Map(),ledger=new Map(),operations=new Map(),stats={writes:0,ledgerWrites:0,confirmedReads:0,reads:0};
 let scope={owner:A,configOwner:A,generation:1,ready:true,syntheticOnly:true,isolatedWorkspace:true,realSession:false},fault='',next=9007199254740993n;
 for(const owner of [A,B]){
  const graph=emptyHierarchy(owner);addType(graph,owner,'Expense','Expense',()=>ids.type);addTransaction(graph,owner,'Expense',ids.type,'Expense|Expense',()=>ids.transaction);addCategory(graph,owner,'Dining',ids.transaction,()=>ids.category);
  rows.set(owner,{user_id:owner,updated_at:stamp,config:{accounts:[],txHierarchyV11:graph},subcategories_m004:null});
 }
 function assertScope(owner){if(owner!==scope.owner)throw Error('Synthetic owner mismatch')}
 function row(){return copy(rows.get(scope.owner))}
 const db={auth:{getUser:async()=>({data:{user:{id:scope.owner}}})},from(table){
  if(table!=='personal_configuration')throw Error('Forbidden table');
  let patch=null,fields='',filters=[];
  const q={select(x){fields=x;return q},update(x){patch=copy(x);return q},eq(k,v){filters.push([k,v]);return q},is(k,v){filters.push([k,v]);return q},async maybeSingle(){
   const owner=filters.find(([k])=>k==='user_id')?.[1];assertScope(owner);const old=rows.get(owner);
   if(!patch){stats.reads++;if(fields!=='user_id,config,updated_at,subcategories_m004'||filters.length!==1)throw Error('Read scope');return {data:copy(old)}}
   stats.writes++;
   if(Object.keys(patch).sort().join(',')!=='subcategories_m004,updated_at'||fields!=='user_id,updated_at'||filters.length!==3)throw Error('Write scope');
   const actual=k=>k==='subcategories_m004->>revision'?String(old.subcategories_m004?.revision):old[k];
   if(fault==='conflict'||!filters.every(([k,v])=>actual(k)===v)){fault='';return {data:null}}
   if(fault==='error'){fault='';return {error:{message:'fixture error'}}}
   rows.set(owner,{...old,...patch});
   if(fault==='lost'){fault='';throw Error('Fixture response lost after update')}
   return {data:{user_id:owner,updated_at:patch.updated_at}};
  }};return q
 }};
 const source={syntheticOnly:true,async readConfirmed({owner,operationId,recordId}){
  assertScope(owner);stats.confirmedReads++;
  const op=operations.get(owner+':'+operationId);
  if(!op||op.recordId!==recordId)return null;
  const value=ledger.get(recordId);return value?copy(value):null;
 }};
 const transport=createM004ColumnTransport({enabled:true,db,scope:()=>scope,now:()=>Date.parse(stamp)+1000,syntheticAssociation:association?source:null});
 const port=createM004ManagePort({enabled:true,transport,scope:()=>scope});
 const action=(kind,extra)=>{const v=port.view();return port.change({ids,action:{kind,...extra},expectedTicket:v.snapshot.ticket,expectedStamp:v.snapshot.stamp,expectedRevision:v.snapshot.revision})};
 const select=(path)=>{const v=port.view(),s=v.snapshot;return {status:'selection-only',ticket:s.ticket,stamp:s.stamp,revision:s.revision,ids,path}};
 function nativeOnce(captured){
  const owner=scope.owner;assertScope(captured.intent.owner);
  const k=owner+':'+captured.operationId;
  if(operations.has(k))throw Error('Fixture native replay forbidden');
  const recordId=String(next++),values=copy(captured.intent.canonical);
  const saved={id:recordId,user_id:owner,...values};
  const current=rows.get(owner);recordLink(current.config.txHierarchyV11,owner,recordId,ids.type,ids.transaction,ids.category);
  current.updated_at=new Date(Date.parse(current.updated_at)+1).toISOString();
  const receipt={status:'ledger-confirmed',owner,operationId:captured.operationId,recordId,values};
  ledger.set(recordId,saved);operations.set(k,receipt);stats.ledgerWrites++;return copy(receipt);
 }
 function projection(){const c=readM004Column(row(),scope.owner);return reviewNestedLifecycle({owner:scope.owner,graph:c.graph,nested:c.nested,rows:[...ledger.values()].filter(x=>x.user_id===scope.owner),historyComplete:true})}
 return {transport,port,stats,row,action,select,nativeOnce,projection,scope:x=>scope={...scope,...x},switchTo:owner=>scope={...scope,owner,configOwner:owner,generation:scope.generation+1},fault:x=>fault=x,readLedger:id=>copy(ledger.get(id))};
}
export async function runM004ColumnLifecycleChecks(){
 const checks=[];const ck=(name,pass)=>checks.push({name,pass:!!pass});const rejects=async fn=>{try{await fn();return false}catch{return true}};
 async function ready(f){await f.port.refresh();await f.action('add',{id:'breakfast',name:'Breakfast',parent:null});await f.action('add',{id:'coffee',name:'Coffee',parent:'breakfast'});return f}
 const capture=(f,op='op-a',path=[{id:'breakfast',name:'Breakfast'},{id:'coffee',name:'Coffee'}])=>captureM004LedgerAssociation({owner:f.row().user_id,row:f.row(),selection:f.select(path),operationId:op});
 let f=fixture(),v=await f.port.refresh();ck('legacy null column loads',v.editable&&v.snapshot.revision===0);
 v=await f.action('add',{id:'breakfast',name:'Breakfast',parent:null});ck('Manage root CAS verified',v.status==='verified'&&v.snapshot.revision===1);
 v=await f.action('add',{id:'coffee',name:'Coffee',parent:'breakfast'});ck('Manage child CAS verified',v.status==='verified'&&v.snapshot.revision===2&&v.snapshot.roots[0].nodes.some(x=>x.parent==='breakfast'));
 let captured=capture(f),receipt=f.nativeOnce(captured);ck('one exact synthetic ledger receipt',receipt.recordId==='9007199254740993'&&f.stats.ledgerWrites===1);
 ck('fixture native replay refused',await rejects(()=>f.nativeOnce(captured))&&f.stats.ledgerWrites===1);
 let result=await f.transport.associateConfirmed({captured,receipt});ck('association CAS verified',result.status==='verified'&&result.repeatLedger===false&&f.stats.writes===3&&f.stats.ledgerWrites===1);
 let p=f.projection();ck('verified full historical path',p.verified.length===1&&p.verified[0].path.map(x=>x.name).join('/')==='Breakfast/Coffee');
 result=await f.transport.associateConfirmed({captured,receipt});ck('duplicate association no write',result.status==='already-associated'&&f.stats.writes===3&&f.stats.ledgerWrites===1);
 await f.port.refresh();await f.action('rename',{id:'coffee',name:'Tea'});ck('rename preserves original history',f.projection().verified[0].path[1].name==='Coffee');
 await f.action('archive',{id:'breakfast'});ck('archive preserves historical path',f.projection().verified.length===1&&f.port.view().snapshot.roots[0].nodes.find(x=>x.id==='breakfast').archived);
 f.switchTo(B);v=await f.port.refresh();ck('other owner independent null column',v.snapshot.revision===0&&f.projection().verified.length===0);
 result=await f.transport.associateConfirmed({captured,receipt});ck('cross-owner association blocked',result.status==='association-unverified'&&f.stats.ledgerWrites===1&&f.stats.writes===5);
 f.switchTo(A);await f.port.refresh();ck('original owner retained history',f.projection().verified.length===1);
 f=await ready(fixture());captured=capture(f);receipt=f.nativeOnce(captured);f.fault('lost');result=await f.transport.associateConfirmed({captured,receipt});ck('lost metadata response pending',result.status==='unverified'&&result.repeatLedger===false&&f.transport.hasPending()&&f.stats.writes===3);
 ck('pending blocks repeated association',await rejects(()=>f.transport.associateConfirmed({captured,receipt}))&&f.stats.writes===3);
 ck('pending blocks Manage mutation',await rejects(()=>f.transport.manage({ids,expectedStamp:f.row().updated_at,expectedRevision:3,action:{kind:'rename',id:'coffee',name:'Tea'}})));
 f.switchTo(B);ck('other owner cannot see pending',!f.transport.hasPending()&&await rejects(()=>f.transport.recover()));f.switchTo(A);
 result=await f.transport.recover();ck('same owner recovers metadata read-only',result.status==='verified'&&result.operationKind==='association'&&!f.transport.hasPending()&&f.stats.writes===3&&f.stats.ledgerWrites===1&&f.projection().verified.length===1);
 f=await ready(fixture());captured=capture(f);receipt=f.nativeOnce(captured);f.fault('conflict');result=await f.transport.associateConfirmed({captured,receipt});ck('metadata CAS conflict never replays ledger',result.status==='conflict'&&result.repeatLedger===false&&!f.transport.hasPending()&&f.stats.ledgerWrites===1&&f.projection().verified.length===0);
 f=await ready(fixture());captured=capture(f);receipt=f.nativeOnce(captured);await f.port.refresh();await f.action('rename',{id:'coffee',name:'Tea'});const prior=f.stats.writes;result=await f.transport.associateConfirmed({captured,receipt});ck('changed nested revision requires review',result.status==='association-unverified'&&result.reason==='nested-revision'&&f.stats.writes===prior&&f.stats.ledgerWrites===1);
 f=await ready(fixture());captured=capture(f,'root-op',[]);receipt=f.nativeOnce(captured);result=await f.transport.associateConfirmed({captured,receipt});ck('root-only requires no metadata update',result.status==='root-only'&&f.stats.writes===2&&f.stats.ledgerWrites===1);
 f=await ready(fixture());captured=capture(f);receipt=f.nativeOnce(captured);let before=f.stats.confirmedReads;result=await f.transport.associateConfirmed({captured,receipt:{...receipt,recordId:Number(receipt.recordId)}});ck('rounded ID rejected before source read',result.status==='association-unverified'&&f.stats.confirmedReads===before&&f.stats.writes===2);
 result=await f.transport.associateConfirmed({captured,receipt:{...receipt,operationId:'different'}});ck('uncorrelated operation rejected before source read',result.status==='association-unverified'&&f.stats.confirmedReads===before);
 f.scope({realSession:true});ck('real-session association refused',await rejects(()=>f.transport.associateConfirmed({captured,receipt}))&&f.stats.confirmedReads===before);
 f=await ready(fixture({association:false}));captured=capture(f);receipt=f.nativeOnce(captured);ck('association source default closed',await rejects(()=>f.transport.associateConfirmed({captured,receipt}))&&f.stats.writes===2);
 f=await ready(fixture());captured=capture(f);receipt=f.nativeOnce(captured);f.fault('error');result=await f.transport.associateConfirmed({captured,receipt});ck('uncertain metadata failure pending',result.status==='unverified'&&f.transport.hasPending());
 f.scope({realSession:true});before=f.stats.reads;result=await f.transport.recover();ck('association recovery refused outside fixture',result.status==='unverified'&&f.stats.reads===before&&f.transport.hasPending());
 f.scope({realSession:false});result=await f.transport.recover();ck('unconfirmed metadata requires explicit review',result.status==='review-required'&&result.operationKind==='association'&&result.reason==='cloud-state-differs');
 const review=readM004Column(result.row,A);
 ck('review cannot auto-acknowledge',await rejects(()=>f.transport.acceptCurrent({expectedStamp:review.stamp,expectedRevision:review.nested.revision})));
 result=await f.transport.acceptCurrent({acknowledge:true,expectedStamp:review.stamp,expectedRevision:review.nested.revision});ck('explicit review not false success',result.status==='reconciled'&&result.operationKind==='association'&&!f.transport.hasPending()&&f.stats.ledgerWrites===1&&f.projection().verified.length===0);
 return {total:checks.length,passed:checks.filter(x=>x.pass).length,results:checks};
}

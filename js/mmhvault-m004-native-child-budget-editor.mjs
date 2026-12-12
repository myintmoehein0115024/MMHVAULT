/* Candidate: one child allocation draft at a time. No database, storage or auto-save.
 * The caller provides a verified current M003/M004 input and operation IDs.
 * The separate transport must revalidate the prepared patch on the server. */
import {createChildBudgetWire} from './mmhvault-nested-child-budget-wire-m004.mjs';
import {prepareNativeChildBudgetSave} from './mmhvault-m004-native-child-budget-save.mjs';
const clone=x=>JSON.parse(JSON.stringify(x));
const stable=x=>JSON.stringify(x,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const exactAmount=s=>typeof s==='string'&&/^(?:0|[1-9]\d{0,13})(?:\.\d{1,2})?$/.test(s)&&Number.isSafeInteger(Math.round(Number(s)*100))?Number(s):null;
export function createNativeChildBudgetEditor({enabled=false,readInput,newOperationId,newToken}={}){
 const closed=()=>({status:'closed'});
 if(enabled!==true||typeof readInput!=='function'||typeof newOperationId!=='function'||typeof newToken!=='function')return Object.freeze({read:closed,edit:closed,prepare:closed,reset(){}});
 let draft=null;
 function load(){
  const input=readInput(),b=input?.budget,s=input?.snapshot;
  if(input?.nativeEntries!==true||!b||!Object.hasOwn(b,'m004_child_budget')||s?.isCurrent?.()!==true)return null;
  const wire=createChildBudgetWire({input}),c=wire.context(),raw=b.m004_child_budget;
  let plan;
  if(raw===null)plan=wire.empty();
  else{
   const keys=['version','owner','month','currency','parentToken','categoryRevision','revision','allocations'];
   if(typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length!==keys.length||!keys.every(k=>Object.hasOwn(raw,k))||raw.version!==1||raw.owner!==c.owner||raw.month!==c.month||raw.currency!==c.currency)return null;
   if(raw.parentToken!==c.parentToken||raw.categoryRevision!==c.categoryRevision)return {status:'rebase-required'};
   const d=wire.decode({user_id:c.owner,month:c.month+'-01',currency:c.currency,parent_token:c.parentToken,category_revision:c.categoryRevision,revision:raw.revision,allocations:raw.allocations,bound_token:c.parentToken,bound_category_revision:c.categoryRevision,bound_currency:c.currency});
   if(d.status!=='ok')return {status:'rebase-required'};plan=d.plan;
  }
  const key=stable([c.owner,input.sessionGeneration,c.month,c.currency,c.parentToken,c.categoryRevision,plan.revision,c.catalog,c.caps,raw,input.currency]);
  return {status:'ready',input,wire,c,plan,key};
 }
 function get(){
  try{
   const x=load();
   if(x?.status!=='ready'){draft=null;return {status:x?.status||'unavailable'}}
   if(draft&&draft.key!==x.key){draft=null;return {status:'context-changed'}}
   return x;
  }catch{draft=null;return {status:'unavailable'}}
 }
 function result(x,p=x.plan){return {status:'ready',owner:x.c.owner,month:x.c.month,sourceCurrency:x.c.currency,revision:x.plan.revision,view:x.wire.view(p),draft:draft?clone(draft.selection):null}}
 function read(){const x=get();if(x.status!=='ready')return x;try{return result(x,draft?.candidate||x.plan)}catch{draft=null;return {status:'unavailable'}}}
 function edit({ids,nodeId,amountText}={}){
  const x=get();if(x.status!=='ready')return x;
  // A rejected edit discards any prior prepared selection, never submits it.
  draft=null;
  const amount=exactAmount(amountText);
  if(amount===null)return {status:'invalid-amount'};
  try{
   const operationId=newOperationId(),nextToken=newToken();
   const candidate=x.wire.edit(x.plan,{operationId,expectedRevision:x.plan.revision,ids,nodeId,amount}).candidate;
   const prepared=prepareNativeChildBudgetSave({enabled:true,input:x.input,expectedRevision:x.plan.revision,expectedParentToken:x.c.parentToken,operationId,nextToken,ids,nodeId,amount});
   if(prepared.status!=='prepared')return {status:prepared.status};
   draft={key:x.key,selection:{ids:clone(ids),nodeId,amountText,amount,expectedRevision:x.plan.revision},candidate,prepared};
   return result(x,candidate);
  }catch{return {status:'invalid-allocation'}}
 }
 function prepare(){
  const x=get();if(x.status!=='ready')return x;
  if(!draft)return {status:'no-draft'};
  // Single consumption; caller cannot obtain the same prepared intent twice.
  const p=clone(draft.prepared);draft=null;return p;
 }
 function takeIntent(){const x=get();if(x.status!=='ready'||!draft)return null;const r=clone(draft.selection);draft=null;return r}
 return Object.freeze({read,edit,prepare,takeIntent,reset(){draft=null}});
}

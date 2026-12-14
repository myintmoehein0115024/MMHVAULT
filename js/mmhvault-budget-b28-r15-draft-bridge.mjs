/* B28 R15: isolated preview-to-save preparation bridge. No RPC, storage, or production mount. */
import {mountBudgetPreviewB25} from './mmhvault-budget-b25-preview.mjs?v=b28-r80';
import {projectLeafBudgetB24} from './mmhvault-budget-b24-leaf-rollup-candidate.mjs?v=b28-r11';
import {budgetB27Candidate} from './mmhvault-budget-b27-atomic-save-candidate.mjs?v=b28-r80';
import {budgetR5Candidate} from './mmhvault-budget-b27-r5-receipt-candidate.mjs?v=b28-r80';
import {createServerReplyGateB28} from './mmhvault-budget-b28-r14-server-reply-gate.mjs?v=b28-r80';
export function createBudgetDraftBridgeB28({read,project,atomic,receipt}={}){
 const closed=(reason,status='unavailable')=>({status,reason,writeEnabled:false,retry:false});
 const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
 const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
 const stable=x=>JSON.stringify(x,(_k,v)=>obj(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
 const clone=x=>JSON.parse(JSON.stringify(x));
 let draft=null,disposed=false;
 function context(){
  try{
   if(disposed||typeof read!=='function')return null;
   const c=read(),p=c?.projection,b=c?.budget;
   if(c?.current?.()!==true||!uuid(p?.owner)||!/^\d{4}-(0[1-9]|1[0-2])$/.test(p.month)||!/^[A-Z]{3}$/.test(p.currency)||!Number.isSafeInteger(p.revision)||p.revision<1||!Number.isSafeInteger(c.generation)||c.generation<0)return null;
   let kind,previewBudget=b;
   if(b===null){
    kind='create';
    const absence={owner:p.owner,month:p.month,currency:p.currency,categoryRevision:p.revision,rowAbsent:true};
    if(p.status!=='not-set'||!uuid(c.seedToken)||stable(c.absence)!==stable(absence))return null;
    previewBudget={user_id:p.owner,budget_month:p.month+'-01',currency:p.currency,monthly_amount:0,category_budgets:{},personal_category_budgets:{},budget_write_token:c.seedToken,budget_expected_token:null,budget_rollup_mode:'leaf-rollup-v1',m004_child_budget:null};
   }else{
    if(!obj(b)||b.user_id!==p.owner||b.budget_month!==p.month+'-01'||b.currency!==p.currency||!uuid(b.budget_write_token)||b.budget_expected_token!==null||!Object.hasOwn(b,'m004_child_budget'))return null;
    const mode=b.budget_rollup_mode??'legacy';
    if(!['legacy','leaf-rollup-v1'].includes(mode))return null;
    kind=mode==='legacy'?'convert':'edit';
   }
   const stamp=stable([p.owner,p.month,p.currency,p.revision,p.status,c.generation,kind,previewBudget]);
   return {...c,kind,previewBudget,stamp};
  }catch{return null}
 }
 function current(stamp){return context()?.stamp===stamp}
 function readPreview(){
  const c=context();
  if(!c){draft=null;return null}
  if(draft&&draft.stamp!==c.stamp)draft=null;
  return {projection:c.projection,budget:c.previewBudget,generation:c.generation,current:()=>current(c.stamp)};
 }
 function calculate({projection,budget,edits=[]}={}){
  try{
   const c=context();
   if(!c||typeof project!=='function'||!Array.isArray(edits)||stable(projection)!==stable(c.projection)||stable(budget)!==stable(c.previewBudget)||c.kind==='convert'&&edits.length){draft=null;return closed('draft context changed')}
   const result=project({projection:c.projection,budget:c.previewBudget,edits});
   if(!current(c.stamp)||!['preview-ready','review-required'].includes(result?.status)||result.writeEnabled!==false){draft=null;return closed('projection unavailable')}
   draft={stamp:c.stamp,edits:clone(edits),status:result.status};
   if(c.kind!=='convert')return result;
   const readonly=n=>({...n,editable:false,children:n.children.map(readonly)});
   return {...result,groups:result.groups.map(g=>({...g,rows:g.rows.map(readonly)}))};
  }catch{draft=null;return closed('invalid draft')}
 }
 function prepare({operationId,nextToken,reviewConfirmation}={}){
  try{
   const c=context(),d=draft;
   if(!c||!d||d.stamp!==c.stamp||!uuid(operationId)||!uuid(nextToken)||operationId===nextToken||typeof receipt?.envelope!=='function'||typeof atomic?.prepare!=='function')return closed('draft unavailable');
   const live=()=>current(c.stamp)&&draft===d;
   const {projection,budget,kind}=c;
   if(kind!=='convert'&&(d.status!=='preview-ready'||!d.edits.length||reviewConfirmation!==undefined))return closed('valid leaf changes required');
   if(kind==='convert'&&d.edits.length)return closed('conversion must preserve saved leaves');
   let prepared;
   if(kind==='create'){
    if(typeof receipt.prepareFirst!=='function')return closed('first save unavailable');
    prepared=receipt.prepareFirst({enabled:true,projection,absence:c.absence,current:live,edits:clone(d.edits),operationId,nextToken,seedToken:c.seedToken});
   }else{
    const expected={owner:projection.owner,month:projection.month,currency:projection.currency,token:budget.budget_write_token,categoryRevision:projection.revision,revision:budget.m004_child_budget?.revision??0};
    prepared=atomic.prepare({enabled:true,projection,budget,current:live,expected,operationId,nextToken,kind,edits:clone(d.edits),reviewConfirmation});
   }
   if(!live())return closed('draft changed','conflict');
   if(prepared?.status!=='candidate-prepared'){
    if(prepared?.status==='confirmation-required'&&kind==='convert'&&obj(prepared.binding))return {...closed('explicit conversion review required','confirmation-required'),binding:clone(prepared.binding)};
    return closed(prepared?.reason??'save preparation unavailable',prepared?.status??'unavailable');
   }
   const envelope=receipt.envelope({prepared,kind,projection,sourceRow:budget,current:live,reviewConfirmation});
   if(!live()||envelope?.status!=='envelope-ready'||envelope.writeEnabled!==false||envelope.retry!==false)return closed('save envelope unavailable');
   return {...closed('isolated preparation only','prepared'),kind,envelope:clone(envelope),requiresServerReview:kind==='convert'};
  }catch{return closed('save preparation unavailable')}
 }
 return Object.freeze({readPreview,calculate,prepare,dispose(){disposed=true;draft=null},writeEnabled:false});
}

export function mountBudgetSavePreviewB28({host,read,locale,translate}={}){
 const bridge=createBudgetDraftBridgeB28({read,project:projectLeafBudgetB24,atomic:budgetB27Candidate,receipt:budgetR5Candidate});
 const preview=mountBudgetPreviewB25({host,read:bridge.readPreview,calculate:bridge.calculate,locale,translate});
 if(!preview){bridge.dispose();return null}
 const gate=createServerReplyGateB28({verifyReceipt:budgetR5Candidate.verifyReceipt});
 return Object.freeze({refresh:preview.refresh,prepare:bridge.prepare,review:gate.review,committed:gate.committed,dispose(){bridge.dispose();preview.dispose()},writeEnabled:false});
}

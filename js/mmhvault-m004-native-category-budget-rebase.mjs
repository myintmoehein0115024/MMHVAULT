/* Closed candidate for amount-preserving forward category rebind.
 * Requires paired server guards: canonical root identity pinned, historical
 * node/parent identity preserved, fresh graph locked at write time.
 * No network, auto-save, or automatic retry. */
import {createChildBudgetWire} from './mmhvault-nested-child-budget-wire-m004.mjs';
import {verifyNativeChildBudgetSave} from './mmhvault-m004-native-child-budget-save.mjs';
const object=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,ks)=>object(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const stable=x=>JSON.stringify(x,(_k,v)=>object(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const clone=x=>JSON.parse(JSON.stringify(x));
export function prepareNativeCategoryBudgetRebase({enabled=false,input,expectedParentToken,expectedRevision,expectedCategoryRevision,nextToken,operationId,confirm=false,current}={}){
 if(enabled!==true)return {status:'closed'};
 try{
  const b=input?.budget,s=input?.snapshot,raw=b?.m004_child_budget;
  const live=()=>current?.()===true&&input?.nativeEntries===true&&s?.ready===true&&s.owner===input.owner&&input.configOwner===input.owner&&s.isCurrent?.()===true;
  if(!live()||!uuid(expectedParentToken)||b?.budget_write_token!==expectedParentToken||b.budget_expected_token!==null||!Array.isArray(s.rows)||!s.rows.every(r=>r?.user_id===input.owner&&Object.hasOwn(r,'m004_entry'))||input.nested?.links?.length!==0)return {status:'unverified'};
  if(raw===null)return {status:'not-configured'};
  if(!exact(raw,['version','owner','month','currency','parentToken','categoryRevision','revision','allocations'])||raw.version!==1||raw.owner!==input.owner||raw.month!==input.month||raw.currency!==b.currency||raw.parentToken!==expectedParentToken||!Number.isSafeInteger(raw.revision)||raw.revision<1||raw.revision>=Number.MAX_SAFE_INTEGER||!Number.isSafeInteger(raw.categoryRevision)||raw.categoryRevision<1||!object(raw.allocations))return {status:'unverified'};
  const wire=createChildBudgetWire({input}),c=wire.context();
  if(raw.revision!==expectedRevision||c.categoryRevision!==expectedCategoryRevision)return {status:'conflict'};
  if(c.categoryRevision<raw.categoryRevision)return {status:'conflict'};
  if(c.categoryRevision===raw.categoryRevision)return {status:'unchanged'};
  let d;try{d=wire.decode({user_id:c.owner,month:c.month+'-01',currency:c.currency,parent_token:c.parentToken,category_revision:c.categoryRevision,revision:raw.revision+1,allocations:raw.allocations,bound_token:c.parentToken,bound_category_revision:c.categoryRevision,bound_currency:c.currency})}catch{return {status:'allocation-review-required'}}
  if(d.status!=='ok'||stable(wire.encode(d.plan))!==stable(raw.allocations))return {status:'allocation-review-required'};
  const view=wire.view(d.plan);if(view.childBudgetStatus!=='ready'||!live())return {status:'unverified'};
  if(confirm!==true)return {status:'confirmation-required',fromCategoryRevision:raw.categoryRevision,toCategoryRevision:c.categoryRevision,revision:raw.revision,view};
  if(!uuid(nextToken)||nextToken===expectedParentToken||!uuid(operationId)||!live())return {status:'unverified'};
  const metadata={...clone(raw),parentToken:nextToken,categoryRevision:c.categoryRevision,revision:raw.revision+1};
  return {status:'prepared',kind:'category-rebase',owner:c.owner,month:c.month,expectedParentToken,expectedRevision,operationId,patch:{budget_write_token:nextToken,budget_expected_token:expectedParentToken,m004_child_budget:metadata},base:{currency:b.currency,monthly_amount:b.monthly_amount,category_budgets:clone(b.category_budgets),personal_category_budgets:clone(b.personal_category_budgets)},view};
 }catch{return {status:'unverified'}}
}
export function verifyNativeCategoryBudgetRebase({prepared,row,current}={}){
 return prepared?.kind==='category-rebase'?verifyNativeChildBudgetSave({prepared,row,current}):{status:'unconfirmed',retry:false};
}

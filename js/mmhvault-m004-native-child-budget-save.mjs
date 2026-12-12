/* Review-only same-row child budget mutation preparation.
 * No database client, network, storage or automatic retry.
 * Requires a separately approved server guard for all old/new writers.
 * Uses M003 budget row token CAS and stable M004 node identifiers.
 */
import {createChildBudgetWire} from './mmhvault-nested-child-budget-wire-m004.mjs';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const rev=x=>Number.isSafeInteger(x)&&x>=0;
const object=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,ks)=>object(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const stable=x=>JSON.stringify(x,(_k,v)=>object(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const clone=x=>JSON.parse(JSON.stringify(x));
const fields=['version','owner','month','currency','parentToken','categoryRevision','revision','allocations'];
export function prepareNativeChildBudgetSave({enabled=false,input,expectedRevision,expectedParentToken,operationId,nextToken,ids,nodeId,amount}={}){
 if(enabled!==true)return {status:'closed'};
 try{
  const b=input?.budget,s=input?.snapshot;
  const live=()=>s?.ready===true&&s.owner===input?.owner&&input?.configOwner===input?.owner&&s.isCurrent?.()===true;
  if(!live()||input.nativeEntries!==true||!b||!Object.hasOwn(b,'m004_child_budget')||!uuid(expectedParentToken)||!uuid(nextToken)||nextToken===expectedParentToken||!uuid(operationId)||!rev(expectedRevision)||b.budget_write_token!==expectedParentToken||b.budget_expected_token!==null)return {status:'unverified'};
  const wire=createChildBudgetWire({input}),c=wire.context(),raw=b.m004_child_budget;
  let plan;
  if(raw===null){if(expectedRevision!==0)return {status:'conflict'};plan=wire.empty()}
  else{
   if(!exact(raw,fields)||raw.version!==1||raw.owner!==c.owner||raw.month!==c.month||raw.currency!==c.currency||!rev(raw.revision)||!rev(raw.categoryRevision)||!uuid(raw.parentToken)||!object(raw.allocations))return {status:'unverified'};
   if(raw.parentToken!==c.parentToken||raw.categoryRevision!==c.categoryRevision)return {status:'rebase-required'};
   if(raw.revision!==expectedRevision)return {status:'conflict'};
   const decoded=wire.decode({user_id:c.owner,month:c.month+'-01',currency:c.currency,parent_token:c.parentToken,category_revision:c.categoryRevision,revision:raw.revision,allocations:raw.allocations,bound_token:c.parentToken,bound_category_revision:c.categoryRevision,bound_currency:c.currency});
   if(decoded.status!=='ok')return {status:'unverified'};plan=decoded.plan;
  }
  const {candidate,allocations}=wire.edit(plan,{operationId,expectedRevision,ids,nodeId,amount});
  const next={version:1,owner:c.owner,month:c.month,currency:c.currency,parentToken:nextToken,categoryRevision:c.categoryRevision,revision:candidate.revision,allocations:clone(allocations)};
  if(!live())return {status:'unverified'};
  return {status:'prepared',owner:c.owner,month:c.month,expectedParentToken,expectedRevision,operationId,patch:{budget_write_token:nextToken,budget_expected_token:expectedParentToken,m004_child_budget:next},base:{currency:b.currency,monthly_amount:b.monthly_amount,category_budgets:clone(b.category_budgets),personal_category_budgets:clone(b.personal_category_budgets)}};
 }catch{return {status:'unverified'}}
}
export function verifyNativeChildBudgetSave({prepared,row,current}={}){
 try{
  if(current?.()!==true||prepared?.status!=='prepared'||row?.user_id!==prepared.owner||row.budget_month!==prepared.month+'-01'||row.budget_write_token!==prepared.patch.budget_write_token||row.budget_expected_token!==null||stable(row.m004_child_budget)!==stable(prepared.patch.m004_child_budget))return {status:'unconfirmed',retry:false};
  for(const key of Object.keys(prepared.base))if(stable(row[key])!==stable(prepared.base[key]))return {status:'unconfirmed',retry:false};
  return current()===true?{status:'confirmed',revision:row.m004_child_budget.revision,retry:false}:{status:'unconfirmed',retry:false};
 }catch{return {status:'unconfirmed',retry:false}}
}

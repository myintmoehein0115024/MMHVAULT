/* Default-closed same-row parent/child budget rebase preparation.
 * No database client or automatic writes. The server must enforce the same
 * CAS, ownership, category lock and allocation validation before activation. */
import {createChildBudgetWire} from './mmhvault-nested-child-budget-wire-m004.mjs';
import {verifyNativeChildBudgetSave} from './mmhvault-m004-native-child-budget-save.mjs';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const object=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,ks)=>object(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const stable=x=>JSON.stringify(x,(_k,v)=>object(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const clone=x=>JSON.parse(JSON.stringify(x));
const amount=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=Number.MAX_SAFE_INTEGER/100&&Number.isSafeInteger(Math.round(x*100))&&Math.abs(Math.round(x*100)/100-x)<1e-8;
const map=x=>object(x)&&Object.values(x).every(amount);
const fields=['currency','monthly_amount','category_budgets','personal_category_budgets'];
export function prepareNativeParentBudgetRebase({enabled=false,input,draft,expectedParentToken,expectedRevision,nextToken,operationId}={}){
 if(enabled!==true)return {status:'closed'};
 try{
  const b=input?.budget,s=input?.snapshot;
  const live=()=>s?.ready===true&&s.owner===input?.owner&&input?.configOwner===input?.owner&&s.isCurrent?.()===true;
  if(!live()||input.nativeEntries!==true||!b||!Object.hasOwn(b,'m004_child_budget')||!uuid(expectedParentToken)||!uuid(nextToken)||nextToken===expectedParentToken||!uuid(operationId)||!Number.isSafeInteger(expectedRevision)||expectedRevision<0||expectedRevision===Number.MAX_SAFE_INTEGER||b.budget_write_token!==expectedParentToken||b.budget_expected_token!==null||!exact(draft,fields)||!amount(draft.monthly_amount)||!map(draft.category_budgets)||!map(draft.personal_category_budgets))return {status:'unverified'};
  // Currency conversion requires explicit review of each child amount.
  // This candidate never silently changes or rounds child allocations.
  if(draft.currency!==b.currency)return {status:'currency-review-required'};
  const raw=b.m004_child_budget;
  if(raw===null)return {status:'legacy-only'};
  if(!exact(raw,['version','owner','month','currency','parentToken','categoryRevision','revision','allocations'])||raw.version!==1||!object(raw.allocations)||!Number.isSafeInteger(raw.revision)||raw.revision<1)return {status:'unverified'};
  const oldWire=createChildBudgetWire({input}),old=oldWire.context();
  if(raw.owner!==old.owner||raw.month!==old.month||raw.currency!==old.currency||raw.parentToken!==old.parentToken||raw.categoryRevision!==old.categoryRevision)return {status:'rebase-required'};
  if(raw.revision!==expectedRevision)return {status:'conflict'};
  const workspace=(c,revision,allocations)=>({user_id:c.owner,month:c.month+'-01',currency:c.currency,parent_token:c.parentToken,category_revision:c.categoryRevision,revision,allocations,bound_token:c.parentToken,bound_category_revision:c.categoryRevision,bound_currency:c.currency});
  const previous=oldWire.decode(workspace(old,raw.revision,raw.allocations));
  if(previous.status!=='ok')return {status:'unverified'};
  const proposed={...clone(b),...clone(draft),budget_write_token:nextToken,budget_expected_token:null};
  const nextWire=createChildBudgetWire({input:{...input,budget:proposed}}),next=nextWire.context();
  // Existing category identities cannot be silently remapped.
  if(next.categoryRevision!==old.categoryRevision||stable(next.catalog)!==stable(old.catalog))return {status:'category-review-required'};
  let candidate;
  try{candidate=nextWire.decode(workspace(next,raw.revision+1,raw.allocations))}catch{return {status:'allocation-review-required'}}
  if(candidate.status!=='ok')return {status:'allocation-review-required'};
  const allocations=nextWire.encode(candidate.plan);
  if(stable(allocations)!==stable(raw.allocations)||!live())return {status:'unverified'};
  const metadata={...clone(raw),parentToken:nextToken,revision:raw.revision+1,allocations:clone(allocations)};
  return {status:'prepared',kind:'parent-rebase',owner:old.owner,month:old.month,expectedParentToken,expectedRevision,operationId,patch:{...clone(draft),budget_write_token:nextToken,budget_expected_token:expectedParentToken,m004_child_budget:metadata},base:clone(draft),view:nextWire.view(candidate.plan)};
 }catch{return {status:'unverified'}}
}
export function verifyNativeParentBudgetRebase({prepared,row,current}={}){
 if(prepared?.kind!=='parent-rebase')return {status:'unconfirmed',retry:false};
 return verifyNativeChildBudgetSave({prepared,row,current});
}

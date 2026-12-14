/* R73 isolated currency save preparation. No RPC, no implicit writes. */
import {projectLeafBudgetB24} from './mmhvault-budget-b24-leaf-rollup-candidate.mjs';
import {previewBudgetCurrencyR60} from './mmhvault-budget-b28-r60-currency-preview.mjs?v=b28-r80';
export function prepareBudgetCurrencyR73({projection,budget,target,codes,sourceRate,targetRate,current,operationId,nextToken,confirmation,edits=[]}={}){
 const fail=(reason,status='unavailable')=>({status,reason,writeEnabled:false,retry:false});
 const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
 const stable=x=>JSON.stringify(x,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
 const clone=x=>JSON.parse(JSON.stringify(x));
 try{
  if(current?.()!==true||!uuid(projection?.owner)||budget?.user_id!==projection.owner||budget.budget_month!==projection.month+'-01'||budget.currency!==projection.currency||budget.budget_rollup_mode!=='leaf-rollup-v1'||budget.budget_expected_token!==null||!uuid(budget.budget_write_token)||!uuid(operationId)||!uuid(nextToken)||new Set([operationId,nextToken,budget.budget_write_token]).size!==3||!Array.isArray(edits)||edits.length)return fail('unverified context or unsaved changes');
  const raw=budget.m004_child_budget;
  if(!raw||!Number.isSafeInteger(raw.revision)||raw.revision<1||raw.revision>=Number.MAX_SAFE_INTEGER)return fail('unverified revision');
  const rollup=projectLeafBudgetB24({projection,budget});
  const converted=previewBudgetCurrencyR60({rollup,source:projection.currency,target,codes,sourceRate,targetRate});
  if(converted.status!=='preview-ready')return fail(converted.reason);
  const maps={Expense:[],Personal:[]},allocations=[];
  const walk=(old,n,depth)=>{
   if(old.id!==n.id||old.children.length!==n.children.length)throw Error('mapping mismatch');
   if(old.archived){if(n.afterMinor!==0)throw Error('archive amount');return}
   if(depth&&n.afterMinor>0)allocations.push([n.id,n.afterMinor]);
   old.children.forEach((c,i)=>walk(c,n.children[i],depth+1));
  };
  for(const group of rollup.groups){
   const g=converted.groups.find(x=>x.group===group.group);
   if(!g||g.rows.length!==group.rows.length)throw Error('group mismatch');
   group.rows.forEach((n,i)=>{walk(n,g.rows[i],0);if(!n.archived&&g.rows[i].afterMinor>0)maps[group.group].push([n.name,g.rows[i].afterMinor/100])});
  }
  const expected={owner:projection.owner,month:projection.month,currency:projection.currency,token:budget.budget_write_token,categoryRevision:projection.revision,revision:raw.revision};
  const patch={currency:target,budget_rollup_mode:'leaf-rollup-v1',monthly_amount:converted.groups.find(g=>g.group==='Expense').afterMinor/100,category_budgets:Object.fromEntries(maps.Expense),personal_category_budgets:Object.fromEntries(maps.Personal),budget_expected_token:budget.budget_write_token,budget_write_token:nextToken,m004_child_budget:{...raw,currency:target,parentToken:nextToken,revision:raw.revision+1,allocations:Object.fromEntries(allocations)}};
  if(JSON.stringify(patch.m004_child_budget).length*3>500000)return fail('allocation size');
  const binding={expected,operationId,nextToken,source:projection.currency,target,sourceRate,targetRate,beforeMinor:converted.beforeMinor,afterMinor:converted.afterMinor,sourceValues:{monthly_amount:budget.monthly_amount,category_budgets:budget.category_budgets,personal_category_budgets:budget.personal_category_budgets,m004_child_budget:raw},patch};
  if(current()!==true)return fail('scope changed','conflict');
  if(confirmation?.confirm!==true||stable(confirmation.binding)!==stable(binding))return {...fail('explicit conversion required','confirmation-required'),binding:clone(binding)};
  return {...fail('isolated candidate only','candidate-prepared'),binding:clone(binding),patch:clone(patch),requiresServerValidation:true};
 }catch(e){return fail(e.message||'conversion unavailable')}
}

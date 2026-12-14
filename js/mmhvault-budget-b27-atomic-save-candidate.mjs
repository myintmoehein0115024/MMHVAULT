/* B27 future atomic save contract; default closed, no database access. New storage mode is a proposal, not an installed column. monthly_amount remains Expense only for legacy readers; combined total is derived separately. */
import {projectLeafBudgetB24} from './mmhvault-budget-b24-leaf-rollup-candidate.mjs';
import {reviewLegacyBudgetB26} from './mmhvault-budget-b26-legacy-review.mjs?v=b28-r80';
function createB27Candidate({project,review}={}){
 const closed=(reason,status='unavailable')=>({status,reason,writeEnabled:false,retry:false});
 const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
 const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
 const count=x=>Number.isSafeInteger(x)&&x>=0;
 const stable=x=>JSON.stringify(x,(_k,v)=>object(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
 const clone=x=>JSON.parse(JSON.stringify(x));
 const sum=xs=>xs.reduce((a,b)=>{const n=a+b;if(!count(n))throw Error('amount overflow');return n},0);
 const mode='leaf-rollup-v1';
 function prepare({enabled=false,projection,budget,current,expected,operationId,nextToken,kind,edits=[],reviewConfirmation}={}){
  if(enabled!==true)return closed('candidate disabled','closed');
  try{
   const live=()=>current?.()===true;
   if(!live()||typeof project!=='function'||typeof review!=='function'||!projection||!budget||!uuid(projection.owner)||budget.user_id!==projection.owner||budget.budget_month!==projection.month+'-01'||budget.currency!==projection.currency||!uuid(budget.budget_write_token)||budget.budget_expected_token!==null||!Object.hasOwn(budget,'m004_child_budget')||!uuid(nextToken)||nextToken===budget.budget_write_token||!uuid(operationId)||!count(projection.revision)||projection.revision<1||!Array.isArray(edits)||!['convert','edit'].includes(kind))return closed('unverified context');
   const raw=budget.m004_child_budget, revision=raw?.revision??0;
   if(!count(revision)||revision>=Number.MAX_SAFE_INTEGER||!object(expected)||stable(expected)!==stable({owner:projection.owner,month:projection.month,currency:projection.currency,token:budget.budget_write_token,categoryRevision:projection.revision,revision}))return closed('version changed','conflict');
   const oldMode=budget.budget_rollup_mode??'legacy';
   if(!['legacy',mode].includes(oldMode))return closed('unknown storage mode');
   if((kind==='convert'&&(oldMode!=='legacy'||edits.length!==0))||(kind==='edit'&&(oldMode!==mode||edits.length===0||reviewConfirmation!==undefined)))return closed('operation not allowed');
   const original=project({projection,budget,edits:[]});
   if(!original||!['preview-ready','review-required'].includes(original.status))return closed('unverified rollup');
   let next=original;
   if(kind==='convert'){
    // Acknowledgements are bound to the exact saved row and review list.
    const check=review({projection,budget,rollup:original});
    if(!check||!['preview-ready','confirmation-required','mapping-review-required'].includes(check.status))return closed('review unavailable');
    if(check.status==='mapping-review-required')return closed('archived or unmapped value requires resolution','mapping-review-required');
    const binding={...expected,issues:check.issues,before:check.before,after:check.after};
    if(!reviewConfirmation||stable(reviewConfirmation.binding)!==stable(binding)||reviewConfirmation.confirm!==true||!Array.isArray(reviewConfirmation.decisions))return {status:'confirmation-required',binding:clone(binding),writeEnabled:false,retry:false};
    const confirmed=review({projection,budget,rollup:original,decisions:reviewConfirmation.decisions});
    if(confirmed.status!=='preview-ready')return closed('review incomplete','confirmation-required');
   }else{
    if(original.status!=='preview-ready')return closed('stored rollup inconsistent','review-required');
    next=project({projection,budget,edits});
    if(next?.status!=='preview-ready')return closed('invalid leaf edits');
   }
   const maps={Expense:[],Personal:[]}, allocations=[],seen=new Set(),rootNames={Expense:new Set(),Personal:new Set()};
   const walk=(n,root,depth)=>{
    if(!n||depth>64||seen.size>=2200||typeof n.id!=='string'||seen.has(n.id)||!count(n.amountMinor)||typeof n.archived!=='boolean'||!Array.isArray(n.children))throw Error('invalid node');
    const ids=JSON.parse(n.id);if(!Array.isArray(ids)||ids.length!==(depth===0?3:4)||ids.some(x=>typeof x!=='string'||!x||x.length>180)||JSON.stringify(ids)!==n.id||depth>0&&JSON.stringify(ids.slice(0,3))!==root)throw Error('invalid identity');
    seen.add(n.id);
    if(n.archived){if(n.amountMinor!==0||n.savedMinor!==0&&kind!=='convert')throw Error('archive value unresolved');return 0}
    const value=n.children.length?sum(n.children.map(c=>walk(c,root,depth+1))):n.amountMinor;
    if(value!==n.amountMinor)throw Error('rollup mismatch');
    if(depth>0&&value>0)allocations.push([n.id,value]);
    return value;
   };
   if(next.groups.length!==2||!['Expense','Personal'].every(g=>next.groups.filter(x=>x.group===g).length===1))return closed('invalid group');
   for(const g of next.groups){
    for(const n of g.rows){
     if(typeof n.name!=='string'||!n.name||n.name.length>100||rootNames[g.group].has(n.name))return closed('ambiguous category');
     rootNames[g.group].add(n.name);
     const amount=walk(n,n.id,0);
     if(!n.archived&&amount>0)maps[g.group].push([n.name,amount/100]);
    }
    if(sum(g.rows.map(n=>n.amountMinor))!==g.amountMinor)return closed('group mismatch');
   }
   const expense=next.groups.find(g=>g.group==='Expense').amountMinor,personal=next.groups.find(g=>g.group==='Personal').amountMinor;
   if(sum([expense,personal])!==next.monthlyMinor||!live())return closed('total or context changed');
   const metadata={version:1,owner:projection.owner,month:projection.month,currency:projection.currency,parentToken:nextToken,categoryRevision:projection.revision,revision:revision+1,allocations:Object.fromEntries(allocations)};
   if(JSON.stringify(metadata).length*3>500000)return closed('allocation size');
   // Future server contract only. Do not dispatch through existing B23 transport.
   const patch={budget_rollup_mode:mode,monthly_amount:expense/100,category_budgets:Object.fromEntries(maps.Expense),personal_category_budgets:Object.fromEntries(maps.Personal),budget_expected_token:budget.budget_write_token,budget_write_token:nextToken,m004_child_budget:metadata};
   return {status:'candidate-prepared',writeEnabled:false,retry:false,requiresServerValidation:true,owner:projection.owner,month:projection.month,currency:projection.currency,operationId,expected:clone(expected),patch,combinedMonthlyMinor:next.monthlyMinor,legacySnapshot:kind==='convert'?clone({monthly_amount:budget.monthly_amount,category_budgets:budget.category_budgets,personal_category_budgets:budget.personal_category_budgets,m004_child_budget:raw}):null};
  }catch(e){return closed(e.message||'unverified')}
 }
 function verify({prepared,row,current}={}){
  try{
   if(current?.()!==true||prepared?.status!=='candidate-prepared'||prepared.writeEnabled!==false||!object(row)||row.user_id!==prepared.owner||row.budget_month!==prepared.month+'-01'||row.currency!==prepared.currency||row.budget_expected_token!==null)return closed('unconfirmed','unconfirmed');
   for(const [k,v] of Object.entries(prepared.patch)){if(k==='budget_expected_token')continue;if(stable(row[k])!==stable(v))return closed('unconfirmed','unconfirmed')}
   return current()===true?{status:'candidate-match',writeEnabled:false,retry:false}:closed('context changed','unconfirmed');
  }catch{return closed('unconfirmed','unconfirmed')}
 }
 return Object.freeze({prepare,verify});
}
export const budgetB27Candidate=createB27Candidate({project:projectLeafBudgetB24,review:reviewLegacyBudgetB26});

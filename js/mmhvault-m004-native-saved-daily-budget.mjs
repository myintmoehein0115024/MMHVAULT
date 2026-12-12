/* Native saved-plan daily budget projection. Default closed. Never uses an
 * editor draft or synthetic fallback, never changes canonical ledger totals. */
import {createChildBudgetWire} from './mmhvault-nested-child-budget-wire-m004.mjs';
import {nestedDailyBudget} from './mmhvault-nested-budget-compat-m004.mjs';
import {projectNestedDailySource} from './mmhvault-nested-daily-source-m004.mjs';
const object=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const fields=['version','owner','month','currency','parentToken','categoryRevision','revision','allocations'];
const valid=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
const key=(ids,nodeId)=>JSON.stringify([ids.type,ids.transaction,ids.category,nodeId]);
export function nativeSavedDailyBudget({enabled=false,input,today,current}={}){
 if(enabled!==true)return {status:'closed'};
 try{
  const b=input?.budget,s=input?.snapshot;
  const live=()=>current?.()===true&&input?.nativeEntries===true&&s?.ready===true&&s.owner===input.owner&&input.configOwner===input.owner&&s.isCurrent?.()===true;
  if(!live()||!b||!Object.hasOwn(b,'m004_child_budget')||!Array.isArray(s.rows)||!s.rows.every(r=>r?.user_id===input.owner&&Object.hasOwn(r,'m004_entry'))||input.nested?.links?.length!==0||typeof today!=='string'||input.month!==today.slice(0,7))return {status:'unavailable'};
  const wire=createChildBudgetWire({input}),c=wire.context(),raw=b.m004_child_budget;
  if(raw===null)return {status:'not-configured'};
  if(!object(raw)||Object.keys(raw).length!==fields.length||!fields.every(k=>Object.hasOwn(raw,k))||raw.version!==1||raw.owner!==c.owner||raw.month!==c.month||raw.currency!==c.currency||!Number.isSafeInteger(raw.revision)||raw.revision<1||!object(raw.allocations))return {status:'unavailable'};
  if(raw.parentToken!==c.parentToken||raw.categoryRevision!==c.categoryRevision)return {status:'rebase-required'};
  const d=wire.decode({user_id:c.owner,month:c.month+'-01',currency:c.currency,parent_token:c.parentToken,category_revision:c.categoryRevision,revision:raw.revision,allocations:raw.allocations,bound_token:c.parentToken,bound_category_revision:c.categoryRevision,bound_currency:c.currency});
  if(d.status!=='ok')return {status:'rebase-required'};
  const v=wire.view(d.plan),day=projectNestedDailySource({input,today}),daily=nestedDailyBudget({view:v,today,todayProjection:day});
  if(!live()||!daily||daily.nonAdditive!==true||daily.owner!==c.owner||daily.date!==today||daily.currency!==input.currency)return {status:'unavailable'};
  const monthly=new Map();
  for(const g of v.groups)for(const r of g.rows)for(const root of r.roots){
   function walk(n){
    const k=key(root.ids,n.id);
    if(monthly.has(k))throw Error('Duplicate monthly identity');
    monthly.set(k,{group:g.group,planned:n.planned,spent:n.spent});
    for(const ch of n.children)walk(ch);
   }
   for(const n of root.children)walk(n);
  }
  const rows=daily.rows.map(r=>{
   const m=monthly.get(key(r.ids,r.nodeId));
   if(!m||m.group!==r.group||m.planned!==r.monthly||!valid(m.spent)||!valid(r.spent)||!valid(r.limit)||!Number.isFinite(r.remaining)||r.spent>m.spent+Math.max(1e-8,m.spent*1e-12))throw Error('Inconsistent daily row');
   // Fixed daily guide: monthly cap/calendar days, not a rollover allowance.
   return {...r,monthlySpent:m.spent,monthlyRemaining:m.planned-m.spent};
  });
  if(!live())return {status:'unavailable'};
  return rows.length?{status:'ready',owner:c.owner,date:today,currency:daily.currency,days:daily.days,revision:raw.revision,categoryRevision:c.categoryRevision,nonAdditive:true,rows}:{status:'not-configured'};
 }catch{return {status:'unavailable'}}
}

/* Candidate source adapter; same owner-scoped accounting projection for month and day. No network or writes. */
import {nestedBudgetProjection} from './mmhvault-nested-budget-projection-m004.mjs';
export function projectNestedDailySource({input,today}={}){
 const validDate=d=>typeof d==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+"T00:00:00Z"))&&new Date(d+"T00:00:00Z").toISOString().slice(0,10)===d;
 try{
  const s=input?.snapshot;
  const live=()=>s?.ready===true&&s.owner===input.owner&&s.isCurrent?.()===true;
  if(!validDate(today)||input?.month!==today.slice(0,7)||!live()||!Array.isArray(s.rows)||!s.rows.every(r=>r?.user_id===input.owner))return null;
  // Validate complete month before filtering, retaining the existing Cashflow
  // rules for investment exclusions, grouping, date validity and FX.
  const month=nestedBudgetProjection(input);
  if(!month||!["set","not-set"].includes(month.status)||!live())return null;
  const todayRows=s.rows.filter(r=>String(r.tx_date??"").slice(0,10)===today);
  const p=nestedBudgetProjection({...input,forecast:null,snapshot:{...s,rows:todayRows,isCurrent:live}});
  if(!p||p.revision!==month.revision||!["set","not-set"].includes(p.status)||!live())return null;
  // Both projections must have the same stable roots even if a category has
  // no transactions today. Archived roots omitted from the day view may be
  // restored as zero-spend copies only if absent, never by label matching.
  const key=r=>JSON.stringify([r.ids.type,r.ids.transaction,r.ids.category]);
  const found=new Map();
  for(const g of p.groups)for(const row of g.rows)for(const r of row.roots){const k=key(r);if(found.has(k))return null;found.set(k,{root:r,group:g.group})}
  const zero=n=>({...n,spent:0,direct:0,children:n.children.map(zero)});
  const groups=month.groups.map(g=>({...g,rows:g.rows.map(row=>({...row,roots:row.roots.map(r=>{const x=found.get(key(r));if(x&&x.group!==g.group)throw Error("group changed");return x?x.root:zero(r)})}))}));
  return live()?{owner:month.owner,month:month.month,currency:month.currency,revision:month.revision,day:today,complete:true,groups}:null;
 }catch{return null}
}

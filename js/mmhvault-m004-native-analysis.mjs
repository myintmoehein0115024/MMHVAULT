/* Shared read-only M004 financial parity adapter; no network, storage or mutation.
 * Preserve the existing Analyze checks before any other screen consumes a rollup.
 * The native host remains default-closed. */
import {nestedFinancialRollup} from './mmhvault-nested-reporting-m004.mjs';
import {exactTransactionId} from './mmhvault-nested-atomic-save-m004.mjs';
const id=v=>exactTransactionId(typeof v==='number'&&Number.isSafeInteger(v)&&v>0?String(v):v);
const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=Number.EPSILON*16*Math.max(1,Math.abs(a),Math.abs(b));
export function verifiedNativeFinancialRollup({snapshot,bounds,canonical,configuration:c,current}={}){
 try{
  const live=()=>current?.()===true&&snapshot?.owner===c?.owner&&snapshot.ready===true&&snapshot.isCurrent?.()===true;
  if(!live()||canonical?.complete!==true||canonical.currency!==bounds?.currency||!Array.isArray(canonical.included)||!Array.isArray(snapshot.rows)||!snapshot.rows.every(r=>r?.user_id===c.owner&&Object.hasOwn(r,'m004_entry'))||c.nested?.links?.length!==0)return null;
  const roll=nestedFinancialRollup({owner:c.owner,snapshot,graph:c.graph,nested:c.nested,scope:bounds,nativeEntries:true});
  if(!live()||roll?.status!=='complete'||roll.rows.length!==canonical.included.length||!['income','expense','individual','personal','net'].every(k=>near(roll.totals[k],canonical.totals[k])))return null;
  const index=new Map();for(const r of canonical.included){const k=id(r.id);if(index.has(k))return null;index.set(k,r)}
  for(const r of roll.rows){const k=id(r.id),x=index.get(k);if(!x||!['date','kind','group','category','account','currency'].every(f=>x[f]===r[f])||!near(x.amount,r.amount)||!near(x.nativeAmount,r.nativeAmount))return null;index.delete(k)}
  if(index.size)return null;
  return live()?roll:null;
 }catch{return null}
}
function spendingShare(amount,total){return Number.isFinite(amount)&&amount>=0&&Number.isFinite(total)&&total>0&&Number.isFinite(amount/total)?amount/total:null}
export function nativeAnalysisRows({snapshot,bounds,canonical,configuration:c,current}={}){
 try{
  const live=()=>current?.()===true&&snapshot?.owner===c?.owner&&snapshot.ready===true&&snapshot.isCurrent?.()===true;
  const roll=verifiedNativeFinancialRollup({snapshot,bounds,canonical,configuration:c,current});
  if(!roll||!live())return null;
  const nodes=new Map(roll.nodes.map(n=>[n.key,n])),rows=[];
  for(const n of roll.nodes){
   if(!['Expense','Personal'].includes(n.group)||n.count===0)continue;
   if(!Number.isFinite(n.total)||n.total<0||typeof n.name!=='string')return null;
   const path=[n.name];let p=n.parent;
   while(p!==null){const parent=nodes.get(p);if(!parent||path.length>=64)return null;path.unshift(parent.name);p=parent.parent}
   rows.push({group:n.group,category:n.category,path,total:n.total,share:spendingShare(n.total,roll.totals.expense),incomeShare:spendingShare(n.total,roll.totals.income),archived:n.archived===true});
  }
  return live()?rows:null;
 }catch{return null}
}

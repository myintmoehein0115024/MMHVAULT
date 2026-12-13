/* Native read-only Budget/Future reference. No child-limit storage is implied. */
import {nestedBudgetProjection} from './mmhvault-nested-budget-projection-m004.mjs';
import {normalizePersistedHierarchy,ledgerKind} from './mmhvault-v11-manage-hierarchy-model.mjs?v=0.16.2';
import {readNestedConfig} from './mmhvault-nested-persistence-m004.mjs';
import {convertBudgetDisplay} from './mmhvault-budget-link-m002.mjs';
const valid=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
const monthOk=m=>typeof m==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(m);
const cap=n=>n===null||valid(n);
export function nativeBudgetRows({snapshot,configuration,c,month,currency,budget,current,projectionOnly=false}={}){
 try{
  const live=()=>current?.()===true&&snapshot?.owner===c?.owner&&snapshot.ready===true&&snapshot.isCurrent?.()===true;
  if(!live()||!monthOk(month)||!Array.isArray(snapshot.rows)||!snapshot.rows.every(r=>r?.user_id===c.owner&&Object.hasOwn(r,'m004_entry'))||c.nested?.links?.length!==0)return null;
  const p=nestedBudgetProjection({snapshot,owner:c.owner,configOwner:c.owner,configuration,nested:c.nested,graph:c.graph,month,currency,budgetLoaded:true,budget,nativeEntries:true});
  if(!live()||!p||!['set','not-set'].includes(p.status)||!Array.isArray(p.groups))return null;
  // B28: reuse the owner/session-verified, source-currency projection; do not use editor drafts.
  if(projectionOnly===true){
   if(p.owner!==c.owner||p.month!==month||p.currency!==currency||!Number.isSafeInteger(p.revision)||p.revision<1||p.revision!==c.nested?.revision||budget?.currency!==currency||budget?.user_id!==c.owner||budget?.budget_month!==month+'-01'||budget.budget_expected_token!==null)return null;
   return live()?p:null;
  }
  const rows=[];let count=0;
  for(const g of p.groups)for(const r of g.rows){
   if(!['Expense','Personal'].includes(g.group)||!cap(r.planned)||!valid(r.spent)||!valid(r.unassigned))return null;
   const children=[];
   function walk(n,path){
    if(++count>2000||path.length>=64||!valid(n.spent)||typeof n.name!=='string')throw Error('Invalid nested budget row');
    const names=[...path,n.name];children.push({path:names,spent:n.spent,archived:n.archived===true});for(const child of n.children)walk(child,names);
   }
   for(const root of r.roots)for(const n of root.children)walk(n,[]);
   if(children.length)rows.push({group:g.group,category:r.name,planned:r.planned,spent:r.spent,unassigned:r.unassigned,children});
  }
  return live()?{owner:c.owner,month,currency,rows}:null;
 }catch{return null}
}
export function nativeFutureRows({c,budget,month,currency,rate,income,current}={}){
 try{
  if(current?.()!==true||!monthOk(month)||budget?.user_id!==c?.owner||budget.budget_month!==month+'-01'||!valid(income)||typeof rate!=='function'||!['category_budgets','personal_category_budgets'].every(k=>budget[k]&&typeof budget[k]==='object'&&!Array.isArray(budget[k]))||c.nested?.links?.length!==0)return null;
  const graph=normalizePersistedHierarchy(c.graph,c.owner),nested=readNestedConfig(c.nested,c.owner);if(!graph)return null;
  const rows=[],keys=new Set();let count=0;
  for(const part of nested.roots){
   const t=graph.types.find(x=>x.id===part.ids.type),q=graph.transactions.find(x=>x.id===part.ids.transaction),cat=graph.categories.find(x=>x.id===part.ids.category),kind=ledgerKind(q?.kindId);
   if(!t||!q||!cat||q.parentId!==t.id||cat.parentId!==q.id||kind?.type!==t.ledgerType||kind?.categoryGroup!==cat.ledgerGroup)return null;
   if(t.archived||q.archived||cat.archived||!['Expense','Personal'].includes(kind.group))continue;
   const k=JSON.stringify([kind.group,cat.label]);if(keys.has(k))return null;keys.add(k);
   const limits=budget[kind.group==='Expense'?'category_budgets':'personal_category_budgets'];
   const raw=Object.hasOwn(limits,cat.label)?limits[cat.label]:0;
   if(!(typeof raw==='number'||typeof raw==='string'&&raw.trim()!=='')||!valid(Number(raw)))return null;
   const planned=Number(raw)>0?convertBudgetDisplay(Number(raw),budget.currency,currency,rate):null;
   if(Number(raw)>0&&!valid(planned))return null;
   const paths=[],nodes=part.tree.nodes;
   function walk(parent,path){for(const n of nodes.filter(x=>x.parent===parent&&!x.archived).sort((a,b)=>a.order-b.order||a.id.localeCompare(b.id))){if(++count>2000||path.length>=64)throw Error('Invalid hierarchy');const names=[...path,n.name];paths.push(names);walk(n.id,names)}}
   walk(null,[]);if(paths.length)rows.push({group:kind.group,category:cat.label,planned,incomeShare:planned!==null&&income>0&&Number.isFinite(planned/income)?planned/income:null,paths});
  }
  return current()===true?{owner:c.owner,month,currency,rows}:null;
 }catch{return null}
}

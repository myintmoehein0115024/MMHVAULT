/* Default-closed saved Future allocation reference. No ledger read or write.
 * Uses saved parent/child budget and scenario FX; no forecast adjustment. */
import {normalizePersistedHierarchy,ledgerKind} from './mmhvault-v11-manage-hierarchy-model.mjs?v=0.16.2';
import {readNestedConfig} from './mmhvault-nested-persistence-m004.mjs';
import {createChildBudgetModel} from './mmhvault-nested-child-budget-m004.mjs';
import {convertBudgetDisplay} from './mmhvault-budget-link-m002.mjs';
import {savedForecastBudgetM003} from './mmhvault-budget-details-m003.mjs';
const object=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,keys)=>object(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const valid=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
const numeric=x=>typeof x==='number'||typeof x==='string'&&x.trim()!==''?Number(x):NaN;
const minor=x=>{const n=numeric(x),m=Math.round(n*100);if(!valid(n)||!Number.isSafeInteger(m)||Math.abs(m/100-n)>=1e-8)throw Error('Invalid cap');return m};
const rk=ids=>JSON.stringify([ids.type,ids.transaction,ids.category]);
const nk=(ids,node)=>JSON.stringify([ids.type,ids.transaction,ids.category,node]);
function allocationBreakdown(own,children){
 if(!Number.isSafeInteger(own)||own<0||!Number.isSafeInteger(children)||children<0||children>own)throw Error('Invalid allocation breakdown');
 return {allocatedMinor:children,unallocatedMinor:own-children};
}
export function nativeSavedFutureBudget({enabled=false,configuration:c,budget:b,month,currency,codes,rate,forecast,current}={}){
 if(enabled!==true)return {status:'closed'};
 try{
  const live=()=>current?.()===true;
  if(!live()||!uuid(c?.owner)||!Array.isArray(codes)||!codes.includes(currency)||!codes.includes(b?.currency)||!/^\d{4}-(0[1-9]|1[0-2])$/.test(month||'')||b.user_id!==c.owner||b.budget_month!==month+'-01'||b.budget_expected_token!==null||!uuid(b.budget_write_token)||!Object.hasOwn(b,'m004_child_budget')||!object(b.category_budgets)||!object(b.personal_category_budgets)||!valid(forecast?.incomeUsd)||!valid(forecast?.expenseUsd)||forecast.owner!==c.owner||forecast.month!==month||typeof rate!=='function')return {status:'unavailable'};
  const graph=normalizePersistedHierarchy(c.graph,c.owner),nested=readNestedConfig(c.nested,c.owner);
  if(!graph||nested.links.length!==0)return {status:'unavailable'};
  const raw=b.m004_child_budget;
  if(raw===null)return {status:'not-configured'};
  if(!exact(raw,['version','owner','month','currency','parentToken','categoryRevision','revision','allocations'])||raw.version!==1||raw.owner!==c.owner||raw.month!==month||raw.currency!==b.currency||!Number.isSafeInteger(raw.revision)||raw.revision<1||!object(raw.allocations)||Object.keys(raw.allocations).length>2000)return {status:'unavailable'};
  if(raw.parentToken!==b.budget_write_token||raw.categoryRevision!==nested.revision)return {status:'rebase-required'};
  const rates=new Map(),fx=code=>{if(!live())return null;if(!rates.has(code))rates.set(code,code==='USD'?1:rate(code));return rates.get(code)};
  const baseline=savedForecastBudgetM003({snapshot:{owner:c.owner,ready:true,currencies:codes,displayRate:fx,isCurrent:live},owner:c.owner,month,currency,budgetLoaded:true,budget:b,forecast});
  if(!baseline||baseline.status!=='set')return {status:'unavailable'};
  const partition=new Map(nested.roots.map(r=>[rk(r.ids),r])),catalog=new Map(),roots=new Map(),groups=['Expense','Personal'].map(group=>({group,rows:[]}));
  let count=0;
  for(const cat of graph.categories){
   const tx=graph.transactions.find(x=>x.id===cat.parentId),type=graph.types.find(x=>x.id===tx?.parentId),kind=ledgerKind(tx?.kindId);
   if(!type||!kind||kind.type!=='Expense'||!['Expense','Personal'].includes(kind.group))continue;
   const ids={type:type.id,transaction:tx.id,category:cat.id},key=rk(ids),part=partition.get(key);
   const group=groups.find(g=>g.group===kind.group),limits=b[kind.group==='Expense'?'category_budgets':'personal_category_budgets'];
   let row=group.rows.find(r=>r.name===cat.label);
   if(!row){const cap=minor(Object.hasOwn(limits,cat.label)?limits[cat.label]:0);row={name:cat.label,sourceLimit:cap/100,roots:[]};group.rows.push(row)}
   const root={ids,archived:!!(type.archived||tx.archived||cat.archived),children:[]};
   if(roots.has(key))throw Error('Duplicate root');roots.set(key,root);row.roots.push(root);
   const nodes=part?.tree.nodes||[];
   function walk(parent,path,inactive){
    if(path.length>=64&&nodes.some(n=>n.parent===parent))throw Error('Depth limit');
    return nodes.filter(n=>n.parent===parent).sort((a,b)=>a.order-b.order||a.id.localeCompare(b.id)).map(n=>{
     if(++count>2000)throw Error('Capacity');const names=[...path,n.name],archived=inactive||n.archived,k=nk(ids,n.id);
     if(catalog.has(k))throw Error('Duplicate node');
     catalog.set(k,{ids,nodeId:n.id});return {id:n.id,name:n.name,archived,children:walk(n.id,names,archived)};
    });
   }
   root.children=walk(null,[],root.archived);
  }
  // Every configured partition must resolve to its original stable root,
  // including archived roots; never match a saved allocation by label alone.
  for(const [key,part] of partition){
   const type=graph.types.find(x=>x.id===part.ids.type),tx=graph.transactions.find(x=>x.id===part.ids.transaction),cat=graph.categories.find(x=>x.id===part.ids.category),kind=ledgerKind(tx?.kindId);
   if(!type||!tx||!cat||tx.parentId!==type.id||cat.parentId!==tx.id||kind?.type!==type.ledgerType||kind?.categoryGroup!==cat.ledgerGroup)throw Error('Invalid partition');
   if(['Expense','Personal'].includes(kind.group)&&!roots.has(key))throw Error('Missing root');
  }
  const model=createChildBudgetModel({projection:{owner:c.owner,month,currency,revision:nested.revision,status:'set',groups},owner:c.owner,month,sourceCurrency:b.currency,codes,rate:fx,parentToken:b.budget_write_token});
  const entries=Object.entries(raw.allocations).map(([k,amountMinor])=>{const n=catalog.get(k);if(!n)throw Error('Unknown allocation');return {...n,amountMinor}});
  const plan=model.read({...model.empty(),revision:raw.revision,entries});
  const allocations=new Map(plan.entries.map(e=>[nk(e.ids,e.nodeId),e.amountMinor]));
  const convert=m=>{const v=convertBudgetDisplay(m/100,b.currency,currency,fx);if(!valid(v))throw Error('Missing FX');return v};
  const share=n=>baseline.income>0&&Number.isFinite(n/baseline.income)?n/baseline.income:null;
  const rows=[];
  for(const group of groups)for(const row of group.rows){
   const paths=[];
   function walk(root,n,path){
    const names=[...path,n.name],child=n.children.reduce((sum,x)=>sum+walk(root,x,names),0),own=allocations.get(nk(root.ids,n.id));
    if(own!==undefined){const planned=convert(own),split=allocationBreakdown(own,child),allocated=convert(split.allocatedMinor),unallocated=convert(split.unallocatedMinor);paths.push({path:names,planned,allocated,unallocated,incomeShare:share(planned),archived:n.archived});}
    return own??child;
   }
   const allocated=row.roots.reduce((sum,root)=>sum+root.children.reduce((a,n)=>a+walk(root,n,[]),0),0);
   if(!allocated)continue;
   const cap=minor(row.sourceLimit),planned=convert(cap),used=convert(allocated);
   rows.push({group:group.group,category:row.name,planned,allocated:used,unallocated:convert(cap-allocated),incomeShare:share(used),paths:paths.sort((a,b)=>a.path.join('\u0001').localeCompare(b.path.join('\u0001')))});
  }
  if(!live())return {status:'unavailable'};
  return rows.length?{status:'ready',owner:c.owner,month,currency,revision:raw.revision,categoryRevision:nested.revision,nonAdditive:true,forecast:{...baseline},rows}:{status:'not-configured'};
 }catch{return {status:'unavailable'}}
}

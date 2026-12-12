/* M004 read-only hierarchical reporting candidate. Reuses existing Cashflow
 * conversion and exclusions; never changes ledger, M003 limits or forecast. */
import {summarize} from './mmhvault-cashflow-v2-core.mjs';
import {convertBudgetDisplay} from './mmhvault-budget-link-m002.mjs';
import {budgetDetailsM003} from './mmhvault-budget-details-m003.mjs';
import {normalizePersistedHierarchy,storedLinkMatches,ledgerKind} from './mmhvault-v11-manage-hierarchy-model.mjs?v=0.16.2';
import {readNestedConfig} from './mmhvault-nested-persistence-m004.mjs';
import {exactTransactionId} from './mmhvault-nested-atomic-save-m004.mjs';
import {resolveM004FinancialLink} from './mmhvault-m004-native-financial-link.mjs';
const fail=m=>{throw Error(m)};
const valid=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0;
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const key=(group,category)=>JSON.stringify([group,category]);
const rootKey=x=>JSON.stringify([x.type,x.transaction,x.category]);
const pathKey=(root,ids)=>JSON.stringify([rootKey(root),...ids]);
const share=(a,b)=>finite(a)&&finite(b)&&b>0&&finite(a/b)?a/b:null;
const idOf=v=>{try{return exactTransactionId(typeof v==='number'&&Number.isSafeInteger(v)&&v>0?String(v):v)}catch{return null}};
const close=(a,b)=>finite(a)&&finite(b)&&Math.abs(a-b)<=Number.EPSILON*16*Math.max(1,Math.abs(a),Math.abs(b));
const greater=(a,b)=>a>b&&!close(a,b);
const monthScope=m=>typeof m==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(m)&&Number(m.slice(0,4))>=1000?{start:m+'-01',end:m+'-'+new Date(Date.UTC(Number(m.slice(0,4)),Number(m.slice(5)),0)).getUTCDate()}:null;
const sum=xs=>{const n=xs.reduce((a,b)=>a+b,0);if(!finite(n))fail('Rollup overflow');return n};
function context(owner,graph,nested){
 const g=normalizePersistedHierarchy(graph,owner),c=readNestedConfig(nested,owner);
 if(!g)fail('Missing verified Manage graph');
 const roots=new Map(),nodes=new Map(),links=new Map(c.links.map(x=>[x.recordId,x]));
 for(const part of c.roots){
  const ids=part.ids,t=g.types.find(x=>x.id===ids.type),x=g.transactions.find(x=>x.id===ids.transaction),n=g.categories.find(x=>x.id===ids.category),kind=ledgerKind(x?.kindId);
  if(!t||!x||!n||!kind||x.parentId!==t.id||n.parentId!==x.id||kind.type!==t.ledgerType||kind.categoryGroup!==n.ledgerGroup)fail('Unresolved stable root');
  const group=kind.categoryGroup,category=n.label,rk=rootKey(ids);
  roots.set(rk,{ids,group,category,archived:!!(t.archived||x.archived||n.archived)});
  const map=new Map(part.tree.nodes.map(n=>[n.id,n]));
  for(const node of map.values()){
   let cursor=node,chain=[],archived=!!(t.archived||x.archived||n.archived);
   while(cursor){chain.unshift(cursor.id);archived=archived||cursor.archived;cursor=cursor.parent===null?null:map.get(cursor.parent)}
   const pk=pathKey(ids,chain);nodes.set(pk,{key:pk,root:ids,group,category,name:node.name,ids:chain,parent:chain.length>1?pathKey(ids,chain.slice(0,-1)):null,archived});
  }
 }
 return {g,c,roots,nodes,links};
}
export function nestedFinancialRollup({owner,snapshot,graph,nested,scope,nativeEntries=false}){
 const current=()=>!!owner&&snapshot?.owner===owner&&snapshot.ready===true&&snapshot.isCurrent?.()===true;
 if(!current()||!Array.isArray(snapshot.rows)||!snapshot.rows.every(r=>r?.user_id===owner)||!snapshot.currencies?.includes(scope?.currency))return null;
 // Native Budget and Analyze must reject the same malformed or duplicated
 // ledger identities, including duplicates expressed as number and text.
 const rowIndex=new Map();for(const row of snapshot.rows){const id=idOf(row.id);if(!id){if(nativeEntries===true)return null;continue}if(rowIndex.has(id)){if(nativeEntries===true)return null;fail('Duplicate ledger identity')}rowIndex.set(id,row)}
 const ctx=context(owner,graph,nested);
 const actual=summarize({rows:snapshot.rows,scope,accountRate:snapshot.accountRate,displayRate:snapshot.displayRate,groupOf:snapshot.groupOf,isLinkedInvestment:snapshot.isLinkedInvestment});
 if(!current())return null;
 if(!actual.complete)return {status:'incomplete',owner,currency:scope.currency,totals:actual.totals,issues:actual.issues,rows:[],categories:[],nodes:[]};
 const cats=new Map(),nodes=new Map(),rows=[];
 for(const [pk,n] of ctx.nodes)nodes.set(pk,{...n,total:0,direct:0,count:0});
 function category(group,category){const k=key(group,category);if(!cats.has(k))cats.set(k,{key:k,group,category,total:0,direct:0,count:0,unverified:0});return cats.get(k)}
 for(const r of ctx.roots.values())category(r.group,r.category);
 const seen=new Set();
 for(const entry of actual.included){
  const id=idOf(entry.id);if(id&&seen.has(id))fail('Duplicate included record');if(id)seen.add(id);
  if(!valid(entry.amount))fail('Invalid canonical amount');
  const cat=category(entry.group,entry.category);cat.total+=entry.amount;cat.count++;
  const row=id?rowIndex.get(id):null;
  const resolved=resolveM004FinancialLink({enabled:nativeEntries,owner,row,included:entry,legacyLink:id?ctx.links.get(id):null}),link=resolved.link;
  let status='legacy',path=[],root=null;
  if(!id||!row||resolved.unverified)status='unverified';
  else if(link){
   const rootMeta=ctx.roots.get(rootKey(link.ids));
   if(rootMeta&&rootMeta.group===entry.group&&rootMeta.category===entry.category&&row.type===link.canonical.type&&entry.category===link.canonical.category&&entry.group===link.canonical.group&&(resolved.source==='native'||storedLinkMatches(ctx.g,owner,id,link.ids,link.canonical))&&link.path.every((x,i)=>nodes.has(pathKey(link.ids,link.path.slice(0,i+1).map(y=>y.id))))){
    status='verified';root=link.ids;path=link.path.map(x=>({...x}));
   }else status='unverified';
  }
  if(status==='verified'){
   path.forEach((x,i)=>{const n=nodes.get(pathKey(root,path.slice(0,i+1).map(y=>y.id)));n.total+=entry.amount;n.count++;if(i===path.length-1)n.direct+=entry.amount});
  }else{cat.direct+=entry.amount;if(status==='unverified')cat.unverified+=entry.amount}
  rows.push({...entry,id,root,path,status,label:[entry.category,...path.map(x=>x.name)].join(' → ')});
 }
 const categories=[...cats.values()],outNodes=[...nodes.values()];
 const close=(a,b)=>finite(a)&&finite(b)&&Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(a),Math.abs(b));
 for(const n of outNodes)if(!close(n.total,n.direct+sum(outNodes.filter(x=>x.parent===n.key).map(x=>x.total))))fail('Nested rollup mismatch');
 for(const c of categories)if(!close(c.total,c.direct+sum(outNodes.filter(x=>x.parent===null&&x.group===c.group&&x.category===c.category).map(x=>x.total))))fail('Root rollup mismatch');
 for(const [g,total] of [['Income',actual.totals.income],['Expense',actual.totals.individual],['Personal',actual.totals.personal]])if(!close(total,sum(categories.filter(c=>c.group===g).map(c=>c.total))))fail('Canonical total mismatch');
 return current()?{status:'complete',owner,currency:scope.currency,scope:{...scope},totals:actual.totals,categories,nodes:outNodes,rows}:null;
}
export function filterNestedReport(rollup,{group,category,root,ids}={}){
 if(rollup?.status!=='complete')return null;
 if(ids!==undefined&&(!root||!Array.isArray(ids)))fail('Path filter needs stable root');
 const rows=rollup.rows.filter(r=>(!group||r.group===group)&&(!category||r.category===category)&&(!root||r.root&&rootKey(r.root)===rootKey(root))&&(!ids||ids.every((id,i)=>r.path[i]?.id===id)));
 return {rows,total:sum(rows.map(r=>r.amount)),income:sum(rows.filter(r=>r.kind==='income').map(r=>r.amount)),expense:sum(rows.filter(r=>r.kind==='expense').map(r=>r.amount))};
}
/* Limits are subdivisions of an explicit parent cap, not new spending.
 * Unset parents derive from children only for allocation diagnostics;
 * no amount is added to the existing M003 overall planned total. */
export function nestedBudgetAllocation({rollup,details,limits=[],retainedArchived=[],sourceCurrency,rate}){
 if(rollup?.status!=='complete'||details?.owner!==rollup.owner||details.currency!==rollup.currency||details.actualComplete!==true||details.status!=='set'||!valid(details.planned)||!Array.isArray(limits)||!sourceCurrency||typeof rate!=='function')return null;
 const period=monthScope(details.month),scope=rollup.scope;
 if(!period||!scope||scope.start!==period.start||scope.end!==period.end||['accounts','categories','originalCurrencies'].some(k=>scope[k]?.length)||!close(details.income,rollup.totals.income)||!close(details.spent,rollup.totals.expense)||!Array.isArray(details.groups)||details.groups.length!==2||new Set(details.groups.map(g=>g.group)).size!==2||!Array.isArray(retainedArchived))return null;
 for(const g of details.groups){if(!['Expense','Personal'].includes(g.group)||!close(g.spent,rollup.totals[g.group==='Expense'?'individual':'personal'])||!Array.isArray(g.rows)||new Set(g.rows.map(r=>r.name)).size!==g.rows.length||g.rows.some(r=>!close(r.spent,rollup.categories.find(c=>c.group===g.group&&c.category===r.name)?.total??0)))return null;
  if(rollup.categories.some(c=>c.group===g.group&&c.total>0&&!g.rows.some(r=>r.name===c.category)))return null;
 }
 const nodes=new Map(rollup.nodes.filter(x=>['Expense','Personal'].includes(x.group)).map(x=>[x.key,{...x,explicit:null,retained:false}]));
 for(const [l,retained] of [...limits.map(x=>[x,false]),...retainedArchived.map(x=>[x,true])]){
  if(!l||!l.root||!Array.isArray(l.ids)||!l.ids.length||!valid(l.amount))fail('Invalid child allocation');
  const n=nodes.get(pathKey(l.root,l.ids));if(!n||n.archived!==retained||n.explicit!==null)fail('Unknown, archived or duplicate allocation');
  const amount=convertBudgetDisplay(l.amount,sourceCurrency,rollup.currency,rate);if(amount===null)return {status:'missing-rate',planned:null,groups:[]};n.explicit=amount;n.retained=retained;
 }
 const childrenByParent=new Map();for(const n of nodes.values()){const k=n.parent??key(n.group,n.category);if(!childrenByParent.has(k))childrenByParent.set(k,[]);childrenByParent.get(k).push(n)}
 function walk(n){const children=(childrenByParent.get(n.key)||[]).map(walk),allocated=sum(children.map(c=>c.effective)),effective=n.explicit===null?allocated:n.explicit;return {...n,children,allocated,effective,remaining:effective-n.total,overAllocated:n.explicit!==null&&greater(allocated,effective),editable:!n.archived,incomeShare:share(effective,details.income)}}
 const groups=details.groups.map(g=>{
  const categoryRows=g.rows.map(c=>{
   const children=(childrenByParent.get(key(g.group,c.name))||[]).map(walk),allocated=sum(children.map(n=>n.effective));
   return {...c,children,allocated,overAllocated:allocated>0&&(!valid(c.planned)||greater(allocated,c.planned)),unallocated:valid(c.planned)?c.planned-allocated:null};
  });
  const allocations=sum(categoryRows.map(c=>c.planned??0));
  return {group:g.group,planned:g.planned,spent:g.spent,categoryRows,overAllocated:valid(g.planned)&&greater(allocations,g.planned)};
 });
 const listed=new Set(groups.flatMap(g=>g.categoryRows.map(c=>key(g.group,c.name))));
 if([...nodes.values()].some(n=>n.explicit!==null&&!listed.has(key(n.group,n.category))))fail('Allocation lacks canonical M003 category');
 return {status:'set',owner:rollup.owner,currency:rollup.currency,month:details.month,planned:details.planned,spent:details.spent,income:details.income,incomeShare:share(details.planned,details.income),groups};
}
export function nestedForecastReference({budget,owner,month,currency,income,forecastSpending}){
 if(budget?.status!=='set'||budget.owner!==owner||budget.month!==month||budget.currency!==currency||!valid(budget.planned)||!valid(income)||!valid(forecastSpending))return null;
 return {planned:budget.planned,forecastSpending,income,plannedShare:share(budget.planned,income),forecastShare:share(forecastSpending,income),difference:budget.planned-forecastSpending};
}

/* Preferred host entry: compute both M003 and M004 views from one verified snapshot.
 * retainedArchived is a read-only persisted allocation input, never a draft mutation. */
export function nestedMonthlyBudgetView({owner,snapshot,configOwner,graph,nested,configuration,month,currency,budgetLoaded,budget,limits=[],retainedArchived=[],sourceCurrency,nativeEntries=false}){
 const period=monthScope(month),current=()=>owner&&configOwner===owner&&snapshot?.owner===owner&&snapshot.ready===true&&snapshot.isCurrent?.()===true;
 if(!period||!current()||!snapshot.currencies?.includes(sourceCurrency))return null;
 const rollup=nestedFinancialRollup({owner,snapshot,graph,nested,scope:{...period,currency},nativeEntries});
 const details=budgetDetailsM003({owner,snapshot,configOwner,configuration,month,currency,budgetLoaded,budget});
 if(!current())return null;
 const allocation=nestedBudgetAllocation({rollup,details,limits,retainedArchived,sourceCurrency,rate:snapshot.displayRate});
 return current()?{rollup,details,allocation}:null;
}

/* M004 read-only reporting projection. No production import, financial writes or budget schema change. */
import {readNestedConfig} from './mmhvault-nested-persistence-m004.mjs';
import {normalizePersistedHierarchy,ledgerKind,storedLinkMatches} from './mmhvault-v11-manage-hierarchy-model.mjs?v=0.16.2';
import {summarize} from './mmhvault-cashflow-v2-core.mjs';
import {budgetDetailsM003,forecastBudgetM003} from './mmhvault-budget-details-m003.mjs';
import {exactTransactionId} from './mmhvault-nested-atomic-save-m004.mjs';
import {resolveM004FinancialLink} from './mmhvault-m004-native-financial-link.mjs';
// Native ledger identities are positive bigint text. Existing isolated tests
// also use opaque string identifiers; preserve those ONLY in synthetic scopes.
// Never stringify an unsafe JS number into a potentially different ledger ID.
const ledgerId=(v,owner,nativeEntries=false)=>{
 if(typeof v==='number')return Number.isSafeInteger(v)&&v>0?exactTransactionId(String(v)):null;
 if(typeof v!=='string'||!v.length)return null;
 try{return exactTransactionId(v)}catch{
  return nativeEntries!==true&&owner.startsWith('synthetic-')&&/^[A-Za-z][A-Za-z0-9_-]{0,127}$/.test(v)?v:null;
 }
};
export function nestedBudgetProjection({snapshot,owner,configOwner,configuration,nested,graph,month,currency,budgetLoaded=false,budget=null,forecast=null,nativeEntries=false}={}){
 const live=()=>typeof owner==="string"&&owner.length>0&&configOwner===owner&&snapshot?.owner===owner&&snapshot.ready===true&&snapshot.isCurrent?.()===true;
 const finite=x=>typeof x==="number"&&Number.isFinite(x)&&x>=0;
 const eq=(a,b)=>Math.abs(a-b)<=Math.max(1e-8,Math.max(Math.abs(a),Math.abs(b))*1e-12);
 const key=ids=>JSON.stringify([ids.type,ids.transaction,ids.category]);
 const groupKey=(group,name)=>JSON.stringify([group,name]);
 const share=(a,b)=>finite(a)&&finite(b)&&b>0?a/b:null;
 const within=(x,a,b)=>x>=a&&x<=b;
 try{
  if(!live()||!Array.isArray(snapshot.rows)||!snapshot.rows.every(r=>r?.user_id===owner)||!snapshot.currencies?.includes(currency))return null;
  // Validate the entire snapshot before totals or early budget status returns.
  const byId=new Map(),seen=new Set();
  for(const r of snapshot.rows){
   const id=ledgerId(r.id,owner,nativeEntries);if(id===null||byId.has(id))return null;byId.set(id,r);
  }
  const cfg=readNestedConfig(nested,owner),g=normalizePersistedHierarchy(graph,owner);
  if(!g)return null;
  const details=budgetDetailsM003({snapshot,owner,configOwner,configuration,month,currency,budgetLoaded,budget});
  if(!details||!live())return null;
  if(details.status==="unavailable")return {status:"unavailable",owner,month,currency};
  if(!details.actualComplete)return {status:"incomplete-actual",owner,month,currency,details};
  const [y,m]=month.split("-").map(Number),start=month+"-01",end=month+"-"+String(new Date(Date.UTC(y,m,0)).getUTCDate());
  const actual=summarize({rows:snapshot.rows,scope:{start,end,currency},accountRate:snapshot.accountRate,displayRate:snapshot.displayRate,groupOf:snapshot.groupOf,isLinkedInvestment:snapshot.isLinkedInvestment});
  if(!actual.complete||!live()||!eq(actual.totals.expense,details.spent))return null;
  const partitions=new Map(cfg.roots.map(r=>[key(r.ids),r]));
  const roots=new Map(),groups=new Map();
  // Active Manage paths and archived paths are kept distinct. Canonical
  // ledger group is resolved from the existing validated hierarchy.
  for(const c of g.categories){
   const t=g.transactions.find(x=>x.id===c.parentId),ty=g.types.find(x=>x.id===t?.parentId),kind=ledgerKind(t?.kindId);
   if(!ty||!kind||kind.type!=="Expense"||!["Expense","Personal"].includes(kind.group))continue;
   const ids={type:ty.id,transaction:t.id,category:c.id},k=key(ids),partition=partitions.get(k);
   const root={ids,group:kind.group,name:c.label,archived:!!(c.archived||t.archived||ty.archived),children:[],direct:0,spent:0};
   const nodes=new Map();
   const ordered=[...(partition?.tree.nodes||[])].sort((a,b)=>a.order-b.order||a.id.localeCompare(b.id));
   for(const n of ordered)nodes.set(n.id,{id:n.id,name:n.name,archived:n.archived,children:[],direct:0,spent:0,historicalNames:[]});
   const activeMemo=new Map();
   function inactive(n){if(activeMemo.has(n.id))return activeMemo.get(n.id);const original=partition.tree.nodes.find(x=>x.id===n.id);const off=root.archived||n.archived||original.parent!==null&&inactive(nodes.get(original.parent));activeMemo.set(n.id,off);return off}
   for(const n of ordered){const v=nodes.get(n.id);v.archived=inactive(v);(n.parent===null?root.children:nodes.get(n.parent).children).push(v)}
   roots.set(k,{root,nodes});
   const group=groupKey(root.group,root.name);if(!groups.has(group))groups.set(group,[]);groups.get(group).push(root);
  }
  const links=new Map(cfg.links.map(x=>[x.recordId,x]));
  const records=new Map();
  for(const included of actual.included){
   if(included.kind!=="expense")continue;
   if(!finite(included.amount)||!within(included.date,start,end)||included.id===null||included.id===undefined)return null;
   const id=ledgerId(included.id,owner,nativeEntries),row=id===null?null:byId.get(id);
   if(!row||seen.has(id))return null;seen.add(id);
   const resolved=resolveM004FinancialLink({enabled:nativeEntries,owner,row,included,legacyLink:links.get(id)||null});
   const link=resolved.link,root=link&&roots.get(key(link.ids)),gkey=groupKey(included.group,included.category);
   let path=null;
   if(link){
    const matches=!!root&&link.canonical.type==="Expense"&&link.canonical.group===included.group&&link.canonical.category===included.category&&root.root.group===included.group;
    if(resolved.source==='native'){
     // Unmatched historical paths remain in canonical spending, not a current child.
     let children=matches&&root.root.name===included.category?root.root.children:null;
     let verified=children!==null;
     for(const step of link.path){
      const node=children?.find(x=>x.id===step.id);
      if(!node){verified=false;break}children=node.children;
     }
     if(verified)path=link.path;
    }else{
     if(!matches||!storedLinkMatches(g,owner,id,link.ids,link.canonical))return null;
     path=link.path;
    }
   }
   const bucket=records.get(gkey)||{spent:0,unassigned:0,linked:0};bucket.spent+=included.amount;
   if(path){
    const leaf=root.nodes.get(path[path.length-1].id);if(!leaf)return null;
    leaf.direct+=included.amount;root.root.spent+=included.amount;bucket.linked+=included.amount;
    for(const p of path){const node=root.nodes.get(p.id);if(!node)return null;if(p.name!==node.name&&!node.historicalNames.includes(p.name))node.historicalNames.push(p.name)}
   }else{bucket.unassigned+=included.amount}
   records.set(gkey,bucket);
  }
  function roll(n){const total=n.direct+n.children.reduce((s,c)=>s+roll(c),0);if(!finite(total))throw Error("overflow");n.spent=total;return total}
  for(const {root} of roots.values()){const total=root.children.reduce((s,n)=>s+roll(n),0);if(!eq(total,root.spent))return null}
  const result=details.groups.map(group=>{
   const baseRows=[...group.rows];
   for(const {root} of roots.values())if(root.group===group.group&&!root.archived&&!baseRows.some(x=>x.name===root.name)){
    baseRows.push({name:root.name,group:group.group,configured:true,planned:null,sourceLimit:0,spent:0,remaining:null,incomeShare:null,usage:null});
   }
   const rows=baseRows.map(base=>{
    const k=groupKey(group.group,base.name),bucket=records.get(k)||{spent:0,unassigned:0,linked:0};
    // Old alias collisions are displayed as multiple stable roots, never
    // allocated by matching a label to a child. One parent budget only.
    let mapped=groups.get(k)||[];
    // Root category labels may have changed in Manage; retain historical
    // canonical group names separately and do not duplicate child totals.
    // If mismatch, fail closed pending an explicit historical mapping.
    const linkedSum=mapped.reduce((s,r)=>s+r.spent,0);
    if(!eq(linkedSum,bucket.linked)||!eq(bucket.spent,base.spent)||!eq(bucket.linked+bucket.unassigned,bucket.spent))throw Error("unreconciled category");
    return {...base,roots:mapped,unassigned:bucket.unassigned,linked:bucket.linked,childBudgetState:"not-configured"};
   });
   if(!eq(rows.reduce((s,r)=>s+r.spent,0),group.spent))throw Error("unreconciled group");
   return {...group,rows};
  });
  if(!eq(result.reduce((s,r)=>s+r.spent,0),details.spent)||!live())return null;
  const future=forecast?forecastBudgetM003({details,owner,month,currency,income:forecast.income,forecastSpending:forecast.spending}):null;
  if(forecast&&(forecast.owner!==owner||forecast.month!==month||forecast.currency!==currency))return null;
  return live()?{status:details.status,owner,month,currency,revision:cfg.revision,groups:result,income:details.income,planned:details.planned,spent:details.spent,remaining:details.remaining,incomeShare:details.incomeShare,spentShare:details.spentShare,analysis:result.flatMap(g=>g.rows.map(r=>({group:g.group,name:r.name,spent:r.spent,share:share(r.spent,details.spent),unassigned:r.unassigned,roots:r.roots}))),future}:null;
 }catch{return null}
}

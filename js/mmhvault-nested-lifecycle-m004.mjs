/* M004 lifecycle projection candidate. No writes or authorization decisions.
 * Never infer deletion from a filtered or incomplete history result.
 * Retained metadata is not a live ledger record. No automatic pruning or repair. */
import {normalizePersistedHierarchy,pathFor,storedLinkMatches} from './mmhvault-v11-manage-hierarchy-model.mjs';
import {readNestedConfig} from './mmhvault-nested-persistence-m004.mjs';
import {exactTransactionId} from './mmhvault-nested-atomic-save-m004.mjs';
const key=x=>JSON.stringify([x.type,x.transaction,x.category]);
const recordId=v=>exactTransactionId(typeof v==='number'&&Number.isSafeInteger(v)&&v>0?String(v):v);
export function reviewNestedLifecycle({owner,graph,nested,rows,historyComplete=false}={}){
 try{
  const g=normalizePersistedHierarchy(graph,owner),n=readNestedConfig(nested,owner);
  if(!g)throw Error('Base graph unavailable');
  const partitions=new Map(),rootStatus=[];
  for(const part of n.roots){
   const i=part.ids,t=g.types.find(x=>x.id===i.type),q=g.transactions.find(x=>x.id===i.transaction),c=g.categories.find(x=>x.id===i.category);
   let status='orphaned';
   if(t&&q&&c&&q.parentId===t.id&&c.parentId===q.id){
    if(t.archived||q.archived||c.archived)status='archived';
    else {try{pathFor(g,owner,i.type,i.transaction,i.category);status='active'}catch{}}
   }
   partitions.set(key(i),status);rootStatus.push({ids:{...i},status});
  }
  const ledger=new Map();
  if(!Array.isArray(rows))throw Error('History unavailable');
  for(const row of rows){
   if(row?.user_id!==owner||typeof row.type!=='string'||typeof row.category!=='string')throw Error('History scope invalid');
   const id=recordId(row.id);if(ledger.has(id))throw Error('Duplicate ledger ID');ledger.set(id,row);
  }
  const links=[],verified=[];
  for(const link of n.links){
   const id=recordId(link.recordId),row=ledger.get(id),root=partitions.get(key(link.ids));
   let status='unverified';
   if(!row)status=historyComplete===true?'absent-in-complete-history':'not-observed';
   else if(root!=='orphaned'&&root&&row.type===link.canonical.type&&row.category===link.canonical.category&&storedLinkMatches(g,owner,id,link.ids,link.canonical)){
    status='verified';verified.push({recordId:id,ids:{...link.ids},path:link.path.map(x=>({...x})),canonical:{...link.canonical}});
   }
   links.push({recordId:id,status});
  }
  return {status:'reviewed',roots:rootStatus,links,verified};
 }catch{return {status:'unavailable',roots:[],links:[],verified:[]}}
}
export function nestedRootEditDecision({owner,nested,field,id,verifiedCloud=false}={}){
 if(verifiedCloud!==true||!['type','transaction','category'].includes(field)||typeof id!=='string'||!id)return 'unavailable';
 try{
  const n=readNestedConfig(nested,owner);
  if(n.roots.some(p=>p.ids[field]===id&&(p.tree.nodes.length||n.links.some(l=>key(l.ids)===key(p.ids)))))return 'archive-only';
  return 'existing-rules';
 }catch{return 'unavailable'}
}

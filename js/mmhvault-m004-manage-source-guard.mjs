/* Phase A source lifecycle review. Pure validation, not authorization or persistence.
 * No financial records are accepted into the projected graph. No name-based rebinding.
 * Must eventually be enforced server-side in the same transaction as source/tree writes. */
import {normalizePersistedHierarchy} from './mmhvault-v11-manage-hierarchy-model.mjs?v=0.16.2';
import {readNestedConfig} from './mmhvault-nested-persistence-m004.mjs';
const fail=m=>{throw Error(m)};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const fields={types:['id','label','ledgerType','archived','legacy'],transactions:['id','label','parentId','kindId','archived','legacy'],categories:['id','label','parentId','ledgerGroup','archived','legacy']};
export function projectManageSource(raw,owner){
 if(!raw||raw.ownerId!==owner||raw.version!==1)fail('Invalid source owner');
 const graph={version:1,ownerId:owner,links:{}};
 for(const [field,keys] of Object.entries(fields)){
  if(!Array.isArray(raw[field]))fail('Missing source collection');
  graph[field]=raw[field].map(n=>{
   if(!n||typeof n.archived!=='boolean'||(n.legacy!==undefined&&typeof n.legacy!=='boolean'))fail('Invalid source flags');
   const out={};for(const k of keys)if(n[k]!==undefined)out[k]=n[k];return out;
  });
 }
 return normalizePersistedHierarchy(graph,owner);
}
function root(g,ids){
 const t=g.types.find(n=>n.id===ids.type),x=g.transactions.find(n=>n.id===ids.transaction),c=g.categories.find(n=>n.id===ids.category);
 if(!t||!x||!c||x.parentId!==t.id||c.parentId!==x.id)return null;
 return {mapping:[t.ledgerType,x.kindId,c.ledgerGroup],labels:[t.label,x.label,c.label],active:!t.archived&&!x.archived&&!c.archived};
}
export function inspectManageSourceTransition({owner,before,after,nested,persistedBefore,persistedAfter}={}){
 if(persistedBefore!==true||persistedAfter!==true)fail('Persisted stable source required; derived legacy IDs are insufficient');
 const a=projectManageSource(before,owner),b=projectManageSource(after,owner),c=readNestedConfig(nested,owner);
 const protectedRoots=c.roots.filter(r=>r.tree.nodes.length||c.links.some(l=>same(l.ids,r.ids)));
 const result=[];
 for(const r of protectedRoots){
  const old=root(a,r.ids),next=root(b,r.ids);
  if(!old)fail('Existing root detached; manual recovery required');
  if(!next)fail('Protected source root removed or moved');
  if(!same(old.mapping,next.mapping))fail('Protected source financial mapping changed');
  const linked=c.links.some(l=>same(l.ids,r.ids));
  if(linked&&!same(old.labels,next.labels))fail('Historical source name protected');
  result.push({ids:{...r.ids},status:next.active?'active':'archived',nameChanged:!same(old.labels,next.labels)});
 }
 return {allowed:true,protectedRoots:result,projectedSource:b};
}

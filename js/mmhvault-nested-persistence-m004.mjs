/* M004 stable-ID persistence contract. Isolated model only.
 * Deliberately NOT inserted into legacy cloud config; no network or ledger write.
 */
import {categoryTree,changeCategoryTree,selectionLevels,snapshotCategoryPath} from './mmhvault-nested-categories-m004.mjs';
import {normalizePersistedHierarchy,pathFor,storedLinkMatches} from './mmhvault-v11-manage-hierarchy-model.mjs?v=0.16.2';
const fail=m=>{throw Error(m)};
const validId=x=>typeof x==='string'&&x.length>0&&x.length<=180&&!/[\u0000-\u001f\u007f]/.test(x)&&x.trim()===x;
const copy=x=>JSON.parse(JSON.stringify(x));
const rootIds=x=>{if(!x||!['type','transaction','category'].every(k=>validId(x[k])))fail('Invalid stable root');return {type:x.type,transaction:x.transaction,category:x.category}};
const rootKey=x=>JSON.stringify([x.type,x.transaction,x.category]);
const equivalent=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const innerRoot={type:'Expense',transaction:'Nested',category:'Root'}; // internal partition marker, never a ledger value
const name=x=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=100&&!/[\u0000-\u001f\u007f]/.test(x);
const assertScope=owner=>{if(typeof owner!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(owner))fail('Invalid owner')};
export function emptyNestedConfig(owner){assertScope(owner);return {version:1,owner,revision:0,roots:[],links:[]}}
export function readNestedConfig(raw,owner){
 assertScope(owner);if(!raw||raw.version!==1||raw.owner!==owner||!Number.isSafeInteger(raw.revision)||raw.revision<0||!Array.isArray(raw.roots)||!Array.isArray(raw.links)||raw.roots.length>1024||raw.links.length>10000)fail('Invalid nested config');
 const roots=new Map(),links=new Map();let count=0;
 for(const entry of raw.roots){
  const ids=rootIds(entry?.ids),key=rootKey(ids);if(roots.has(key))fail('Duplicate root');
  const tree=categoryTree(entry.tree,owner).serialize();
  count+=tree.nodes.length;if(count>2000||tree.nodes.some(n=>!equivalent(n.root,innerRoot)))fail('Invalid nested partition');
  roots.set(key,{ids,tree});
 }
 for(const item of raw.links){
  if(!item||!validId(item.recordId)||links.has(item.recordId))fail('Invalid transaction link');
  const ids=rootIds(item.ids),part=roots.get(rootKey(ids)),p=item.path,c=item.canonical;
  if(!part||!Array.isArray(p)||p.length<1||p.length>64||!c||!['Income','Expense','Transfer'].includes(c.type)||!name(c.group)||!name(c.category))fail('Invalid historical path');
  const tree=categoryTree(part.tree,owner);let parent=null;
  const path=p.map(x=>{const n=tree.get(x?.id);if(!n||n.parent!==parent||!name(x.name))fail('Invalid historical node');parent=n.id;return {id:n.id,name:x.name}});
  links.set(item.recordId,{recordId:item.recordId,ids,canonical:{type:c.type,group:c.group,category:c.category},path});
 }
 const result={version:1,owner,revision:raw.revision,roots:[...roots.values()],links:[...links.values()]};
 if(JSON.stringify(result).length>5000000)fail('Nested config exceeds size limit');
 return result;
}
function activeRoot(graph,owner,ids){
 const g=normalizePersistedHierarchy(graph,owner);if(!g)fail('Verified Manage graph required');
 return pathFor(g,owner,ids.type,ids.transaction,ids.category);
}
function currentPartition(config,ids){return config.roots.find(x=>rootKey(x.ids)===rootKey(ids))}
export function nestedLevels(raw,owner,graph,choiceIds,path=[]){
 const c=readNestedConfig(raw,owner),ids=rootIds(choiceIds);activeRoot(graph,owner,ids);
 const part=currentPartition(c,ids);
 return selectionLevels(part?.tree||{owner,nodes:[]},owner,innerRoot,path);
}
export function changeNestedConfig(raw,owner,graph,choiceIds,action){
 const c=readNestedConfig(raw,owner),ids=rootIds(choiceIds);activeRoot(graph,owner,ids);
 let part=currentPartition(c,ids);
 if(!part){part={ids,tree:{owner,nodes:[]}};c.roots.push(part)}
 part.tree=changeCategoryTree(part.tree,owner,action.kind==='add'||action.kind==='reorder'?{...action,root:innerRoot}:action);
 c.revision++;return readNestedConfig(c,owner);
}
export function captureNestedIntent(raw,owner,graph,choiceIds,selected){
 const c=readNestedConfig(raw,owner),ids=rootIds(choiceIds),path=activeRoot(graph,owner,ids),part=currentPartition(c,ids);
 const snapshot=snapshotCategoryPath(part?.tree||{owner,nodes:[]},owner,innerRoot,selected);
 return {owner,revision:c.revision,ids,canonical:{type:path.type,group:path.group,category:path.category},path:snapshot.path};
}
export function linkConfirmedNestedRecord(raw,owner,graph,intent,row){
 const c=readNestedConfig(raw,owner);
 if(!intent||intent.owner!==owner||!row||row.user_id!==owner||!validId(row.id)||!Array.isArray(intent.path))fail('Confirmed owner row required');
 const ids=rootIds(intent.ids),canonical=intent.canonical;
 if(!canonical||row.type!==canonical.type||row.category!==canonical.category||!storedLinkMatches(graph,owner,row.id,ids,canonical))fail('Ledger or root link mismatch');
 const link={recordId:row.id,ids,canonical:{type:canonical.type,group:canonical.group,category:canonical.category},path:copy(intent.path)};
 const old=c.links.find(x=>x.recordId===row.id);
 if(old){if(!equivalent(old,link))fail('Existing transaction path cannot be rebound');return c}
 if(!intent.path.length)return c; // old records remain root-only
 if(intent.revision!==c.revision)fail('Configuration changed; explicit recovery required');
 const expected=captureNestedIntent(c,owner,graph,ids,intent.path.map(x=>x.id));
 if(!equivalent(expected.path,intent.path)||!equivalent(expected.canonical,link.canonical))fail('Unverified transaction path');
 c.links.push(link);c.revision++;return readNestedConfig(c,owner);
}
export function storedNestedLinkMatches(raw,owner,expected){
 try{const c=readNestedConfig(raw,owner);return !!expected&&c.links.some(x=>equivalent(x,expected))}catch{return false}
}
export function canRemoveRoot(raw,owner,choiceIds){
 const c=readNestedConfig(raw,owner),ids=rootIds(choiceIds);
 return !(currentPartition(c,ids)?.tree.nodes.length||c.links.some(x=>rootKey(x.ids)===rootKey(ids)));
}
// Pure compare-and-swap fixture. Never call this a cloud write or cloud proof.
export function compareNestedRevision(current,candidate,owner,expectedRevision){
 const a=readNestedConfig(current,owner),b=readNestedConfig(candidate,owner);
 if(a.revision!==expectedRevision||b.revision!==expectedRevision+1)fail('Concurrent nested config conflict');
 for(const link of a.links)if(!b.links.some(x=>equivalent(x,link)))fail('Existing transaction link changed');
 for(const root of a.roots){const next=currentPartition(b,root.ids);if(!next||root.tree.nodes.some(n=>!next.tree.nodes.some(m=>m.id===n.id&&m.parent===n.parent)))fail('Existing category identity removed');}
 return b;
}

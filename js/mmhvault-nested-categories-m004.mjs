/* M004: pure owner-scoped nested category model; no DB, DOM or storage. */
const MAX_NODES=2000,MAX_DEPTH=64,MAX_NAME=100; // provisional performance bounds, not fixed UI depth
const fail=m=>{throw Error(m)};
const clean=v=>typeof v==='string'?v.trim().normalize('NFC'):'';
const key=v=>clean(v).toLocaleLowerCase('en-US');
const validId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const validName=v=>!!clean(v)&&clean(v).length<=MAX_NAME&&!/[\u0000-\u001f\u007f]/.test(v);
const rootKey=r=>JSON.stringify([r.type,r.transaction,r.category]);
const validRoot=r=>r&&['Income','Expense','Transfer'].includes(r.type)&&validName(r.transaction)&&validName(r.category);
const rootCopy=r=>({type:r.type,transaction:clean(r.transaction),category:clean(r.category)});
const sameRoot=(a,b)=>rootKey(a)===rootKey(b);
const clone=n=>({...n,root:{...n.root}});
export function categoryTree({owner,nodes=[]},expectedOwner){
 if(!validId(owner)||owner!==expectedOwner||!Array.isArray(nodes)||nodes.length>MAX_NODES)fail('Invalid category owner or size');
 const index=new Map(),siblings=new Set(),groups=new Map();
 for(const raw of nodes){
  if(!raw||raw.owner!==owner||!validId(raw.id)||index.has(raw.id)||!(raw.parent===null||validId(raw.parent))||!validRoot(raw.root)||!validName(raw.name)||typeof raw.archived!=='boolean'||!Number.isSafeInteger(raw.order)||raw.order<0)fail('Invalid category node');
  const n={owner,id:raw.id,parent:raw.parent,root:rootCopy(raw.root),name:clean(raw.name),archived:raw.archived,order:raw.order};
  const g=JSON.stringify([rootKey(n.root),n.parent]),k=JSON.stringify([g,key(n.name)]);
  if(siblings.has(k))fail('Duplicate sibling name');
  siblings.add(k);index.set(n.id,n);if(!groups.has(g))groups.set(g,[]);groups.get(g).push(n);
 }
 for(const n of index.values()){
  let cur=n,seen=new Set(),depth=0;
  while(cur){
   if(seen.has(cur.id)||++depth>MAX_DEPTH)fail('Invalid category depth or cycle');
   seen.add(cur.id);if(cur.parent===null)break;
   const parent=index.get(cur.parent);if(!parent||!sameRoot(parent.root,n.root))fail('Invalid category parent');cur=parent;
  }
 }
 for(const rows of groups.values())rows.sort((a,b)=>a.order-b.order||a.id.localeCompare(b.id));
 const live=n=>{for(let cur=n;cur;cur=cur.parent===null?null:index.get(cur.parent))if(cur.archived)return false;return true};
 const children=(root,parent=null,{includeArchived=false}={})=>{
  if(!validRoot(root))return [];root=rootCopy(root);
  if(parent!==null){const n=index.get(parent);if(!n||!sameRoot(n.root,root)||(!includeArchived&&!live(n)))return []}
  return (groups.get(JSON.stringify([rootKey(root),parent]))||[]).filter(n=>includeArchived||live(n)).map(clone);
 };
 const path=(root,ids=[])=>{
  if(!validRoot(root)||!Array.isArray(ids))return [];root=rootCopy(root);let parent=null;const out=[];
  for(const id of ids.slice(0,MAX_DEPTH)){const n=index.get(id);if(!n||!sameRoot(n.root,root)||n.parent!==parent||!live(n))break;out.push(clone(n));parent=id}
  return out;
 };
 return {owner,children,path,serialize:()=>({owner,nodes:[...index.values()].map(clone)}),get:id=>index.has(id)?clone(index.get(id)):null,isActive:id=>index.has(id)&&live(index.get(id))};
}
export function changeCategoryTree(state,owner,action){
 const tree=categoryTree(state,owner),draft=tree.serialize(),nodes=draft.nodes;
 const existing=id=>{const n=nodes.find(x=>x.id===id);if(!n)fail('Unknown category');return n};
 if(!action||typeof action!=='object')fail('Invalid action');
 if(action.kind==='add'){
  if(!validRoot(action.root)||!validId(action.id)||tree.get(action.id)||!validName(action.name))fail('Invalid new category');
  const root=rootCopy(action.root),parent=action.parent??null;
  if(parent!==null){const p=existing(parent);if(!sameRoot(p.root,root)||!tree.isActive(parent))fail('Inactive or foreign parent')}
  const order=nodes.filter(n=>sameRoot(n.root,root)&&n.parent===parent).reduce((m,n)=>Math.max(m,n.order),-1)+1;
  nodes.push({owner,id:action.id,parent,root,name:clean(action.name),archived:false,order});
 }else if(action.kind==='rename'){
  const n=existing(action.id);if(!tree.isActive(n.id)||!validName(action.name))fail('Invalid rename');n.name=clean(action.name);
 }else if(action.kind==='archive')existing(action.id).archived=true;
 else if(action.kind==='restore'){
  const n=existing(action.id);if(n.parent!==null&&!tree.isActive(n.parent))fail('Restore parent first');n.archived=false;
 }else if(action.kind==='reorder'){
  if(!validRoot(action.root)||!Array.isArray(action.ids))fail('Invalid reorder');
  const root=rootCopy(action.root),parent=action.parent??null;
  const expected=tree.children(root,parent,{includeArchived:true}).map(n=>n.id);
  if(action.ids.length!==expected.length||new Set(action.ids).size!==expected.length||!action.ids.every(id=>expected.includes(id)))fail('Invalid sibling order');
  action.ids.forEach((id,i)=>existing(id).order=i);
 }else fail('Unsupported category action');
 return categoryTree(draft,owner).serialize();
}
export function selectionLevels(state,owner,root,ids=[]){
 const tree=categoryTree(state,owner),selected=tree.path(root,ids),levels=[];let parent=null;
 for(const n of selected){levels.push({parent,selected:n.id,options:tree.children(root,parent)});parent=n.id}
 const options=tree.children(root,parent);if(options.length)levels.push({parent,selected:null,options});
 return {ids:selected.map(n=>n.id),levels};
}
export function chooseCategoryLevel(state,owner,root,ids,level,id){
 const current=selectionLevels(state,owner,root,ids);
 if(!Number.isSafeInteger(level)||level<0||level>=current.levels.length)fail('Invalid category level');
 const row=current.levels[level];if(id!==null&&!row.options.some(n=>n.id===id))fail('Invalid category choice');
 return selectionLevels(state,owner,root,[...current.ids.slice(0,level),...(id===null?[]:[id])]);
}
export function rememberCategoryPath(state,owner,root,ids){
 if(!validRoot(root))fail('Invalid root');
 return {owner,root:rootCopy(root),ids:categoryTree(state,owner).path(root,ids).map(n=>n.id)};
}
export function restoreCategoryPath(state,owner,root,saved){
 if(!saved||saved.owner!==owner||!validRoot(root)||!validRoot(saved.root)||!sameRoot(rootCopy(root),rootCopy(saved.root)))return selectionLevels(state,owner,root,[]);
 return selectionLevels(state,owner,root,saved.ids);
}
export function snapshotCategoryPath(state,owner,root,ids){
 if(!validRoot(root)||!Array.isArray(ids))fail('Invalid path');
 const selected=categoryTree(state,owner).path(root,ids);if(selected.length!==ids.length)fail('Invalid or archived path');
 return {root:rootCopy(root),path:selected.map(n=>({id:n.id,name:n.name}))};
}

/* Review-only child budget allocation model. Uses exact integer hundredths; no persistence, network or production imports. Parent category budget is the cap, not an extra expense. */
import {convertBudgetDisplay} from './mmhvault-budget-link-m002.mjs';
export function createChildBudgetModel({projection,owner,month,sourceCurrency,codes,rate,parentToken}={}){
 const fail=m=>{throw Error(m)};
 const validRevision=n=>Number.isSafeInteger(n)&&n>=0;
 const minor=n=>{if(!Number.isFinite(n)||n<0||n>Number.MAX_SAFE_INTEGER/100)return null;const x=Math.round(n*100);return Number.isSafeInteger(x)&&Math.abs(x/100-n)<1e-8?x:null};
 const id=x=>typeof x==="string"&&x.length>0&&x.length<=180&&x.trim()===x&&!/[\u0000-\u001f\u007f]/.test(x);
 const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
 const exact=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(y=>Object.hasOwn(x,y));
 const rootKey=ids=>{if(!exact(ids,["type","transaction","category"])||!Object.values(ids).every(id))fail("Invalid root");return JSON.stringify([ids.type,ids.transaction,ids.category])};
 const entryKey=(ids,node)=>JSON.stringify([rootKey(ids),node]);
 const clone=x=>JSON.parse(JSON.stringify(x));
 if(!id(owner)||!projection||projection.owner!==owner||projection.month!==month||!/^\d{4}-(0[1-9]|1[0-2])$/.test(month||"")||!validRevision(projection.revision)||!Array.isArray(codes)||!codes.includes(sourceCurrency)||!codes.includes(projection.currency)||typeof rate!=="function"||!uuid(parentToken)||!["set","not-set"].includes(projection.status))fail("Unverified budget context");
 const p=clone(projection),roots=new Map(),nodes=new Map();
 for(const group of p.groups){
  if(!["Expense","Personal"].includes(group.group))fail("Invalid group");
  for(const row of group.rows){
   const cap=minor(row.sourceLimit);
   if(cap===null)fail("Invalid parent limit precision");
   for(const root of row.roots){
    const k=rootKey(root.ids);
    if(roots.has(k))fail("Duplicate root");
    const rootInfo={root,cap,row,ambiguous:row.roots.length!==1,children:[]};
    roots.set(k,rootInfo);
    function walk(n,parent,depth){
     if(depth>64||!id(n.id)||typeof n.archived!=="boolean"||!Array.isArray(n.children))fail("Invalid category node");
     const nk=entryKey(root.ids,n.id);if(nodes.has(nk)||nodes.size>=2000)fail("Duplicate or excessive node");
     const info={node:n,key:nk,ids:root.ids,parent,root:rootInfo,children:[],archived:root.archived||n.archived||parent?.archived===true};
     nodes.set(nk,info);for(const c of n.children)info.children.push(walk(c,info,depth+1));return info;
    }
    for(const n of root.children)rootInfo.children.push(walk(n,null,1));
   }
  }
 }
 function empty(){return {version:1,owner,month,currency:sourceCurrency,revision:0,parentToken,categoryRevision:p.revision,entries:[]}}
 function read(raw){
  if(!exact(raw,["version","owner","month","currency","revision","parentToken","categoryRevision","entries"])||raw.version!==1||raw.owner!==owner||raw.month!==month||raw.currency!==sourceCurrency||!validRevision(raw.revision)||!uuid(raw.parentToken)||!validRevision(raw.categoryRevision)||!Array.isArray(raw.entries)||raw.entries.length>2000)fail("Invalid child budget");
  if(raw.parentToken!==parentToken||raw.categoryRevision!==p.revision)fail("Budget context changed");
  const map=new Map();
  for(const e of raw.entries){
   if(!exact(e,["ids","nodeId","amountMinor"])||!id(e.nodeId)||!validRevision(e.amountMinor)||e.amountMinor===0)fail("Invalid allocation");
   const k=entryKey(e.ids,e.nodeId),info=nodes.get(k);
   if(!info||info.root.ambiguous||map.has(k))fail("Unknown or ambiguous allocation");
   map.set(k,clone(e));
  }
  function sum(list){let total=0;for(const n of list){total+=n;if(!Number.isSafeInteger(total))fail("Allocation overflow")}return total}
  function roll(n){
   const child=sum(n.children.map(roll)),own=map.get(n.key)?.amountMinor;
   if(own!==undefined&&child>own)fail("Child allocation exceeds parent");
   return own??child;
  }
  for(const r of roots.values())if(sum(r.children.map(roll))>r.cap)fail("Allocation exceeds category budget");
  return {plan:{...clone(raw),entries:[...map.values()].sort((a,b)=>entryKey(a.ids,a.nodeId).localeCompare(entryKey(b.ids,b.nodeId)))},map};
 }
 function edit(raw,{expectedRevision,ids,nodeId,amount}={}){
  const {plan,map}=read(raw);
  if(expectedRevision!==plan.revision||plan.revision===Number.MAX_SAFE_INTEGER)fail("Budget revision conflict");
  const k=entryKey(ids,nodeId),n=nodes.get(k),value=minor(amount);
  if(!n||n.root.ambiguous||value===null)fail("Invalid allocation");
  const previous=map.get(k)?.amountMinor??0;
  if(n.archived&&value>previous)fail("Archived category allocation cannot increase");
  if(value===0)map.delete(k);else map.set(k,{ids:clone(ids),nodeId,amountMinor:value});
  return read({...plan,revision:plan.revision+1,entries:[...map.values()]}).plan;
 }
 function view(raw){
  const {plan,map}=read(raw),display=p.currency;
  const convert=x=>convertBudgetDisplay(x/100,sourceCurrency,display,rate);
  let missingRate=false;
  function amount(x){const v=convert(x);if(v===null)missingRate=true;return v}
  function decorate(n){
   const children=n.children.map(decorate),own=map.get(n.key)?.amountMinor??null;
   const allocated=children.reduce((s,c)=>s+c.effectiveMinor,0),effective=own??allocated;
   const planned=own===null?null:amount(own),available=own===null?null:amount(own-allocated);
   return {...clone(n.node),children,allocationMinor:own,effectiveMinor:effective,allocated:amount(allocated),planned,unallocated:available,remaining:planned===null?null:planned-n.node.spent,incomeShare:planned!==null&&p.income>0?planned/p.income:null,budgetEditable:!n.archived&&!n.root.ambiguous};
  }
  const groups=p.groups.map(g=>({...g,rows:g.rows.map(row=>{
   const children=row.roots.map(r=>{const info=roots.get(rootKey(r.ids)),ns=info.children.map(decorate);return {...r,children:ns,allocatedMinor:ns.reduce((s,c)=>s+c.effectiveMinor,0)}});
   const total=children.reduce((s,r)=>s+r.allocatedMinor,0),cap=minor(row.sourceLimit);
   return {...row,roots:children,childAllocated:amount(total),childUnallocated:amount(cap-total),childBudgetState:children.length>1?"ambiguous":total>0?"set":"not-configured"};
  })}));
  // Future is a reference to subdivisions of existing category limits.
  // Do not add allocated child amounts to M003 planned or forecast spending.
  const future=p.future&&p.future.status!=="unavailable"&&!missingRate?{
   ...p.future,childAllocations:{
    nonAdditive:true,revision:plan.revision,
    groups:groups.map(g=>({group:g.group,rows:g.rows.filter(r=>r.roots.length===1&&r.childAllocated>0).map(r=>({
     name:r.name,planned:r.planned,allocated:r.childAllocated,unallocated:r.childUnallocated,
     incomeShare:p.future.income>0&&Number.isFinite(r.childAllocated/p.future.income)?r.childAllocated/p.future.income:null
    }))}))
   }
  }:p.future;
  return {...p,groups,future,childBudgetRevision:plan.revision,childBudgetStatus:missingRate?"missing-rate":"ready"};
 }
 return Object.freeze({empty,read:raw=>read(raw).plan,edit,view});
}

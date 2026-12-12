/* Review-only adapter for trusted M003/M004 snapshots. No database client or production import. */
import {nestedBudgetProjection} from './mmhvault-nested-budget-projection-m004.mjs';
import {createChildBudgetModel} from './mmhvault-nested-child-budget-m004.mjs';
export function createChildBudgetWire({input}={}){
 const fail=m=>{throw Error(m)};
 const exact=(x,keys)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
 const object=x=>x&&typeof x==="object"&&!Array.isArray(x);
 const rev=x=>Number.isSafeInteger(x)&&x>=0;
 const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
 const id=x=>typeof x==="string"&&x.length>0&&x.length<=180&&x.trim()===x&&!/[\u0000-\u001f\u007f]/.test(x);
 const clone=x=>JSON.parse(JSON.stringify(x));
 const minor=x=>{if(!Number.isFinite(x)||x<0||x>Number.MAX_SAFE_INTEGER/100)fail("Invalid budget amount");const n=Math.round(x*100);if(!rev(n)||Math.abs(n/100-x)>=1e-8)fail("Invalid budget precision");return n};
 const rootKey=ids=>{if(!exact(ids,["type","transaction","category"])||!Object.values(ids).every(id))fail("Invalid root");return JSON.stringify([ids.type,ids.transaction,ids.category])};
 const nodeKey=(ids,node)=>{if(!id(node))fail("Invalid node");const k=JSON.stringify([ids.type,ids.transaction,ids.category,node]);if(k.length>1024)fail("Stable key too long");rootKey(ids);return k};
 // Conservative byte upper bound: each UTF-16 code unit costs at most 3 bytes.
 const bounded=(x,n)=>{if(JSON.stringify(x).length*3>n)fail("Wire object exceeds size budget");return x};
 const s=input?.snapshot,b=input?.budget,owner=input?.owner,month=input?.month;
 const live=()=>s?.ready===true&&s.owner===owner&&input.configOwner===owner&&s.isCurrent?.()===true;
 if(!live()||input.budgetLoaded!==true||!b||b.user_id!==owner||b.budget_month!==month+"-01"||!uuid(b.budget_write_token)||b.budget_expected_token!==null||!s.currencies?.includes(b.currency)||!object(b.category_budgets)||!object(b.personal_category_budgets))fail("Verified parent budget required");
 const parentToken=b.budget_write_token,currency=b.currency;
 const projection=nestedBudgetProjection(input);
 if(!projection||!["set","not-set"].includes(projection.status)||!live())fail("Verified projection required");
 const model=createChildBudgetModel({projection,owner,month,sourceCurrency:currency,codes:s.currencies,rate:s.displayRate,parentToken});
 const catalog=Object.create(null),caps=Object.create(null),identity=new Map(),ambiguous=[];
 for(const g of projection.groups)for(const row of g.rows){
  const limits=g.group==="Personal"?b.personal_category_budgets:b.category_budgets;
  const raw=Object.hasOwn(limits,row.name)?limits[row.name]:0;
  const value=typeof raw==="number"||typeof raw==="string"&&raw.trim()!==""?Number(raw):NaN;
  if(minor(value)!==minor(row.sourceLimit))fail("Parent cap mismatch");
  if(row.roots.length>1){ambiguous.push({group:g.group,name:row.name});continue}
  for(const r of row.roots){
   const rk=rootKey(r.ids);if(Object.hasOwn(caps,rk))fail("Duplicate root");
   caps[rk]=minor(value);
   const walk=(n,parent,inactive,depth)=>{
    if(depth>64||identity.size>=2000||!Array.isArray(n.children)||typeof n.archived!=="boolean")fail("Invalid node tree");
    const k=nodeKey(r.ids,n.id);if(identity.has(k))fail("Duplicate node");
    const archived=inactive||n.archived;
    catalog[k]={root:rk,parent,archived};identity.set(k,{ids:clone(r.ids),nodeId:n.id});
    for(const c of n.children)walk(c,k,archived,depth+1);
   };
   for(const n of r.children)walk(n,null,r.archived===true,1);
  }
 }
 bounded(catalog,1000000);bounded(caps,300000);
 const context=()=>{if(!live())fail("Context changed")};
 function encode(raw){
  context();const p=model.read(raw),allocations=Object.create(null);
  for(const e of p.entries){const k=nodeKey(e.ids,e.nodeId);if(!identity.has(k)||Object.hasOwn(allocations,k))fail("Unmapped allocation");allocations[k]=e.amountMinor}
  return bounded(allocations,500000);
 }
 function decode(row){
  context();
  if(!row||row.user_id!==owner||row.month!==month+"-01"||row.currency!==currency||row.parent_token!==parentToken||row.category_revision!==projection.revision||!rev(row.revision)||!object(row.allocations))fail("Unverified workspace");
  if(row.bound_token!==parentToken||row.bound_category_revision!==projection.revision||row.bound_currency!==currency)return {status:"rebase-required"};
  const entries=Object.entries(row.allocations).map(([k,amountMinor])=>{const n=identity.get(k);if(!n||!rev(amountMinor)||amountMinor===0)fail("Invalid stored allocation");return {...clone(n),amountMinor}});
  const plan=model.read({...model.empty(),revision:row.revision,entries});
  context();return {status:"ok",plan};
 }
 function edit(raw,{operationId,expectedRevision,ids,nodeId,amount}={}){
  context();if(!uuid(operationId))fail("Invalid operation");
  const candidate=model.edit(raw,{expectedRevision,ids,nodeId,amount}),k=nodeKey(ids,nodeId);
  if(!identity.has(k))fail("Unmapped node");
  const cmd={operationId,expectedRevision:String(expectedRevision),parentToken,categoryRevision:String(projection.revision),kind:"edit",nodeKey:k,amountMinor:minor(amount)};
  bounded(cmd,9000);context();return {command:cmd,candidate,allocations:encode(candidate)};
 }
 function verifyReceipt(command,reply){
  context();
  const r=reply?.receipt;
  if(reply?.status!=="ok"||!exact(r,["operationId","revision","parentToken","categoryRevision","status"])||r.status!=="committed"||r.operationId!==command.operationId||r.parentToken!==parentToken||r.categoryRevision!==String(projection.revision)||r.revision!==String(Number(command.expectedRevision)+1))return {status:"unconfirmed"};
  return {status:"committed",revision:Number(r.revision)};
 }
 return Object.freeze({context:()=>{context();return {owner,month,currency,parentToken,categoryRevision:projection.revision,catalog:clone(catalog),caps:clone(caps),ambiguous:clone(ambiguous)}},empty:()=>{context();return model.empty()},encode,decode,edit,verifyReceipt,view:raw=>{context();return model.view(raw)}});
}

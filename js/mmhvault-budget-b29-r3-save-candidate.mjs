/* B29 R3 isolated persistence candidate. New version-2 contract, never dispatched through B28. Server must independently validate FX, identity and full atomic patch. */
import {projectIndependentBudgetB29} from './mmhvault-budget-b29-r2-independent-currency.mjs?v=b29-r22';
import {projectLeafBudgetB24} from './mmhvault-budget-b24-leaf-rollup-candidate.mjs';
export function prepareIndependentSaveB29({enabled=false,projection,budget,absence=null,current,expected,operationId,nextToken,seedToken,edits=[],codes,rates}={}){
 const out=(status,extra={})=>({status,writeEnabled:false,retry:false,...extra});
 const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
 const stable=x=>JSON.stringify(x,(_k,v)=>obj(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
 const same=(a,b)=>stable(a)===stable(b);
 const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
 const safe=n=>Number.isSafeInteger(n)&&n>=0;
 const sum=xs=>xs.reduce((a,b)=>{const n=a+b;if(!safe(n))throw Error('overflow');return n},0);
 const live=()=>current?.()===true;
 try{
  if(!enabled||!live())return out('closed');
  const p=projection;
  if(!uuid(p?.owner)||! /^\d{4}-(0[1-9]|1[0-2])$/.test(p.month)||!safe(p.revision)||p.revision<1||!Array.isArray(codes)||!codes.includes(p.currency)||!uuid(operationId)||!uuid(nextToken)||operationId===nextToken||!Array.isArray(edits)||!edits.length)return out('unavailable');
  const create=budget===null;
  const scopeBase={owner:p.owner,month:p.month,accountingCurrency:p.currency,categoryRevision:p.revision};
  const absent={owner:p.owner,month:p.month,currency:p.currency,categoryRevision:p.revision,rowAbsent:true};
  let row=budget;
  if(create){
   if(p.status!=='not-set'||!uuid(seedToken)||new Set([seedToken,operationId,nextToken]).size!==3||!same(absence,absent)||!same(expected,absent))return out('conflict');
   row={user_id:p.owner,budget_month:p.month+'-01',currency:p.currency,budget_write_token:seedToken,budget_expected_token:null,budget_rollup_mode:'leaf-rollup-v1',monthly_amount:0,category_budgets:{},personal_category_budgets:{},m004_child_budget:null,budget_originals_b29:null};
  }else if(!obj(row)||row.budget_rollup_mode!=='leaf-rollup-v1'||row.user_id!==p.owner||row.budget_month!==p.month+'-01'||row.currency!==p.currency||row.budget_expected_token!==null||!uuid(row.budget_write_token)||new Set([row.budget_write_token,operationId,nextToken]).size!==3||!Object.hasOwn(row,'budget_originals_b29'))return out('unavailable');
  const revision=row.m004_child_budget?.revision??0,scope={...scopeBase,token:row.budget_write_token};
  if(!safe(revision)||revision>=Number.MAX_SAFE_INTEGER||!create&&!same(expected,{owner:p.owner,month:p.month,currency:p.currency,categoryRevision:p.revision,token:row.budget_write_token,revision}))return out('conflict');
  const rollup=projectLeafBudgetB24({projection:p,budget:row});
  if(rollup.status!=='preview-ready')return out('review-required');
  const baseLeaves=new Map();
  function collect(n){if(n.archived)return;if(n.children.length)n.children.forEach(collect);else if(n.editable)baseLeaves.set(n.id,n.amountMinor)}
  for(const g of rollup.groups)g.rows.forEach(collect);
  const old=row.budget_originals_b29;
  if(old!==null){
   if(!obj(old)||!same(Object.keys(old).sort(),['accountingMinorByLeaf','binding','leaves','version'])||old.version!==1||!same(old.binding,scope)||!obj(old.accountingMinorByLeaf)||!obj(old.leaves)||Object.keys(old.accountingMinorByLeaf).length!==baseLeaves.size||Object.keys(old.leaves).length!==baseLeaves.size)return out('conflict');
   for(const [id,v] of baseLeaves)if(!Object.hasOwn(old.accountingMinorByLeaf,id)||old.accountingMinorByLeaf[id]!==v||!Object.hasOwn(old.leaves,id)||!obj(old.leaves[id])||old.leaves[id].currency===p.currency&&old.leaves[id].amountMinor!==v||old.leaves[id].amountMinor===0&&v!==0||old.leaves[id].amountMinor>0&&v===0)return out('conflict');
  }
  const metadata=old===null?null:{version:1,binding:old.binding,leaves:old.leaves};
  const model=projectIndependentBudgetB29({scope,rollup,metadata,edits,displayCurrency:p.currency,codes,rates,accountingOnly:true});
  if(model.status!=='candidate-ready')return out('unavailable',{reason:model.reason});
  const before=old?.leaves??Object.fromEntries([...baseLeaves].map(([id,amountMinor])=>[id,{amountMinor,currency:p.currency}]));
  const changed=new Set(edits.filter(e=>!same(before[e.id],model.metadata.leaves[e.id])).map(e=>e.id));
  if(!changed.size)return out('no-changes');
  const projected=new Map();
  function index(n){projected.set(n.id,n);n.children.forEach(index)}
  model.groups.forEach(g=>g.rows.forEach(index));
  const accounting=new Map(),allocations=[],maps={Expense:[],Personal:[]};
  function walk(n,root,depth){
   if(n.archived)return 0;
   const ids=JSON.parse(n.id);if(!Array.isArray(ids)||ids.length!==(depth?4:3)||ids.some(x=>typeof x!=='string'||!x||x.length>180)||JSON.stringify(ids)!==n.id||depth&&JSON.stringify(ids.slice(0,3))!==root)throw Error('invalid leaf identity');
   let v;if(n.children.length)v=sum(n.children.map(c=>walk(c,root,depth+1)));else{
    const next=projected.get(n.id);if(!next||!safe(next.accountingMinor)||!baseLeaves.has(n.id))throw Error('missing leaf');
    v=changed.has(n.id)?next.accountingMinor:baseLeaves.get(n.id);accounting.set(n.id,v);
   }
   if(depth&&v>0)allocations.push([n.id,v]);return v;
  }
  const totals={};
  for(const g of rollup.groups){const names=new Set(),values=[];for(const n of g.rows){if(typeof n.name!=='string'||!n.name||n.name.length>100||names.has(n.name))throw Error('ambiguous category');names.add(n.name);const v=walk(n,n.id,0);values.push(v);if(!n.archived&&v>0)maps[g.group].push([n.name,v/100])}totals[g.group]=sum(values)}
  if(accounting.size!==baseLeaves.size||create&&sum(Object.values(totals))===0||!live())return out('conflict');
  const originals={version:1,binding:{...scopeBase,token:nextToken},leaves:model.metadata.leaves,accountingMinorByLeaf:Object.fromEntries(accounting)};
  const child={version:1,owner:p.owner,month:p.month,currency:p.currency,parentToken:nextToken,categoryRevision:p.revision,revision:revision+1,allocations:Object.fromEntries(allocations)};
  if(JSON.stringify(originals).length*3>500000||JSON.stringify(child).length*3>500000)return out('unavailable');
  const patch={budget_rollup_mode:'leaf-rollup-v1',monthly_amount:totals.Expense/100,category_budgets:Object.fromEntries(maps.Expense),personal_category_budgets:Object.fromEntries(maps.Personal),budget_expected_token:create?null:row.budget_write_token,budget_write_token:nextToken,m004_child_budget:child,budget_originals_b29:originals};
  // A new server contract is required. Never submit via B28.
  const request={version:2,kind:create?'independent-create':'independent-edit',owner:p.owner,month:p.month,currency:p.currency,operationId,expected,edits:edits.map(e=>({id:e.id,amountMinor:e.amountMinor,currency:e.currency})),patch};
  return out('candidate-prepared',{request,requiresAtomicServer:true,requiresTrustedServerRates:true,expectedRow:{user_id:p.owner,budget_month:p.month+'-01',currency:p.currency,...patch,budget_expected_token:null},combinedMonthlyMinor:sum(Object.values(totals))});
 }catch(e){return out('unavailable',{reason:e.message})}
}
export function verifyIndependentReceiptB29({candidate,receipt,row,current}={}){
 const result=status=>({status,writeEnabled:false,retry:false});
 const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
 const stable=x=>JSON.stringify(x,(_k,v)=>obj(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
 const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
 try{
  const r=candidate?.request;
  if(current?.()!==true||candidate?.status!=='candidate-prepared'||candidate.writeEnabled!==false||r?.version!==2||!['independent-create','independent-edit'].includes(r.kind)||!obj(receipt)||receipt.status!=='committed'||receipt.owner!==r.owner||receipt.month!==r.month||receipt.currency!==r.currency||receipt.operationId!==r.operationId||receipt.kind!==r.kind||receipt.nextToken!==r.patch.budget_write_token||receipt.categoryRevision!==r.expected.categoryRevision||!uuid(receipt.receiptId)||!obj(row)||!obj(candidate.expectedRow))return result('outcome-unknown');
  if(r.kind==='independent-edit'&&(!uuid(receipt.snapshotId)||receipt.snapshotCaptured!==true)||r.kind==='independent-create'&&receipt.snapshotId!==null)return result('outcome-unknown');
  for(const [k,v] of Object.entries(candidate.expectedRow))if(stable(row[k])!==stable(v))return result('outcome-unknown');
  return result(current()===true?'candidate-match':'outcome-unknown');
 }catch{return result('outcome-unknown')}
}

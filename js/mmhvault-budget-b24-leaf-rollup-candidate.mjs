/* Budget B24: isolated read-only rollup candidate. No production import, DB writes, or migration. Source currency only; legacy differences require explicit review. */
export function projectLeafBudgetB24({projection,budget,edits=[]}={}){
 const fail=reason=>({status:'unavailable',reason});
 try{
  const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
  const own=(o,k)=>Object.hasOwn(o,k);
  const minor=x=>{if(typeof x==='string'&&x.trim()!=='')x=Number(x);if(typeof x!=='number'||!Number.isFinite(x)||x<0||!Number.isSafeInteger(Math.round(x*100))||Math.abs(Math.round(x*100)/100-x)>1e-8)throw Error('invalid-amount');return Math.round(x*100)};
  const add=(a,b)=>{const n=a+b;if(!Number.isSafeInteger(n))throw Error('overflow');return n};
  const sum=a=>a.reduce(add,0);
  if(!projection||!['set','not-set'].includes(projection.status)||!budget||projection.owner!==budget.user_id||projection.month+'-01'!==budget.budget_month||projection.currency!==budget.currency||budget.budget_expected_token!==null||!Array.isArray(projection.groups)||!object(budget.category_budgets)||!object(budget.personal_category_budgets)||!Array.isArray(edits))return fail('unverified-context');
  const raw=budget.m004_child_budget;
  if(raw!==null&&(!object(raw)||raw.version!==1||raw.owner!==projection.owner||raw.month!==projection.month||raw.currency!==budget.currency||raw.parentToken!==budget.budget_write_token||raw.categoryRevision!==projection.revision||!Number.isSafeInteger(raw.revision)||raw.revision<1||!object(raw.allocations)))return fail('unverified-allocation');
  const allocations=raw?.allocations??{},seen=new Set(),nodes=new Map(),review=[],groups=[],groupNames=new Set();
  const key=(ids,node)=>JSON.stringify([ids.type,ids.transaction,ids.category,...(node===undefined?[]:[node])]);
  const validId=x=>typeof x==='string'&&x.length>0&&x.length<=180;
  const stored=(k)=>{if(!own(allocations,k))return 0;const a=allocations[k];if(!Number.isSafeInteger(a)||a<=0)throw Error('invalid-allocation');seen.add(k);return a};
  const flag=(kind,id,savedMinor,childMinor)=>review.push({kind,id,savedMinor,childMinor});
  const amountFor=(m,name)=>own(m,name)?minor(m[name]):0;
  function walk(n,ids,inactive,depth){
   if(depth>64||nodes.size>=2000||!validId(n?.id)||typeof n.archived!=='boolean'||!Array.isArray(n.children))throw Error('invalid-tree');
   const id=key(ids,n.id);if(nodes.has(id))throw Error('duplicate-node');
   const archived=inactive||n.archived, savedMinor=stored(id);
   const out={id,name:n.name,archived,savedMinor,editable:false,children:[],amountMinor:0};nodes.set(id,out);
   out.children=n.children.map(c=>walk(c,ids,archived,depth+1));
   out.editable=!archived&&out.children.length===0;
   out.amountMinor=archived?0:out.editable?savedMinor:sum(out.children.map(c=>c.amountMinor));
   if(archived&&savedMinor>0)flag('archived-allocation',id,savedMinor,0);
   else if(out.children.length&&savedMinor!==out.amountMinor)flag('parent-allocation-difference',id,savedMinor,out.amountMinor);
   return out;
  }
  for(const g of projection.groups){
   if(!['Expense','Personal'].includes(g.group)||groupNames.has(g.group)||!Array.isArray(g.rows))throw Error('invalid-group');
   groupNames.add(g.group);const map=g.group==='Expense'?budget.category_budgets:budget.personal_category_budgets;const names=new Set(),rows=[];
   for(const row of g.rows){
    if(typeof row.name!=='string'||!row.name||names.has(row.name)||!Array.isArray(row.roots))throw Error('invalid-category');
    names.add(row.name);const savedMinor=amountFor(map,row.name);
    if(row.roots.length!==1){if(row.roots.length>1||savedMinor>0)flag('unmapped-or-ambiguous-category',JSON.stringify([g.group,row.name]),savedMinor,0);continue}
    const r=row.roots[0],ids=r.ids;
    if(!ids||![ids.type,ids.transaction,ids.category].every(validId)||typeof r.archived!=='boolean'||!Array.isArray(r.children))throw Error('invalid-root');
    const id=key(ids);if(nodes.has(id))throw Error('duplicate-root');
    const out={id,name:row.name,archived:r.archived,savedMinor,editable:false,children:[],amountMinor:0};nodes.set(id,out);
    out.children=r.children.map(n=>walk(n,ids,r.archived,1));out.editable=!r.archived&&out.children.length===0;
    out.amountMinor=r.archived?0:out.editable?savedMinor:sum(out.children.map(c=>c.amountMinor));
    if(r.archived&&savedMinor>0)flag('archived-category',id,savedMinor,0);
    else if(out.children.length&&savedMinor!==out.amountMinor)flag('category-allocation-difference',id,savedMinor,out.amountMinor);
    rows.push(out);
   }
   for(const name of Object.keys(map))if(!names.has(name)&&minor(map[name])>0)flag('unmapped-category',JSON.stringify([g.group,name]),minor(map[name]),0);
   groups.push({group:g.group,rows,amountMinor:sum(rows.map(r=>r.amountMinor))});
  }
  if(groupNames.size!==2||Object.keys(allocations).some(k=>!seen.has(k)))return fail('unmapped-allocation');
  const originalExpense=groups.find(g=>g.group==='Expense').amountMinor,oldMonthly=minor(budget.monthly_amount);
  if(oldMonthly!==originalExpense)flag('monthly-allocation-difference','Expense',oldMonthly,originalExpense);
  if(edits.length&&review.length)return {status:'review-required',review,groups,monthlyMinor:sum(groups.map(g=>g.amountMinor)),savedMonthlyExpenseMinor:oldMonthly,writeEnabled:false};
  const edited=new Set();
  for(const edit of edits){const n=nodes.get(edit?.id);if(!n?.editable||edited.has(edit.id))return fail('invalid-leaf-edit');edited.add(edit.id);n.amountMinor=minor(edit.amount);}
  const roll=n=>{if(n.archived)return 0;if(n.children.length)n.amountMinor=sum(n.children.map(roll));return n.amountMinor};
  for(const g of groups)g.amountMinor=sum(g.rows.map(roll));
  return {status:review.length?'review-required':'preview-ready',review,groups,monthlyMinor:sum(groups.map(g=>g.amountMinor)),savedMonthlyExpenseMinor:oldMonthly,writeEnabled:false};
 }catch(e){return fail(e.message||'invalid-input')}
}

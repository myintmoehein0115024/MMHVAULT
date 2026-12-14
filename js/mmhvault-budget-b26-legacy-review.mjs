/* B26 isolated legacy budget review; no network, write, storage, or production import. Explicit acknowledgement is preview-only. */
export function reviewLegacyBudgetB26({projection,budget,rollup,decisions=[]}={}){
 const fail=reason=>({status:'unavailable',reason,writeEnabled:false});
 try{
  const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x),own=(o,k)=>Object.hasOwn(o,k),integer=n=>Number.isSafeInteger(n)&&n>=0;
  const minor=x=>{if(typeof x==='string'&&x.trim()!=='')x=Number(x);if(typeof x!=='number'||!Number.isFinite(x)||x<0||!integer(Math.round(x*100))||Math.abs(Math.round(x*100)/100-x)>1e-8)throw Error('invalid amount');return Math.round(x*100)};
  const sum=xs=>xs.reduce((a,b)=>{const n=a+b;if(!integer(n))throw Error('overflow');return n},0);
  if(!projection||!budget||!rollup||!['preview-ready','review-required'].includes(rollup.status)||rollup.writeEnabled!==false||!Array.isArray(rollup.groups)||!Array.isArray(rollup.review)||!Array.isArray(decisions)||projection.owner!==budget.user_id||projection.month+'-01'!==budget.budget_month||projection.currency!==budget.currency||budget.budget_expected_token!==null||typeof budget.budget_write_token!=='string'||!obj(budget.category_budgets)||!obj(budget.personal_category_budgets))return fail('unverified-context');
  const seen=new Set(),leaves=new Map(),issues=new Map(),roots=[],oldPersonal=sum(Object.values(budget.personal_category_budgets).map(minor)),oldExpense=minor(budget.monthly_amount);
  function visit(n,parent,group,depth){
   if(depth>64||seen.size>=2200||typeof n?.id!=='string'||seen.has(n.id)||!integer(n.savedMinor)||!integer(n.amountMinor)||typeof n.archived!=='boolean'||!Array.isArray(n.children))throw Error('invalid hierarchy');
   seen.add(n.id);
   const x={id:n.id,name:String(n.name),group,parent,archived:n.archived,savedMinor:n.savedMinor,children:n.children.map(c=>visit(c,n.id,group,depth+1))};
   x.leaf=!x.children.length&&!x.archived&&n.editable===true;
   if(x.leaf)leaves.set(x.id,x);
   return x;
  }
  if(rollup.groups.length!==2||!['Expense','Personal'].every(g=>rollup.groups.filter(x=>x.group===g).length===1))return fail('invalid-groups');
  for(const g of rollup.groups)for(const n of g.rows)roots.push(visit(n,null,g.group,0));
  const reviewKinds=new Set(['parent-allocation-difference','category-allocation-difference','monthly-allocation-difference','archived-allocation','archived-category','unmapped-category','unmapped-or-ambiguous-category']);
  for(const r of rollup.review){
   if(!reviewKinds.has(r?.kind)||typeof r.id!=='string'||!integer(r.savedMinor)||!integer(r.childMinor))return fail('invalid-review');
   const issueId=JSON.stringify([r.kind,r.id]);if(issues.has(issueId))return fail('duplicate-review');
   const archived=['archived-allocation','archived-category'].includes(r.kind);
   const hard=['unmapped-category','unmapped-or-ambiguous-category'].includes(r.kind)||archived&&(budget.budget_rollup_mode!=='legacy'||r.childMinor!==0||r.savedMinor<=0);
   if(archived&&!hard){const matches=roots.flatMap(function walk(n){return [n,...n.children.flatMap(walk)]}).filter(n=>n.id===r.id);if(matches.length!==1||!matches[0].archived||matches[0].savedMinor!==r.savedMinor||(r.kind==='archived-category')!==(matches[0].parent===null))return fail('unverified-archive');}
   issues.set(issueId,{...r,issueId,deltaMinor:r.savedMinor-r.childMinor,hard,...(archived&&!hard?{action:'discard-archived-budget'}:{})});
  }
  const resolved=new Map();
  for(const d of decisions){
   if(!d||typeof d.issueId!=='string'||resolved.has(d.issueId)||!issues.has(d.issueId))return fail('invalid-decision');
   const issue=issues.get(d.issueId);
   // Explicit confirmation permits only verified archived planned values to be removed.
   // Unmapped or ambiguous amounts are still blocked.
   if(issue.hard||d.action!==(issue.action||'accept-leaf-total')||d.savedMinor!==issue.savedMinor||d.childMinor!==issue.childMinor)return fail('invalid-decision');
   resolved.set(d.issueId,d);
  }
  const outputRoots=[],expense=[],personal=[],allocations=[];
  function build(n,root){
   if(n.archived)return 0;
   let amount;
   if(n.leaf)amount=n.savedMinor;
   else amount=sum(n.children.map(c=>build(c,root)));
   if(n.id!==root.id&&amount>0)allocations.push([n.id,amount]);
   return amount;
  }
  for(const root of roots){
   if(root.archived)continue;
   const amount=build(root,root);
   outputRoots.push({id:root.id,group:root.group,name:root.name,amountMinor:amount});
   (root.group==='Expense'?expense:personal).push(amount);
  }
  const expenseMinor=sum(expense),personalMinor=sum(personal),monthlyMinor=sum([expenseMinor,personalMinor]);
  if(monthlyMinor!==rollup.monthlyMinor)return fail('rollup-mismatch');
  const outstanding=[...issues.values()].filter(x=>!resolved.has(x.issueId));
  const status=outstanding.some(x=>x.hard)?'mapping-review-required':outstanding.length?'confirmation-required':'preview-ready';
  return {status,writeEnabled:false,binding:{owner:projection.owner,month:projection.month,currency:projection.currency,token:budget.budget_write_token,categoryRevision:projection.revision,revision:budget.m004_child_budget?.revision??0},before:{expenseMinor:oldExpense,personalMinor:oldPersonal,monthlyMinor:sum([oldExpense,oldPersonal])},after:{expenseMinor,personalMinor,monthlyMinor},issues:[...issues.values()],outstanding,roots:outputRoots,allocations:Object.fromEntries(allocations),preservedSnapshot:JSON.parse(JSON.stringify({monthly_amount:budget.monthly_amount,category_budgets:budget.category_budgets,personal_category_budgets:budget.personal_category_budgets,m004_child_budget:budget.m004_child_budget})),requiresServerValidation:true};
 }catch(e){return fail(e.message||'invalid-input')}
}

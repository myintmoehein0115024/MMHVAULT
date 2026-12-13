/* R67: verified saved category-map summary, including hidden archive amounts once. No writes. Group-level FX preview, not a persisted currency conversion. */
export function savedBudgetTotalsR67({projection,budget,rollup}={}){
 const fail=()=>null;
 try{
  const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
  const valid=n=>Number.isSafeInteger(n)&&n>=0;
  const minor=x=>{if(typeof x==='string'&&x.trim()!=='')x=Number(x);const n=Math.round(x*100);if(typeof x!=='number'||!Number.isFinite(x)||!valid(n)||Math.abs(n/100-x)>1e-8)throw Error('invalid amount');return n};
  const sum=xs=>xs.reduce((a,b)=>{const n=a+b;if(!valid(n))throw Error('overflow');return n},0);
  if(!projection||!budget||projection.owner!==budget.user_id||projection.month+'-01'!==budget.budget_month||projection.currency!==budget.currency||budget.budget_expected_token!==null||!['legacy','leaf-rollup-v1'].includes(budget.budget_rollup_mode)||rollup?.status!=='review-required'||rollup.writeEnabled!==false||!Array.isArray(rollup.review)||!rollup.review.some(x=>['archived-category','archived-allocation'].includes(x?.kind))||rollup.review.some(x=>['unmapped-category','unmapped-or-ambiguous-category'].includes(x?.kind))||!Array.isArray(rollup.groups)||rollup.groups.length!==2)return fail();
  const groups=['Expense','Personal'].map(group=>{
   const g=rollup.groups.filter(x=>x.group===group),map=group==='Expense'?budget.category_budgets:budget.personal_category_budgets;
   if(g.length!==1||!obj(map)||!Array.isArray(g[0].rows))throw Error('invalid group');
   const roots=new Map();for(const n of g[0].rows){if(typeof n.name!=='string'||roots.has(n.name)||typeof n.archived!=='boolean'||!valid(n.savedMinor))throw Error('invalid root');roots.set(n.name,n)}
   const values=Object.entries(map).map(([name,value])=>{const amount=minor(value);if(amount>0&&(!roots.has(name)||roots.get(name).savedMinor!==amount))throw Error('unverified root');return amount});
   return {group,amountMinor:sum(values)};
  });
  if(groups[0].amountMinor!==minor(budget.monthly_amount))return fail();
  return {status:'saved-summary',writeEnabled:false,currency:projection.currency,groups,monthlyMinor:sum(groups.map(g=>g.amountMinor))};
 }catch{return fail()}
}
export function previewSavedTotalsR67({summary,target,codes,sourceRate,targetRate}={}){
 if(summary?.status!=='saved-summary'||summary.writeEnabled!==false||!Array.isArray(codes)||!codes.includes(summary.currency)||!codes.includes(target)||target===summary.currency||![sourceRate,targetRate].every(n=>typeof n==='number'&&Number.isFinite(n)&&n>0))return null;
 const factor=targetRate/sourceRate;
 if(!Number.isFinite(factor)||factor<=0)return null;
 const groups=summary.groups.map(g=>({group:g.group,beforeMinor:g.amountMinor,afterMinor:Math.round(g.amountMinor*factor)}));
 const beforeMinor=groups.reduce((a,g)=>a+g.beforeMinor,0),afterMinor=groups.reduce((a,g)=>a+g.afterMinor,0);
 if(beforeMinor!==summary.monthlyMinor||![beforeMinor,afterMinor,...groups.flatMap(g=>[g.beforeMinor,g.afterMinor])].every(n=>Number.isSafeInteger(n)&&n>=0)||groups.some(g=>g.beforeMinor>0&&g.afterMinor===0))return null;
 return {status:'saved-summary-preview',writeEnabled:false,groups,beforeMinor,afterMinor};
}

/* R60 isolated currency preview: leaf-first rounding; never writes or changes saved currency. */
export function previewBudgetCurrencyR60({rollup,source,target,codes,sourceRate,targetRate}={}){
 const fail=reason=>({status:'unavailable',reason,writeEnabled:false});
 try{
  if(!Array.isArray(codes)||!codes.includes(source)||!codes.includes(target)||source===target)return fail('invalid currency');
  if(!rollup||rollup.status!=='preview-ready'||rollup.writeEnabled!==false||!Array.isArray(rollup.review)||rollup.review.length||!Array.isArray(rollup.groups)||rollup.groups.length!==2||!['Expense','Personal'].every(g=>rollup.groups.filter(x=>x.group===g).length===1))return fail('mapping review required');
  if(![sourceRate,targetRate].every(n=>typeof n==='number'&&Number.isFinite(n)&&n>0))return fail('rate unavailable');
  const factor=targetRate/sourceRate;if(!Number.isFinite(factor)||factor<=0)return fail('invalid rate');
  const valid=n=>Number.isSafeInteger(n)&&n>=0;
  const sum=xs=>xs.reduce((a,b)=>{const n=a+b;if(!valid(n))throw Error('amount overflow');return n},0);
  const seen=new Set();
  const visit=(n,depth=0)=>{
   if(depth>64||seen.size>=2200||!n||typeof n.id!=='string'||seen.has(n.id)||typeof n.archived!=='boolean'||!valid(n.amountMinor)||!Array.isArray(n.children))throw Error('invalid node');seen.add(n.id);
   const children=n.children.map(c=>visit(c,depth+1));if(n.archived){if(n.amountMinor||children.some(c=>c.beforeMinor||c.afterMinor))throw Error('archive unresolved');return {id:n.id,beforeMinor:0,afterMinor:0,children};}
   if(children.length&&sum(children.map(c=>c.beforeMinor))!==n.amountMinor)throw Error('parent total mismatch');
   if(!children.length&&n.editable!==true)throw Error('leaf not editable');
   const afterMinor=children.length?sum(children.map(c=>c.afterMinor)):Math.round(n.amountMinor*factor);
   if(!valid(afterMinor)||n.amountMinor>0&&afterMinor===0)throw Error('converted amount invalid');
   return {id:n.id,beforeMinor:n.amountMinor,afterMinor,children};
  };
  const groups=rollup.groups.map(g=>{if(!Array.isArray(g.rows)||!valid(g.amountMinor))throw Error('invalid group');const rows=g.rows.map(n=>visit(n));const beforeMinor=sum(rows.map(n=>n.beforeMinor));if(beforeMinor!==g.amountMinor)throw Error('group total mismatch');return {group:g.group,rows,beforeMinor,afterMinor:sum(rows.map(n=>n.afterMinor))}});
  const beforeMinor=sum(groups.map(g=>g.beforeMinor)),afterMinor=sum(groups.map(g=>g.afterMinor));if(beforeMinor!==rollup.monthlyMinor)throw Error('monthly mismatch');
  return {status:'preview-ready',writeEnabled:false,source,target,sourceRate,targetRate,beforeMinor,afterMinor,groups};
 }catch(e){return fail(e.message||'invalid preview')}
}

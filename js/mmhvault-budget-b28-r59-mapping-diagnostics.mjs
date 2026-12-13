/* R59: read-only archived/unmapped diagnostics. No data writes, RPC or account access. */
export function budgetMappingIssuesR59(rollup){
 if(!rollup||!['preview-ready','review-required'].includes(rollup.status)||!Array.isArray(rollup.groups)||!Array.isArray(rollup.review))return null;
 const kinds=new Set(['archived-allocation','archived-category','unmapped-category','unmapped-or-ambiguous-category']),names=new Map();
 function walk(n,group,parent=[],depth=0){
  if(depth>64||!n||typeof n.id!=='string'||typeof n.name!=='string'||names.has(n.id)||!Array.isArray(n.children))throw Error('invalid hierarchy');
  const path=[...parent,n.name];names.set(n.id,{group,path});for(const child of n.children)walk(child,group,path,depth+1);
 }
 try{
  for(const g of rollup.groups){if(!['Expense','Personal'].includes(g.group)||!Array.isArray(g.rows))return null;for(const n of g.rows)walk(n,g.group)}
  const result=[],seen=new Set();
  for(const x of rollup.review){
   if(!kinds.has(x?.kind))continue;
   if(typeof x.id!=='string'||!Number.isSafeInteger(x.savedMinor)||x.savedMinor<0||!Number.isSafeInteger(x.childMinor)||x.childMinor<0)return null;
   const k=JSON.stringify([x.kind,x.id]);if(seen.has(k))return null;seen.add(k);
   let item=names.get(x.id);
   if(!item){const id=JSON.parse(x.id);if(!Array.isArray(id)||id.length!==2||!['Expense','Personal'].includes(id[0])||typeof id[1]!=='string'||!id[1])return null;item={group:id[0],path:[id[1]]}}
   result.push({kind:x.kind,group:item.group,path:item.path.join(' / '),savedMinor:x.savedMinor,childMinor:x.childMinor});
  }
  return result;
 }catch{return null}
}

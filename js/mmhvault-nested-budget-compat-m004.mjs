/* Isolated read-only compatibility and daily projection candidate. No persistence or production import. */
export function reconcileChildBudget({previousModel,nextModel,raw,expectedRevision,confirm=false,previousContext,nextContext}={}){
 // Caller must supply trusted model contexts, not client-authored projection.
 try{
  if(!previousModel?.read||!nextModel?.read||!nextModel?.empty||!previousContext||!nextContext)return {status:"unavailable"};
  const old=previousModel.read(raw),next=nextModel.empty();
  if(old.revision!==expectedRevision||old.revision===Number.MAX_SAFE_INTEGER)return {status:"revision-conflict"};
  if(old.owner!==next.owner||old.month!==next.month)return {status:"scope-conflict"};
  if(old.currency!==next.currency)return {status:"currency-review"};
  if(next.categoryRevision<old.categoryRevision)return {status:"stale-category"};
  const pathMap=(ctx)=>{
   const map=new Map();
   for(const group of ctx.groups)for(const row of group.rows)for(const root of row.roots){
    const rk=JSON.stringify([root.ids.type,root.ids.transaction,root.ids.category]);
    function walk(n,parents){const key=JSON.stringify([rk,n.id]);if(map.has(key))throw Error("duplicate");map.set(key,{group:group.group,parents,archived:n.archived||root.archived});for(const c of n.children)walk(c,[...parents,n.id])}
    for(const c of root.children)walk(c,[]);
   }return map;
  };
  if(previousContext.owner!==old.owner||nextContext.owner!==next.owner||previousContext.month!==old.month||nextContext.month!==next.month||previousContext.revision!==old.categoryRevision||nextContext.revision!==next.categoryRevision)return {status:"scope-conflict"};
  const before=pathMap(previousContext),after=pathMap(nextContext);
  const conflicts=[];
  for(const e of old.entries){
   const rk=JSON.stringify([e.ids.type,e.ids.transaction,e.ids.category]),k=JSON.stringify([rk,e.nodeId]),a=before.get(k),b=after.get(k);
   if(!a||!b||a.group!==b.group||JSON.stringify(a.parents)!==JSON.stringify(b.parents))conflicts.push({ids:e.ids,nodeId:e.nodeId,reason:"path-changed"});
  }
  if(conflicts.length)return {status:"review-required",conflicts};
  const candidate={...next,revision:old.revision+1,entries:old.entries};
  let plan;try{plan=nextModel.read(candidate)}catch{return {status:"review-required",reason:"allocation-or-parent-limit-conflict"}}
  if(old.parentToken===next.parentToken&&old.categoryRevision===next.categoryRevision)return {status:"unchanged",plan:old};
  if(!confirm)return {status:"confirmation-required",fromRevision:old.revision,toCategoryRevision:next.categoryRevision,parentChanged:old.parentToken!==next.parentToken};
  return {status:"ready",plan};
 }catch{return {status:"unavailable"}}
}
export function nestedDailyBudget({view,today,todayProjection}={}){
 const date=d=>typeof d==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+"T00:00:00Z"))&&new Date(d+"T00:00:00Z").toISOString().slice(0,10)===d;
 const finite=n=>typeof n==="number"&&Number.isFinite(n)&&n>=0;
 const key=ids=>JSON.stringify([ids.type,ids.transaction,ids.category]);
 try{
  if(!date(today)||view?.month!==today.slice(0,7)||view.childBudgetStatus!=="ready"||!todayProjection||todayProjection.owner!==view.owner||todayProjection.month!==view.month||todayProjection.currency!==view.currency||todayProjection.revision!==view.revision||todayProjection.day!==today||todayProjection.complete!==true)return null;
  const days=new Date(Date.UTC(+today.slice(0,4),+today.slice(5,7),0)).getUTCDate();
  const roots=new Map();
  for(const g of todayProjection.groups)for(const row of g.rows)for(const r of row.roots){
   const k=key(r.ids);if(roots.has(k))return null;
   const nodes=new Map();
   const walk=(n,parent)=>{if(nodes.has(n.id)||!finite(n.spent))throw Error("bad today");nodes.set(n.id,{spent:n.spent,parent});for(const c of n.children)walk(c,n.id)};
   for(const n of r.children)walk(n,null);roots.set(k,{nodes,group:g.group});
  }
  const rows=[],seen=new Set();
  for(const g of view.groups)for(const row of g.rows)for(const r of row.roots){
   const k=key(r.ids),source=roots.get(k);if(seen.has(k)||!source||source.group!==g.group)return null;seen.add(k);
   const walk=(n,parent,labels)=>{
    const record=source.nodes.get(n.id);
    if(!record||record.parent!==parent||!finite(n.spent)||record.spent>n.spent+Math.max(1e-8,n.spent*1e-12))throw Error("unreconciled daily");
    const path=[...labels,n.name];
    if(n.planned!==null){
     if(!finite(n.planned))throw Error("bad plan");
     const limit=n.planned/days,spent=record.spent,remaining=limit-spent;
     rows.push({ids:r.ids,nodeId:n.id,group:g.group,path,monthly:n.planned,limit,spent,remaining,over:spent-limit>Math.max(1e-8,Math.max(limit,spent)*1e-12),archived:n.archived});
    }
    for(const c of n.children)walk(c,n.id,path);
   };
   for(const n of r.children)walk(n,null,[row.name]);
  }
  return {owner:view.owner,date:today,currency:view.currency,days,complete:true,rows,nonAdditive:true};
 }catch{return null}
}

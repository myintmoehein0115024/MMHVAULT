/* M004 R9 isolated deletion client candidate. NOT imported in APP.
 * Default closed. Eligibility only controls presentation; the database trigger
 * must authorize the actual write using current references, not historical usage.
 * The draft builder deliberately bypasses no generic identity protections:
 * future integration must use a dedicated delete branch, revalidate the result
 * with readM004Column, then reuse existing timestamp/revision CAS and exact readback.
 * Never feed arbitrary client-supplied candidate patches to this branch.
 */
export function buildUnusedLeafDraft({owner,current,ids,nodeId,expectedRevision,expectedStamp}={}){
 const fail=m=>{throw Error(m)};
 const isId=x=>typeof x==='string'&&x.length>0&&x.length<=180&&x.trim()===x;
 const sameRoot=(a,b)=>a&&b&&['type','transaction','category'].every(k=>isId(a[k])&&a[k]===b[k]);
 if(!isId(owner)||!isId(nodeId)||current?.nested?.owner!==owner||current.bootstrap||!current.exists||current.stamp!==expectedStamp||typeof expectedStamp!=='string'||!Number.isSafeInteger(expectedRevision)||expectedRevision<1||expectedRevision>=Number.MAX_SAFE_INTEGER||current.nested.revision!==expectedRevision)fail('Configuration changed');
 if(!Array.isArray(current.nested.roots)||!Array.isArray(current.nested.links)||current.nested.links.length)fail('Unverified history');
 const roots=current.nested.roots.filter(r=>sameRoot(r.ids,ids));
 if(roots.length!==1||roots[0].tree?.owner!==owner||!Array.isArray(roots[0].tree.nodes))fail('Invalid root');
 const nodes=roots[0].tree.nodes;
 if(nodes.filter(n=>n.id===nodeId&&n.owner===owner).length!==1||nodes.filter(n=>n.id===nodeId).length!==1)fail('Unknown category');
 if(nodes.some(n=>n.parent===nodeId))fail('Category has children');
 const next=JSON.parse(JSON.stringify(current.nested));
 const root=next.roots.find(r=>sameRoot(r.ids,ids));
 root.tree.nodes=root.tree.nodes.filter(n=>n.id!==nodeId);
 next.revision++;
 return next;
}

export function createM004DeleteEligibilityReader({enabled=false,db,scope,view}={}){
 const closed=()=>({status:'closed'});
 if(enabled!==true)return Object.freeze({read:async()=>closed()});
 if(typeof db?.rpc!=='function'||typeof scope!=='function'||typeof view!=='function')throw Error('Eligibility reader unavailable');
 const sameRoot=(a,b)=>a&&b&&['type','transaction','category'].every(k=>typeof a[k]==='string'&&a[k]&&a[k]===b[k]);
 const context=ids=>{
  const s=scope(),v=view(),snap=v?.snapshot;
  if(!s?.ready||s.conflict||!s.owner||s.owner!==s.configOwner||!Number.isSafeInteger(s.generation)||!v?.editable||v.busy||v.pending||!Number.isSafeInteger(snap?.ticket)||!Number.isSafeInteger(snap.revision)||snap.revision<1||typeof snap.stamp!=='string'||!Array.isArray(snap.roots))return null;
  const roots=snap.roots.filter(r=>sameRoot(r.ids,ids));
  if(roots.length!==1||!Array.isArray(roots[0].nodes))return null;
  return {owner:s.owner,generation:s.generation,ticket:snap.ticket,revision:snap.revision,stamp:snap.stamp,ids:{...roots[0].ids},nodes:roots[0].nodes.map(n=>({id:n.id,parent:n.parent}))};
 };
 const current=(a,b)=>a&&b&&a.owner===b.owner&&a.generation===b.generation&&a.ticket===b.ticket&&a.revision===b.revision&&a.stamp===b.stamp&&sameRoot(a.ids,b.ids);
 let busy=false;
 async function read(ids){
  if(busy)return {status:'busy'};
  let a;try{a=context(ids)}catch{}if(!a)return {status:'unavailable'};
  busy=true;
  try{
   const result=await db.rpc('m004_r9_delete_eligible',{p_revision:a.revision,p_root_ids:a.ids});
   const b=context(a.ids);
   if(!current(a,b))return {status:'stale'};
   if(result?.error)return {status:'unavailable'};
   const data=result?.data;
   if(data?.status==='configuration-changed')return {status:'conflict'};
   if(data?.status!=='ready'||data.owner!==a.owner||data.revision!==a.revision||!sameRoot(data.ids,a.ids)||!Array.isArray(data.eligible)||data.eligible.length>2000||new Set(data.eligible).size!==data.eligible.length)return {status:'unavailable'};
   if(data.eligible.some(id=>typeof id!=='string'||a.nodes.filter(n=>n.id===id).length!==1||a.nodes.some(n=>n.parent===id)))return {status:'unavailable'};
   return {status:'ready',owner:a.owner,generation:a.generation,ticket:a.ticket,revision:a.revision,stamp:a.stamp,ids:a.ids,eligible:[...data.eligible]};
  }catch{return {status:'unavailable'}}finally{busy=false}
 }
 return Object.freeze({read});
}

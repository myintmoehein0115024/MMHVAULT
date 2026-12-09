/* Default-closed preview read port. Injected trusted transport only; no endpoint or production import. */
export function createChildBudgetReadPort({enabled=false,project,runtimeProject,scope,readSnapshot,wire}={}){
 const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
 const rev=x=>Number.isSafeInteger(x)&&x>=0;
 const obj=x=>x&&typeof x==="object"&&!Array.isArray(x);
 const clone=x=>JSON.parse(JSON.stringify(x));
 const exact=(x,k)=>obj(x)&&Object.keys(x).length===k.length&&k.every(a=>Object.hasOwn(x,a));
 const canonical=x=>Array.isArray(x)?x.map(canonical):obj(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
 const same=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
 let epoch=0,key=null,view=null,busy=false,floor=0,highest=null,sourceBinding=null;
 const clear=()=>{epoch++;key=null;view=null;busy=false;floor=0;highest=null;sourceBinding=null};
 function current(){
  if(enabled!==true||typeof project!=="string"||!/^[a-z]{20}$/.test(project)||project!==runtimeProject||typeof scope!=="function"||typeof readSnapshot!=="function"||!wire)return null;
  try{
   const s=scope(),c=wire.context();
   if(s?.isolatedPreview!==true||s.project!==project||s.aal!=="aal2"||!uuid(s.userId)||!uuid(s.sessionId)||c.owner!==s.userId||c.month!==s.month||!uuid(c.parentToken)||!rev(c.categoryRevision)||!obj(c.catalog)||!obj(c.caps))return null;
   return {s,c,key:JSON.stringify([s.userId,s.sessionId,c.month,c.currency,c.parentToken,c.categoryRevision])};
  }catch{return null}
 }
 function sync(){
  const now=current();
  if(!now){if(key!==null)clear();return null}
  if(now.key!==key){clear();key=now.key;sourceBinding=canonical({catalog:now.c.catalog,caps:now.c.caps})}
  if(!same(sourceBinding,{catalog:now.c.catalog,caps:now.c.caps})){epoch++;view=null;busy=false;return null}
  return now;
 }
 async function refresh(){
  const now=sync();if(!now)return {status:"closed"};
  if(busy)return {status:"busy"};
  busy=true;view=null;const generation=epoch;
  const valid=()=>{const next=sync();return next&&generation===epoch&&next.key===now.key&&same(next.c.catalog,now.c.catalog)&&same(next.c.caps,now.c.caps)};
  try{
   // readSnapshot must be a trusted single-snapshot server read; never a
   // sequence of unauthenticated/cache reads. No endpoint is implemented here.
   const r=await readSnapshot({month:now.c.month});
   if(!valid())return {status:"context-changed"};
   if(!exact(r,["version","project","subject","session","month","source","workspace"])||r.version!==1||r.project!==project||r.subject!==now.s.userId||r.session!==now.s.sessionId||r.month!==now.c.month)return {status:"unverified"};
   const a=r.source,w=r.workspace,c=now.c;
   if(!exact(a,["parentToken","categoryRevision","currency","catalog","caps"])||!uuid(a.parentToken)||!rev(a.categoryRevision)||!obj(a.catalog)||!obj(a.caps))return {status:"unverified"};
   if(a.parentToken!==c.parentToken||a.categoryRevision!==c.categoryRevision||a.currency!==c.currency)return {status:"reload-required"};
   if(!same(a.catalog,c.catalog)||!same(a.caps,c.caps))return {status:"integrity-conflict"};
   if(!obj(w)||w.user_id!==c.owner||w.month!==c.month+"-01"||!rev(w.revision)||!obj(w.allocations))return {status:"unverified"};
   if(w.revision<floor)return {status:"stale"};
   if(w.parent_token!==a.parentToken||w.category_revision!==a.categoryRevision||w.currency!==a.currency)return {status:"rebase-required"};
   const decoded=wire.decode(w);
   if(decoded.status!=="ok")return {status:decoded.status==="rebase-required"?"rebase-required":"unverified"};
   const fingerprint=canonical(decoded.plan);
   if(highest&&w.revision===floor&&!same(highest,fingerprint))return {status:"integrity-conflict"};
   const nextView=wire.view(decoded.plan);
   if(!valid())return {status:"context-changed"};
   floor=w.revision;highest=fingerprint;view=clone(nextView);
   return {status:"ready",revision:floor,view:clone(view)};
  }catch{return valid()?{status:"unavailable"}:{status:"context-changed"}}
  finally{if(epoch===generation)busy=false}
 }
 return Object.freeze({refresh,view:()=>sync()&&view?clone(view):null,reset:clear});
}

/* Manage-only candidate. Default disabled, not mounted in app.html.
 * Uses existing column transport; never writes financial records or retries a save.
 * A view is valid only for the current owner + session generation. */
import {readM004Column} from './mmhvault-nested-config-column-m004.mjs?v=m004-r2-compat';
import {pathFor} from './mmhvault-v11-manage-hierarchy-model.mjs?v=0.16.2';
const copy=x=>JSON.parse(JSON.stringify(x));
const fail=()=>{throw Error('M004 Manage unavailable')};
const key=x=>JSON.stringify([x.type,x.transaction,x.category]);
export function createM004ManagePort({enabled=false,transport,scope}={}){
 if(enabled!==true)return Object.freeze({enabled:false});
 if(transport?.enabled!==true||typeof scope!=='function'||!['load','manage','recover','acceptCurrent','hasPending'].every(k=>typeof transport[k]==='function'))fail();
 let identity=null,current=null,review=null,status='unloaded',busy=false,epoch=0,ticket=0,reason='';
 function sync(){
  const s=scope();
  const next=s?.ready&&!s.conflict&&typeof s.owner==='string'&&s.owner&&s.configOwner===s.owner&&Number.isSafeInteger(s.generation)&&s.generation>=0?{owner:s.owner,generation:s.generation,legacyHistory:s.legacyHistory===true}:null;
  if(!next||!identity||next.owner!==identity.owner||next.generation!==identity.generation||next.legacyHistory!==identity.legacyHistory){
   current=null;review=null;reason='';identity=next;epoch++;ticket++;
   status=next?(transport.hasPending()?'pending':'unloaded'):'unavailable';
  }
  return next;
 }
 function guard(s,e){const n=sync();if(!n||n.owner!==s.owner||n.generation!==s.generation||epoch!==e)fail()}
 function roots(c,owner){
  return c.graph.categories.flatMap(n=>{
   const t=c.graph.transactions.find(q=>q.id===n.parentId),p=c.graph.types.find(q=>q.id===t?.parentId);
   if(!t||!p||n.archived||t.archived||p.archived)return [];
   const ids={type:p.id,transaction:t.id,category:n.id};
   try{pathFor(c.graph,owner,ids.type,ids.transaction,ids.category);return [{ids,label:[p.label,t.label,n.label].join(' / '),typeLabel:p.label,groupLabel:t.label,categoryLabel:n.label,nodes:copy(c.nested.roots.find(q=>key(q.ids)===key(ids))?.tree.nodes||[])}]}catch{return []}
  });
 }
 function view(){
  const s=sync();const c=review||current;
  const pending=!!s&&transport.hasPending();
  return {identityEpoch:epoch,viewTicket:ticket,status,busy,pending,reason,editable:!!s&&!busy&&!pending&&!!current&&['ready','verified','reconciled'].includes(status),snapshot:c?{ticket,stamp:c.stamp,revision:c.nested.revision,roots:roots(c,s.owner)}:null};
 }
 async function run(fn){
  const s=sync();if(!s||busy)fail();const e=epoch;busy=true;ticket++;
  try{await fn(s,e)}catch(error){
   try{guard(s,e);current=null;review=null;reason=({'MFA required':'mfa-required','Authenticated owner mismatch':'session-mismatch','Configuration row unavailable':'configuration-missing','Cloud configuration request failed':'configuration-request','Verified Manage hierarchy required':'hierarchy-missing','Unsafe or invalid hierarchy configuration':'hierarchy-invalid','Unverified configuration row or column unavailable':'configuration-invalid','Ambiguous legacy extension':'hierarchy-conflict','Configuration owner mismatch':'session-mismatch'})[error?.message]||'configuration-unverified';status=transport.hasPending()?'pending':'unavailable'}catch{}
  }finally{busy=false}
  return view();
 }
 function put(row,s,e,next){guard(s,e);current=readM004Column(row,s.owner,{legacyHistory:s.legacyHistory});review=null;reason='';status=next}
 async function refresh(){return run(async(s,e)=>{
  if(transport.hasPending()){current=null;review=null;status='pending';return}
  const row=await transport.load();put(row,s,e,'ready')
 })}
 async function change({ids,action,expectedStamp,expectedRevision,expectedTicket}={}){
  if(action?.kind==='delete'&&transport.deleteEnabled!==true)fail();
  const v=view();if(!v.editable||expectedTicket!==v.snapshot.ticket||expectedStamp!==v.snapshot.stamp||expectedRevision!==v.snapshot.revision||!ids||!v.snapshot.roots.some(r=>key(r.ids)===key(ids)))fail();
  // Capture the requested action before any asynchronous work.
  const request=copy({ids,action,expectedStamp,expectedRevision});
  return run(async(s,e)=>{
   const result=await transport.manage(request);guard(s,e);
   if(result?.status==='verified'){put(result.row,s,e,'verified');return}
   current=null;review=null;reason='';status=result?.status==='conflict'?'conflict':transport.hasPending()?'pending':'unavailable';
  })
 }
 async function recover(){return run(async(s,e)=>{
  if(!transport.hasPending())fail();
  const result=await transport.recover();guard(s,e);
  if(result?.status==='verified'){put(result.row,s,e,'verified');return}
  current=null;review=null;reason='';
  if(result?.status==='review-required'){review=readM004Column(result.row,s.owner,{legacyHistory:s.legacyHistory});reason=result.reason;status='review-required'}
  else status='pending';
 })}
 async function acceptReviewed({acknowledge=false,expectedStamp,expectedRevision,expectedTicket}={}){
  const v=view();if(acknowledge!==true||expectedTicket!==v.snapshot?.ticket||v.status!=='review-required'||!review||expectedStamp!==review.stamp||expectedRevision!==review.nested.revision)fail();
  return run(async(s,e)=>{
   const result=await transport.acceptCurrent({acknowledge,expectedStamp,expectedRevision});guard(s,e);
   if(result?.status==='reconciled'){put(result.row,s,e,'reconciled');return}
   current=null;review=null;reason='';status=transport.hasPending()?'pending':'unavailable';
  })
 }
 function financialConfig(){
  const v=view(),s=identity;
  if(!v.editable||!current||!s||current.nested.links.length!==0)return null;
  return {owner:s.owner,generation:s.generation,stamp:current.stamp,revision:current.nested.revision,graph:copy(current.graph),nested:copy(current.nested)};
 }
 return Object.freeze({enabled:true,deleteEnabled:transport.deleteEnabled===true,view,refresh,change,recover,acceptReviewed,financialConfig});
}

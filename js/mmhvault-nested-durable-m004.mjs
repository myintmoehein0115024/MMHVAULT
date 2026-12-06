/* M004 independent storage/recovery contract, no real transport.
 * Legacy graph is read-only evidence, never overwritten from this module.
 * Trusted server must enforce the same checks under a transaction lock.
 */
import {normalizePersistedHierarchy,pathFor,storedLinkMatches,ledgerKind} from './mmhvault-v11-manage-hierarchy-model.mjs?v=0.16.2';
import {readNestedConfig,captureNestedIntent,changeNestedConfig} from './mmhvault-nested-persistence-m004.mjs';
import {exactTransactionId} from './mmhvault-nested-atomic-save-m004.mjs';
const fail=m=>{throw Error(m)},copy=x=>JSON.parse(JSON.stringify(x));
const stable=x=>Array.isArray(x)?'['+x.map(stable).join(',')+']':x&&typeof x==='object'?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k])).join(',')+'}':JSON.stringify(x);
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const key=x=>JSON.stringify([x.type,x.transaction,x.category]);
const same=(a,b)=>stable(a)===stable(b);
const isStamp=x=>typeof x==='string'&&x.length>0&&x.length<=80&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.test(x)&&Number.isFinite(Date.parse(x));
function graphSnapshot(owner,raw){
 if(!raw||raw.user_id!==owner||!isStamp(raw.updated_at))fail('Verified legacy configuration version required');
 const g=normalizePersistedHierarchy(raw.config?.txHierarchyV11,owner);if(!g)fail('Missing legacy graph');
 return {stamp:raw.updated_at,graph:g};
}
function rootInfo(g,ids){
 const t=g.types.find(x=>x.id===ids.type),x=g.transactions.find(x=>x.id===ids.transaction),c=g.categories.find(x=>x.id===ids.category),k=ledgerKind(x?.kindId);
 if(!t||!x||!c||!k||x.parentId!==t.id||c.parentId!==x.id||k.type!==t.ledgerType||k.categoryGroup!==c.ledgerGroup)fail('Root identity changed');
 return {ids:{...ids},canonical:{type:k.type,group:k.group,category:c.label},archived:!!(t.archived||x.archived||c.archived)};
}
export function captureRootProtection({owner,nested,legacy}){
 const c=readNestedConfig(nested,owner),{stamp,graph}=graphSnapshot(owner,legacy);
 const roots=c.roots.map(part=>rootInfo(graph,part.ids));
 for(const l of c.links){
  exactTransactionId(l.recordId);
  if(!storedLinkMatches(graph,owner,l.recordId,l.ids,l.canonical))fail('Historical legacy link unavailable');
 }
 return {version:1,owner,stamp,roots,links:c.links.map(l=>({recordId:l.recordId,ids:l.ids,canonical:l.canonical}))};
}
export function checkRootProtection({owner,nested,protection,legacy}){
 try{
  const c=readNestedConfig(nested,owner),{stamp,graph}=graphSnapshot(owner,legacy);
  if(protection?.version!==1||protection.owner!==owner||!isStamp(protection.stamp)||!Array.isArray(protection.roots)||!Array.isArray(protection.links)||protection.roots.length!==c.roots.length||protection.links.length!==c.links.length)fail('Invalid root protection');
  const roots=new Map(protection.roots.map(x=>[key(x.ids),x])),links=new Map(protection.links.map(x=>[x.recordId,x]));
  if(roots.size!==c.roots.length||links.size!==c.links.length)fail('Duplicate protection entry');
  const archived=[],issues=[];
  for(const part of c.roots){
   const old=roots.get(key(part.ids));if(!old||!same(old.ids,part.ids))fail('Unprotected root');
   try{const next=rootInfo(graph,part.ids);if(!same(old.canonical,next.canonical))issues.push({root:part.ids,reason:'root-canonical-changed'});else if(next.archived)archived.push(part.ids)}
   catch{issues.push({root:part.ids,reason:'root-unavailable'})}
  }
  for(const l of c.links){
   exactTransactionId(l.recordId);const expected=links.get(l.recordId);
   if(!expected||!same(expected,{recordId:l.recordId,ids:l.ids,canonical:l.canonical}))fail('Unprotected historical link');
   if(!storedLinkMatches(graph,owner,l.recordId,l.ids,l.canonical))issues.push({recordId:l.recordId,reason:'legacy-link-unavailable'});
  }
  return {status:issues.length?'conflict':'compatible',stamp,changed:stamp!==protection.stamp,archived,issues};
 }catch{return {status:'unverified',issues:[],archived:[]}}
}
// A durable journal row is written before a save command is dispatched.
// A missing receipt is NEVER interpreted as a failed insert. Only trusted
// server status can resolve a pending operation; caller never supplies tx ID.
export function prepareDurableIntent({owner,nested,legacy,protection,operationId,ids,path,expectedRevision,expectedLegacyStamp}){
 if(!token(owner)||!token(operationId)||!Number.isSafeInteger(expectedRevision)||expectedRevision<0)fail('Invalid intent');
 const c=readNestedConfig(nested,owner),{stamp,graph}=graphSnapshot(owner,legacy);
 const guard=checkRootProtection({owner,nested:c,protection,legacy});
 if(guard.status!=='compatible'||c.revision!==expectedRevision||stamp!==expectedLegacyStamp)fail('Configuration conflict');
 const captured=captureNestedIntent(c,owner,graph,ids,path);
 return {version:1,owner,operationId,legacyStamp:stamp,revision:c.revision,ids:captured.ids,canonical:captured.canonical,path:captured.path,status:'pending'};
}
function intentShape(row,owner){
 if(!row||row.version!==1||row.owner!==owner||!token(row.operationId)||!isStamp(row.legacyStamp)||!Number.isSafeInteger(row.revision)||row.revision<0||!row.ids||!['type','transaction','category'].every(k=>typeof row.ids[k]==='string'&&row.ids[k])||!row.canonical||!Array.isArray(row.path)||row.path.length>64||!row.path.every(n=>typeof n.id==='string'&&typeof n.name==='string')||!['pending','committed'].includes(row.status))fail('Invalid durable intent');
 if(row.status==='committed')exactTransactionId(row.recordId);
 else if(Object.hasOwn(row,'recordId'))fail('Unconfirmed intent cannot contain transaction ID');
 return copy(row);
}
// Pure persisted journal projection. Host must load rows by authenticated owner
// and atomically insert/compare on (owner, operationId); no localStorage fallback.
export function registerDurableIntent(rows,owner,intent){
 const checked=rows.map(x=>intentShape(x,owner)),next=intentShape(intent,owner);
 if(next.status!=='pending')fail('New intent must be pending');
 const old=checked.find(x=>x.operationId===next.operationId);
 if(old){const comparable={...old,status:'pending'};delete comparable.recordId;if(!same(comparable,next))fail('Operation collision');return {rows:checked,intent:old,created:false}}
 if(checked.some(x=>x.status==='pending'))fail('Resolve existing pending operation first');
 return {rows:[...checked,next],intent:next,created:true};
}
export function discoverPendingIntents(rows,owner){
 if(!token(owner)||!Array.isArray(rows))fail('Verified owner journal required');
 const out=rows.map(x=>intentShape(x,owner));if(new Set(out.map(x=>x.operationId)).size!==out.length)fail('Duplicate operation');
 return out.filter(x=>x.status==='pending');
}
// Trusted receipt readback only, with verified financial row and historical path
// supplied by server adapter. This validates the binding, not the amount.
export function confirmDurableIntent({rows,owner,operationId,receipt,confirmed}){
 if(!token(operationId))fail('Invalid operation ID');
 const out=rows.map(x=>intentShape(x,owner)),intent=out.find(x=>x.operationId===operationId);
 if(!intent)fail('Unknown operation');
 if(!receipt)return {status:'pending',rows:out};
 const id=exactTransactionId(receipt.recordId);
 if(receipt.owner!==owner||receipt.operationId!==operationId||receipt.revision<intent.revision||!Number.isSafeInteger(receipt.revision)||!same(receipt.ids,intent.ids)||!same(receipt.canonical,intent.canonical)||!same(receipt.path,intent.path)||confirmed?.owner!==owner||confirmed.operationId!==operationId||confirmed.row?.user_id!==owner||confirmed.row.id!==id||confirmed.row.type!==intent.canonical.type||confirmed.row.category!==intent.canonical.category||!same(confirmed.ids,intent.ids)||!same(confirmed.path,intent.path))fail('Receipt binding mismatch');
 if(intent.status==='committed'&&intent.recordId!==id)fail('Committed transaction cannot be rebound');
 if(out.some(x=>x.operationId!==operationId&&x.status==='committed'&&x.recordId===id))fail('Transaction already bound');
 return {status:'committed',rows:out.map(x=>x.operationId===operationId?{...x,status:'committed',recordId:id}:x),recordId:id};
}

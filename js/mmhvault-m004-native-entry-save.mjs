/* M004 native transaction-row storage candidate, unmounted.
 * Keep the existing native ledger payload unchanged. A single additional JSONB
 * field records the immutable classification selection and operation UUID in
 * the same INSERT. Requires separately reviewed database enforcement.
 * Never fall back to a second INSERT or infer success from an absent row.
 */
import {captureM004LedgerAssociation} from './mmhvault-nested-ledger-association-m004.mjs?v=m004-r2-compat';
import {exactTransactionId} from './mmhvault-nested-atomic-save-m004.mjs';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const stable=x=>JSON.stringify(x,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const clone=x=>JSON.parse(JSON.stringify(x));
const fail=()=>{throw Error('M004 transaction selection could not be verified')};
const fields=['user_id','tx_date','type','category','from_account','from_amount','to_account','to_amount','note'];
const validText=(x,n)=>typeof x==='string'&&x.length>0&&x.length<=n&&x.trim()===x;
const exactKeys=(x,keys)=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')===[...keys].sort().join(',');
function validEntry(v,owner){
 return exactKeys(v,['version','owner','operationId','revision','ids','canonical','path'])&&v.version===1&&uuid(owner)&&v.owner===owner&&uuid(v.operationId)&&Number.isSafeInteger(v.revision)&&v.revision>=0&&
 exactKeys(v.ids,['type','transaction','category'])&&Object.values(v.ids).every(x=>validText(x,180))&&
 exactKeys(v.canonical,['type','group','category'])&&['Income','Expense','Transfer'].includes(v.canonical.type)&&validText(v.canonical.group,100)&&validText(v.canonical.category,100)&&
 Array.isArray(v.path)&&v.path.length>=1&&v.path.length<=64&&new Set(v.path.map(n=>n?.id)).size===v.path.length&&v.path.every(n=>exactKeys(n,['id','name'])&&/^[A-Za-z0-9_-]{1,128}$/.test(n.id)&&validText(n.name,100));
}
export function prepareM004NativeEntry({enabled=false,owner,configRow,selection,operationId,nativeRow,nativeGroup,legacyHistory=false}={}){
 if(enabled!==true)return {status:'closed'};
 if(!uuid(owner)||!uuid(operationId)||!nativeRow||nativeRow.user_id!==owner||!exactKeys(nativeRow,fields))fail();
 const captured=captureM004LedgerAssociation({owner,row:configRow,selection,operationId,legacyHistory});
 const i=captured.intent;
 if(i.canonical.type!==nativeRow.type||i.canonical.category!==nativeRow.category||i.canonical.group!==nativeGroup)fail();
 // Empty subcategory selection continues through the existing ledger route.
 if(!i.path.length)return {status:'root-only'};
 const entry={version:1,owner,operationId,revision:i.revision,ids:i.ids,canonical:i.canonical,path:i.path};
 if(!validEntry(entry,owner))fail();
 return {status:'prepared',row:{...clone(nativeRow),m004_entry:clone(entry)},entry:clone(entry)};
}
export function readM004NativeEntry({owner,row}={}){
 try{
  if(!uuid(owner)||row?.user_id!==owner)return {status:'unverified'};
  if(row.m004_entry===null||row.m004_entry===undefined)return {status:'legacy'};
  const entry=row.m004_entry;
  if(!validEntry(entry,owner))return {status:'unverified'};
  const id=exactTransactionId(row.id);
  // Retain the saved historical path, but do not group a recategorized
  // financial row under an incompatible original classification.
  if(row.type!==entry.canonical.type||row.category!==entry.canonical.category)return {status:'historical-only',recordId:id,entry:clone(entry)};
  return {status:'verified-path',recordId:id,entry:clone(entry)};
 }catch{return {status:'unverified'}}
}
export function confirmM004NativeEntry({owner,prepared,row}={}){
 try{
  if(prepared?.status!=='prepared'||!validEntry(prepared.entry,owner))return {status:'unverified',repeatLedger:false};
  const v=readM004NativeEntry({owner,row});
  if(v.status!=='verified-path'||stable(v.entry)!==stable(prepared.entry))return {status:'unverified',repeatLedger:false};
  return {status:'confirmed',recordId:v.recordId,repeatLedger:false};
 }catch{return {status:'unverified',repeatLedger:false}}
}
// Caller must provide a real owner-scoped read of the operation UUID, using
// the ordinary authenticated client, with id returned as exact text.
// This helper NEVER inserts, updates or retries any transaction.
export async function recoverM004NativeEntry({owner,operationId,currentOwner,readByOperation}={}){
 const out=(status,more={})=>({status,...more,repeatLedger:false});
 if(!uuid(owner)||!uuid(operationId)||typeof currentOwner!=='function'||typeof readByOperation!=='function')return out('unverified');
 try{
  if(currentOwner()!==owner)return out('session-changed');
  const result=await readByOperation({owner,operationId});
  if(currentOwner()!==owner)return out('session-changed');
  if(result?.error)return out('unverified');
  if(result?.data===null)return out('outcome-unknown');
  const row=result?.data,v=readM004NativeEntry({owner,row});
  if(!['verified-path','historical-only'].includes(v.status)||v.entry.operationId!==operationId)return out('unverified');
  return out('ledger-confirmed',{recordId:v.recordId,pathStatus:v.status});
 }catch{return out('outcome-unknown')}
}

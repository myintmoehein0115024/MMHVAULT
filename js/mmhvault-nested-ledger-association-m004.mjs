/* Pure post-ledger association candidate, NOT an authorization boundary.
 * No network, native ledger submission, storage, auto-retry, or write execution.
 * Host must provide a trusted, operation-correlated native INSERT acknowledgement
 * and a fresh owner-scoped ledger/config readback. Current APP does not yet
 * expose that correlation contract. Keep unmounted until separately verified.
 */
import {readM004Column,prepareM004ColumnChange} from './mmhvault-nested-config-column-m004.mjs?v=m004-r2-compat';
import {captureNestedIntent,linkConfirmedNestedRecord} from './mmhvault-nested-persistence-m004.mjs';
import {storedLinkMatches} from './mmhvault-v11-manage-hierarchy-model.mjs?v=0.16.2';
import {exactTransactionId} from './mmhvault-nested-atomic-save-m004.mjs';
const token=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const stable=v=>JSON.stringify(v,(_k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
const same=(a,b)=>stable(a)===stable(b);
const fail=()=>{throw Error('M004 association cannot be verified')};
const matchCanonical=(value,c)=>value?.type===c.type&&value?.group===c.group&&value?.category===c.category;
export function captureM004LedgerAssociation({owner,row,selection,operationId,legacyHistory=false}={}){
 if(!token(operationId)||selection?.status!=='selection-only'||!Number.isSafeInteger(selection.ticket)||selection.ticket<0||!Array.isArray(selection.path))fail();
 const current=readM004Column(row,owner,{legacyHistory});
 if(current.stamp!==selection.stamp||current.nested.revision!==selection.revision)fail();
 const intent=captureNestedIntent(current.nested,owner,current.graph,selection.ids,selection.path.map(n=>n?.id));
 if(!same(intent.path,selection.path))fail();
 return {version:1,operationId,intent};
}
export function prepareM004LedgerAssociation({owner,captured,receipt,confirmedLedger,row}={}){
 // A successful original ledger insert is a separate operation. This routine
 // never suggests replaying it, regardless of the association outcome.
 const hold=(reason)=>({status:'association-unverified',reason,repeatLedger:false});
 try{
  const intent=captured?.intent;
  if(captured?.version!==1||!token(captured.operationId)||intent?.owner!==owner||receipt?.status!=='ledger-confirmed'||receipt.owner!==owner||receipt.operationId!==captured.operationId||!matchCanonical(receipt.values,intent.canonical))return hold('receipt');
  const id=exactTransactionId(receipt.recordId);
  // Require exact textual bigint from authoritative readback, never rounded JS number.
  if(confirmedLedger?.id!==id||confirmedLedger.user_id!==owner||!matchCanonical(confirmedLedger,intent.canonical))return hold('ledger-readback');
  const current=readM004Column(row,owner);
  if(!storedLinkMatches(current.graph,owner,id,intent.ids,intent.canonical))return hold('legacy-link');
  if(!Array.isArray(intent.path))return hold('intent');
  const expected={recordId:id,ids:intent.ids,canonical:intent.canonical,path:intent.path};
  const old=current.nested.links.find(l=>l.recordId===id);
  if(old)return same(old,expected)?{status:'already-associated',recordId:id,repeatLedger:false}:hold('existing-link');
  if(!intent.path.length)return {status:'root-only',recordId:id,repeatLedger:false};
  if(current.nested.revision!==intent.revision)return hold('nested-revision');
  const next=linkConfirmedNestedRecord(current.nested,owner,current.graph,intent,confirmedLedger);
  const prepared=prepareM004ColumnChange({owner,row,expectedStamp:current.stamp,expectedRevision:current.nested.revision,candidate:next});
  return {status:'metadata-candidate',recordId:id,repeatLedger:false,prepared};
 }catch{return hold('validation')}
}

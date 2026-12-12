/* M004 R9 path edit candidate. Unmounted; default closed.
 * Pure draft and exact readback only. No network, financial-field edits, new
 * operation UUID, retries, or production activation. The R9 server guard
 * and an atomic owner/id/old-entry CAS are prerequisites to integration.
 */
import {readM004NativeEntry} from './mmhvault-m004-native-entry-save.mjs?v=m004-r2-compat';
import {captureM004LedgerAssociation} from './mmhvault-nested-ledger-association-m004.mjs?v=m004-r2-compat';
const clone=x=>JSON.parse(JSON.stringify(x));
const stable=x=>JSON.stringify(x,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const same=(a,b)=>stable(a)===stable(b);
const out=(status,extra={})=>({status,...extra,repeatLedger:false});
export function prepareM004NativePathEdit({enabled=false,owner,displayedRow,currentRow,configRow,selection,legacyHistory=false}={}){
 if(enabled!==true)return out('closed');
 try{
  const shown=readM004NativeEntry({owner,row:displayedRow});
  const fresh=readM004NativeEntry({owner,row:currentRow});
  if(shown.status!=='verified-path'||fresh.status!=='verified-path')return out('unavailable');
  if(shown.recordId!==fresh.recordId||!same(shown.entry,fresh.entry))return out('conflict');
  const prior=fresh.entry;
  const captured=captureM004LedgerAssociation({owner,row:configRow,selection,operationId:prior.operationId,legacyHistory});
  const intent=captured.intent;
  if(intent.owner!==owner||!same(intent.ids,prior.ids)||!same(intent.canonical,prior.canonical))return out('root-change-refused');
  if(!Array.isArray(intent.path)||!intent.path.length||!Number.isSafeInteger(intent.revision)||intent.revision<prior.revision)return out('unavailable');
  if(same(intent.path.map(n=>n.id),prior.path.map(n=>n.id)))return out('unchanged');
  const next={...clone(prior),revision:intent.revision,path:clone(intent.path)};
  const checked=readM004NativeEntry({owner,row:{...currentRow,m004_entry:next}});
  if(checked.status!=='verified-path'||checked.recordId!==fresh.recordId)return out('unavailable');
  return out('prepared',{recordId:fresh.recordId,expected:{user_id:owner,id:fresh.recordId,m004_entry:clone(prior)},patch:{m004_entry:next}});
 }catch{return out('unavailable')}
}
export function confirmM004NativePathEdit({owner,prepared,row}={}){
 try{
  if(prepared?.status!=='prepared'||prepared.expected?.user_id!==owner||prepared.expected.id!==prepared.recordId)return out('unverified');
  const v=readM004NativeEntry({owner,row});
  if(v.status!=='verified-path'||v.recordId!==prepared.recordId||!same(v.entry,prepared.patch?.m004_entry))return out('unverified');
  return out('confirmed',{recordId:v.recordId});
 }catch{return out('unverified')}
}

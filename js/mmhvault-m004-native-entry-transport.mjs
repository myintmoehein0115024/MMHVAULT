/* M004 existing-client native entry transport, default closed, unmounted.
 * Server guard and owner RLS are prerequisites. No new authentication service.
 * One native insert, followed by owner/operation-scoped readback. No retry.
 * Unknown-outcome references survive reload in the same browser tab only.
 */
import {prepareM004NativeEntry,confirmM004NativeEntry,recoverM004NativeEntry} from './mmhvault-m004-native-entry-save.mjs?v=m004-r2-compat';
import {createM004EntryJournal} from './mmhvault-m004-entry-journal.mjs';
import {readM004Column} from './mmhvault-nested-config-column-m004.mjs?v=m004-r2-compat';
import {requireM004Assurance} from './mmhvault-m004-assurance.mjs?v=m004-r3-cloud';
const fields='id::text,user_id,type,category,m004_entry';
const cfgFields='user_id,config,updated_at,subcategories_m004';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const clone=x=>JSON.parse(JSON.stringify(x));
const result=(status,extra={})=>({status,...extra,repeatLedger:false});
export function createM004NativeEntryTransport({enabled=false,db,scope,storage,allowUnenrolled=false}={}){
 if(enabled!==true)return Object.freeze({enabled:false});
 if(typeof db?.from!=='function'||typeof db?.auth?.getUser!=='function'||typeof db?.auth?.mfa?.getAuthenticatorAssuranceLevel!=='function'||typeof scope!=='function')throw Error('Existing client required');
 const journal=createM004EntryJournal(storage);
 let busy=false;const pending=new Map(),used=new Map();
 function current(){
  const s=scope();
  if(!s?.ready||s.conflict||!uuid(s.owner)||s.owner!==s.configOwner||!Number.isSafeInteger(s.generation)||s.generation<0)throw Error('Owner unavailable');
  return {owner:s.owner,generation:s.generation,legacyHistory:s.legacyHistory===true};
 }
 function guard(s){const n=current();if(n.owner!==s.owner||n.generation!==s.generation||n.legacyHistory!==s.legacyHistory)throw Error('Session changed')}
 async function auth(s){
  guard(s);const u=await db.auth.getUser();guard(s);
  if(u?.error||u?.data?.user?.id!==s.owner)throw Error('Owner mismatch');
  await requireM004Assurance({db,owner:s.owner,guard:()=>guard(s),allowUnenrolled});
 }
 async function readByOperation(s,operationId){
  guard(s);const r=await db.from('transactions').select(fields).eq('user_id',s.owner).eq('m004_entry->>operationId',operationId).maybeSingle();guard(s);return r;
 }
 async function save({nativeRow,nativeGroup,selection,operationId}={}){
  if(busy)return result('busy');
  let s;try{s=current()}catch{return result('unavailable')}
  if(!uuid(operationId)||pending.has(s.owner)||used.get(s.owner)?.has(operationId))return result('review-required');
  try{if(journal.read(s.owner)!==null)return result('review-required')}catch{return result('unavailable')}
  if(used.size>=8&&!used.has(s.owner)|| (used.get(s.owner)?.size||0)>=2048)return result('review-required');
  busy=true;
  let dispatched=false;
  try{
   // Clone the exact form intent before awaiting the existing auth client.
   const req=clone({nativeRow,nativeGroup,selection,operationId});
   await auth(s);
   const cfg=await db.from('personal_configuration').select(cfgFields).eq('user_id',s.owner).maybeSingle();guard(s);
   if(cfg?.error||!cfg?.data)return result('unavailable');
   // A different device or the legacy config writer may have changed the
   // source since the selection was rendered. Reject before any ledger write.
   const fresh=readM004Column(cfg.data,s.owner,{legacyHistory:s.legacyHistory});
   if(fresh.stamp!==req.selection?.stamp||fresh.nested.revision!==req.selection?.revision)return result('configuration-changed');
   const prepared=prepareM004NativeEntry({enabled:true,owner:s.owner,configRow:cfg.data,...req,legacyHistory:s.legacyHistory});
   if(prepared.status==='root-only')return result('root-only',{legacyAllowed:true});
   if(prepared.status!=='prepared')return result('unavailable');
   await auth(s);
   journal.reserve(s.owner,operationId);
   const seen=used.get(s.owner)||new Set();seen.add(operationId);used.set(s.owner,seen);
   pending.set(s.owner,{operationId,prepared});dispatched=true;
   const inserted=await db.from('transactions').insert(prepared.row).select(fields).single();guard(s);
   if(inserted?.error||confirmM004NativeEntry({owner:s.owner,prepared,row:inserted?.data}).status!=='confirmed')return result('outcome-unknown',{operationId});
   const read=await readByOperation(s,operationId);await auth(s);
   const confirmed=confirmM004NativeEntry({owner:s.owner,prepared,row:read?.data});
   if(read?.error||confirmed.status!=='confirmed'||confirmed.recordId!==inserted.data.id)return result('outcome-unknown',{operationId});
   journal.clear(s.owner,operationId);
   pending.delete(s.owner);return result('confirmed',{recordId:confirmed.recordId,operationId});
  }catch{return dispatched?result('outcome-unknown',{operationId}):result('unavailable')}
  finally{busy=false}
 }
 async function recover(operationId){
  if(busy)return result('busy');
  let s;try{s=current()}catch{return result('unavailable')}
  if(!uuid(operationId))return result('unverified');
  const p=pending.get(s.owner);if(p&&p.operationId!==operationId)return result('review-required');
  try{if(journal.read(s.owner)!==operationId)return result('review-required')}catch{return result('unverified')}
  busy=true;
  try{
   await auth(s);
   const r=await recoverM004NativeEntry({owner:s.owner,operationId,currentOwner:()=>{try{guard(s);return s.owner}catch{return null}},readByOperation:async()=>{const v=await readByOperation(s,operationId);await auth(s);if(p&&v?.data&&!v.error&&confirmM004NativeEntry({owner:s.owner,prepared:p.prepared,row:v.data}).status!=='confirmed')return {error:true};return v}});
   guard(s);if(r.status==='ledger-confirmed'){journal.clear(s.owner,operationId);if(p)pending.delete(s.owner)}
   return r;
  }catch{return result('unverified')}finally{busy=false}
 }
 return Object.freeze({enabled:true,save,recover,pendingOperation(){try{const s=current();return pending.get(s.owner)?.operationId||journal.read(s.owner)}catch{return null}}});
}

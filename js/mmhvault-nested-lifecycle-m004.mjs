/* M004 synthetic transaction lifecycle contract. No live transport.
 * Native edits/deletes remain unchanged until actual integration is approved. */
import {exactTransactionId} from './mmhvault-nested-atomic-save-m004.mjs';
import {captureNestedIntent,readNestedConfig} from './mmhvault-nested-persistence-m004.mjs';
import {storedLinkMatches} from './mmhvault-v11-manage-hierarchy-model.mjs?v=0.16.2';
const fail=m=>{throw Error(m)},copy=x=>JSON.parse(JSON.stringify(x));
const stable=x=>Array.isArray(x)?'['+x.map(stable).join(',')+']':x&&typeof x==='object'?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k])).join(',')+'}':JSON.stringify(x);
const same=(a,b)=>stable(a)===stable(b);
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
export function exactHistoryId(v){return exactTransactionId(typeof v==='number'&&Number.isSafeInteger(v)&&v>0?String(v):v)}
export function findExactOwnerTransaction(rows,owner,id){
 const wanted=exactHistoryId(id);if(!token(owner)||!Array.isArray(rows))fail('Owner rows required');
 let found=null;const seen=new Set();
 for(const row of rows){
  if(row?.user_id!==owner)fail('Foreign or unverified transaction');
  const key=exactHistoryId(row.id);if(seen.has(key))fail('Duplicate transaction identity');seen.add(key);
  if(key===wanted)found={...row,id:key};
 }
 return found;
}
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.test(v)&&Number.isFinite(Date.parse(v));
const fields=['tx_date','type','category','from_account','from_amount','to_account','to_amount','note'];
function project(row,owner){
 if(row?.user_id!==owner||!stamp(row.updated_at)||!date(row.tx_date)||!['Income','Expense','Transfer'].includes(row.type)||typeof row.category!=='string'||!row.category)fail('Unverified transaction snapshot');
 for(const k of ['from_amount','to_amount'])if(typeof row[k]!=='string'||! /^-?(0|[1-9]\d{0,13})(\.\d{1,6})?$/.test(row[k]))fail('Exact amount snapshot required');
 for(const k of ['from_account','to_account','note'])if(row[k]!==null&&typeof row[k]!=='string')fail('Invalid transaction fields');
 return {id:exactHistoryId(row.id),user_id:owner,updated_at:row.updated_at,...Object.fromEntries(fields.map(k=>[k,row[k]]))};
}
function scopeOk(s){return s?.syntheticOnly===true&&s.ready===true&&s.aal==='aal2'&&token(s.owner)&&s.configOwner===s.owner&&s.ledgerOwner===s.owner&&!s.conflict}
export function prepareLifecycleMutation({scope,rows,graph,nested,id,expectedRow,operationId,kind,selection,changes,expectedRevision}){
 if(!scopeOk(scope)||!token(operationId)||!['edit','delete'].includes(kind))fail('Verified synthetic mutation scope required');
 const owner=scope.owner,found=findExactOwnerTransaction(rows,owner,id);if(!found)fail('Transaction unavailable');
 const current=project(found,owner),expected=project(expectedRow,owner),c=readNestedConfig(nested,owner);
 if(!same(current,expected)||expectedRevision!==c.revision)fail('Transaction or configuration conflict');
 const link=c.links.find(l=>l.recordId===current.id)||null;
 if(link&&(!storedLinkMatches(graph,owner,current.id,link.ids,link.canonical)||link.canonical.type!==current.type||link.canonical.category!==current.category))fail('Historical path unverified');
 const base={owner,operationId,kind,recordId:current.id,expectedRow:current,expectedRevision,priorLink:link?copy(link):null};
 if(kind==='delete'){
  if(changes!==undefined||selection!==undefined)fail('Delete does not accept edit fields');
  return {...base,status:'candidate',nextRow:null,nextLink:null,receiptAction:'cleanup-after-confirmation'};
 }
 if(!changes||Object.keys(changes).some(k=>!fields.includes(k)))fail('Invalid edit fields');
 // Editing ordinary fields only; special routes are preserved outside candidate.
 if(!['Income','Expense'].includes(current.type)||['Investment','Data Adjustment','Loan Out','Loan Repayment'].includes(current.category))return {...base,status:'unsupported'};
 const next=project({...current,...changes},owner);
 if(!['Income','Expense'].includes(next.type)||['Investment','Data Adjustment','Loan Out','Loan Repayment'].includes(next.category))return {...base,status:'unsupported'};
 let nextLink=link?copy(link):null;
 if(selection!==undefined){
  const chosen=captureNestedIntent(c,owner,graph,selection.ids,selection.path);
  if(chosen.canonical.type!==next.type||chosen.canonical.category!==next.category||!['Income','Expense','Personal'].includes(chosen.canonical.group))fail('Explicit selection mismatch');
  nextLink=chosen.path.length?{recordId:current.id,ids:chosen.ids,canonical:chosen.canonical,path:chosen.path}:null;
 }else if(next.type!==current.type||next.category!==current.category)fail('Explicit category selection required');
 return {...base,status:'candidate',nextRow:next,nextLink,receiptAction:'retain-unless-explicit-replace'};
}
// Minimal tombstone is a proposed deletion policy: no financial/path payload.
// A real API must enforce ownership, balance, locks, receipt CAS and atomically
// update V11 links, ledger and independent history. This is only a pure projection.
export function projectLifecycleConfirmation({plan,confirmed,currentOwner,configOwner}){
 if(plan?.status!=='candidate'||currentOwner!==plan.owner||configOwner!==plan.owner||confirmed?.owner!==plan.owner||confirmed.operationId!==plan.operationId||confirmed.kind!==plan.kind||confirmed.recordId!==plan.recordId||confirmed.previousVersion!==plan.expectedRow.updated_at||confirmed.revision!==plan.expectedRevision+1)return {status:'unverified',ledgerRetry:false};
 try{
  exactTransactionId(confirmed.recordId);
  if(plan.kind==='delete'){
   if(confirmed.deleted!==true||confirmed.row!==null||confirmed.link!==null||confirmed.ledgerAbsent!==true)return {status:'unverified',ledgerRetry:false};
   return {status:'deleted',recordId:plan.recordId,tombstone:{owner:plan.owner,recordId:plan.recordId,deleted:true},receiptCleanup:{bucket:'receipts',path:plan.owner+'/tx-'+plan.recordId},ledgerRetry:false};
  }
  const row=project(confirmed.row,plan.owner);
  if(row.updated_at===plan.expectedRow.updated_at||!same({...row,updated_at:plan.nextRow.updated_at},plan.nextRow)||!same(confirmed.link,plan.nextLink))return {status:'unverified',ledgerRetry:false};
  return {status:'edited',recordId:plan.recordId,row,link:confirmed.link?copy(confirmed.link):null,ledgerRetry:false};
 }catch{return {status:'unverified',ledgerRetry:false}}
}
export function filterDeletedHistory({owner,rows,tombstones}){
 if(!token(owner)||!Array.isArray(tombstones)||!Array.isArray(rows))fail('Owner scope required');
 const dead=new Set();for(const t of tombstones){if(t?.owner!==owner||t.deleted!==true)fail('Unverified tombstone');const id=exactTransactionId(t.recordId);if(dead.has(id))fail('Duplicate tombstone');dead.add(id)}
 const seen=new Set(),out=[];for(const row of rows){if(row?.user_id!==owner)fail('Foreign history');const id=exactHistoryId(row.id);if(seen.has(id))fail('Duplicate transaction');seen.add(id);if(!dead.has(id))out.push({...row,id})}return out;
}

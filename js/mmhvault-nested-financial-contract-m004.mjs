/* M004 ordinary transaction endpoint contract, synthetic-only candidate.
 * Never writes a ledger, uploads files, or calls a live endpoint. */
import {captureNestedIntent} from './mmhvault-nested-persistence-m004.mjs';
import {exactTransactionId} from './mmhvault-nested-atomic-save-m004.mjs';
const fail=m=>{throw Error(m)};
const stable=x=>Array.isArray(x)?'['+x.map(stable).join(',')+']':x&&typeof x==='object'?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k])).join(',')+'}':JSON.stringify(x);
const token=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const validDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const norm=v=>String(v??'').trim().toLowerCase();
// Production column shape confirmed by catalog review: numeric(20,6).
// Candidate deliberately rejects excess fractional precision rather than silently
// rounding user input. Existing legacy handler is unchanged.
export function exactLedgerAmount(v){
 if(typeof v!=='string'||!/^(0|[1-9]\d{0,13})(\.\d{1,6})?$/.test(v))fail('Amount must fit numeric(20,6) as exact decimal text');
 const [whole,fraction='']=v.split('.'),trimmed=fraction.replace(/0+$/,'');
 return {units:BigInt(whole)*1000000n+BigInt(fraction.padEnd(6,'0')),text:whole+(trimmed?'.'+trimmed:'')};
}
// Balances are numeric sums, and custom investments have unconstrained numeric.
// Do not cast balances to the ledger column precision or round up fractional funds.
// Bounded parser rejects unsupported giant values rather than guessing.
export function compareLedgerAmountToBalance(amount,balance){
 const a=exactLedgerAmount(amount);
 if(typeof balance!=='string'||balance.length>1024||!/^-?(0|[1-9]\d*)(\.\d+)?$/.test(balance))fail('Exact balance text unavailable');
 const negative=balance.startsWith('-'),[whole,fraction='']=balance.replace(/^-/,'').split('.'),scale=Math.max(6,fraction.length);
 const b=BigInt(whole+fraction.padEnd(scale,'0'))*(negative?-1n:1n),v=a.units*10n**BigInt(scale-6);
 return v>b?1:v<b?-1:0;
}
function canonicalConfirmedRow(row){
 if(!row||typeof row!=='object'||Array.isArray(row))fail('Invalid confirmed row');
 // Require the agreed projection, not a raw REST row with unrelated fields.
 return {...row,from_amount:exactLedgerAmount(row.from_amount).text,to_amount:exactLedgerAmount(row.to_amount).text};
}
export function buildOrdinarySaveContract({scope,graph,nested,selection,draft,operationId,expectedRevision,accounts,availableBalance}){
 if(scope?.syntheticOnly!==true||scope.ready!==true||scope.aal!=='aal2'||!token(scope.owner)||scope.configOwner!==scope.owner||scope.ledgerOwner!==scope.owner||scope.conflict)fail('Verified synthetic owner scope required');
 const owner=scope.owner;
 if(!token(operationId)||!Number.isSafeInteger(expectedRevision)||expectedRevision<0||!draft||Object.keys(draft).some(k=>!['date','type','group','category','fromAccount','toAccount','fromAmount','toAmount','note'].includes(k)))fail('Invalid save request');
 if(!selection||!Array.isArray(selection.path)||!Array.isArray(accounts)||accounts.some(a=>a?.owner!==owner||typeof a.name!=='string'||!a.name.trim()))fail('Invalid owner accounts or selection');
 const intent=captureNestedIntent(nested,owner,graph,selection.ids,selection.path);
 if(intent.revision!==expectedRevision)fail('Revision conflict');
 const {type,group,category}=intent.canonical;
 if(draft.type!==type||draft.group!==group||draft.category!==category)fail('Canonical root mismatch');
 // First real integration scope should be ordinary Income / Expense / Personal.
 // Loans, transfers, data adjustment and investment-linked rows stay on their
 // existing handlers; do not silently strip a selected path or reinterpret them.
 if(!((type==='Income'&&group==='Income')||(type==='Expense'&&['Expense','Personal'].includes(group)))||['investment','data adjustment','loan out','loan repayment','transfer'].includes(norm(category)))return {status:'unsupported',reason:'Existing special transaction handler required'};
 if(!validDate(draft.date)||typeof draft.note!=='string'||draft.note.length>10000)fail('Invalid date or note');
 const accountName=type==='Income'?draft.toAccount:draft.fromAccount;
 const matches=accounts.filter(a=>norm(a.name)===norm(accountName)&&a.active===true);
 if(matches.length!==1||matches[0].name!==accountName)fail('Unverified account');
 const amount=exactLedgerAmount(type==='Income'?draft.toAmount:draft.fromAmount);
 if(amount.units<=0n)fail('Positive amount required');
 if(type==='Expense'){
  // The trusted server must calculate this inside its actual lock/transaction
  // using existing ledger and investment rules, never trust a browser balance.
  if(typeof availableBalance!=='function')fail('Authoritative balance unavailable');
  const balance=availableBalance({owner,account:matches[0].name});
  if(!balance||balance.owner!==owner||balance.account!==matches[0].name||balance.complete!==true)fail('Authoritative balance unavailable');
  if(compareLedgerAmountToBalance(amount.text,balance.amount)>0)fail('Insufficient account balance');
 }
 const row={user_id:owner,tx_date:draft.date,type,category,from_account:type==='Income'?null:accountName,from_amount:type==='Income'?'0':amount.text,to_account:type==='Expense'?null:accountName,to_amount:type==='Expense'?'0':amount.text,note:draft.note||null};
 return {status:'candidate',owner,operationId,expectedRevision,ids:{...intent.ids},canonical:{...intent.canonical},path:intent.path.map(x=>({...x})),row};
}
export function verifyOrdinarySaveReceipt({plan,receipt,confirmed}){
 if(plan?.status!=='candidate'||!receipt||!confirmed)return false;
 try{
  const id=exactTransactionId(receipt.recordId);
  return receipt.owner===plan.owner&&receipt.operationId===plan.operationId&&receipt.revision===plan.expectedRevision+1&&stable(receipt.ids)===stable(plan.ids)&&stable(receipt.canonical)===stable(plan.canonical)&&stable(receipt.path)===stable(plan.path)&&confirmed.owner===plan.owner&&confirmed.operationId===plan.operationId&&confirmed.recordId===id&&stable(canonicalConfirmedRow(confirmed.row))===stable({...plan.row,id})&&stable(confirmed.rootIds)===stable(plan.ids)&&stable(confirmed.path)===stable(plan.path);
 }catch{return false}
}
export function planAttachmentAfterSave({plan,receipt,confirmed,file,currentOwner,configOwner}){
 if(!plan||currentOwner!==plan.owner||configOwner!==plan.owner||!verifyOrdinarySaveReceipt({plan,receipt,confirmed}))return {status:'unverified',ledgerRetry:false};
 if(!file)return {status:'saved-no-attachment',ledgerRetry:false};
 if(!Number.isSafeInteger(file.size)||file.size<0||file.size>10*1024*1024)return {status:'saved-attachment-rejected',ledgerRetry:false};
 return {status:'saved-attachment-pending',ledgerRetry:false,bucket:'receipts',path:plan.owner+'/tx-'+exactTransactionId(receipt.recordId),upsert:true};
}

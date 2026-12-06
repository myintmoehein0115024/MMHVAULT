/* M004 ordinary transaction endpoint contract, synthetic-only candidate.
 * Never writes a ledger, uploads files, or calls a live endpoint. */
import {captureNestedIntent} from './mmhvault-nested-persistence-m004.mjs';
import {exactTransactionId} from './mmhvault-nested-atomic-save-m004.mjs';
const fail=m=>{throw Error(m)};
const stable=x=>Array.isArray(x)?'['+x.map(stable).join(',')+']':x&&typeof x==='object'?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k])).join(',')+'}':JSON.stringify(x);
const token=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const validDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const norm=v=>String(v??'').trim().toLowerCase();
// Provisional fixture decimal bounds, not a change to production numeric policy.
function decimal(v,{signed=false}={}){
 if(typeof v!=='string'||!(signed?/^-?(0|[1-9]\d{0,17})(\.\d{1,8})?$/:/^(0|[1-9]\d{0,17})(\.\d{1,8})?$/).test(v))fail('Exact decimal text required');
 const negative=v.startsWith('-'),[a,b='']=v.replace(/^-/,'').split('.'),units=BigInt(a)*100000000n+BigInt(b.padEnd(8,'0'));
 const fraction=b.replace(/0+$/,'');return {units:negative?-units:units,text:(negative&&units!==0n?'-':'')+a+(fraction?'.'+fraction:'')};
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
 const amount=decimal(type==='Income'?draft.toAmount:draft.fromAmount);
 if(amount.units<=0n)fail('Positive amount required');
 if(type==='Expense'){
  // The trusted server must calculate this inside its actual lock/transaction
  // using existing ledger and investment rules, never trust a browser balance.
  if(typeof availableBalance!=='function')fail('Authoritative balance unavailable');
  const balance=availableBalance({owner,account:matches[0].name});
  if(!balance||balance.owner!==owner||balance.account!==matches[0].name||balance.complete!==true)fail('Authoritative balance unavailable');
  if(amount.units>decimal(balance.amount,{signed:true}).units)fail('Insufficient account balance');
 }
 const row={user_id:owner,tx_date:draft.date,type,category,from_account:type==='Income'?null:accountName,from_amount:type==='Income'?'0':amount.text,to_account:type==='Expense'?null:accountName,to_amount:type==='Expense'?'0':amount.text,note:draft.note||null};
 return {status:'candidate',owner,operationId,expectedRevision,ids:{...intent.ids},canonical:{...intent.canonical},path:intent.path.map(x=>({...x})),row};
}
export function verifyOrdinarySaveReceipt({plan,receipt,confirmed}){
 if(plan?.status!=='candidate'||!receipt||!confirmed)return false;
 try{
  const id=exactTransactionId(receipt.recordId);
  return receipt.owner===plan.owner&&receipt.operationId===plan.operationId&&receipt.revision===plan.expectedRevision+1&&stable(receipt.ids)===stable(plan.ids)&&stable(receipt.canonical)===stable(plan.canonical)&&stable(receipt.path)===stable(plan.path)&&confirmed.owner===plan.owner&&confirmed.operationId===plan.operationId&&confirmed.recordId===id&&stable(confirmed.row)===stable({...plan.row,id})&&stable(confirmed.rootIds)===stable(plan.ids)&&stable(confirmed.path)===stable(plan.path);
 }catch{return false}
}
export function planAttachmentAfterSave({plan,receipt,confirmed,file,currentOwner,configOwner}){
 if(!plan||currentOwner!==plan.owner||configOwner!==plan.owner||!verifyOrdinarySaveReceipt({plan,receipt,confirmed}))return {status:'unverified',ledgerRetry:false};
 if(!file)return {status:'saved-no-attachment',ledgerRetry:false};
 if(!Number.isSafeInteger(file.size)||file.size<0||file.size>10*1024*1024)return {status:'saved-attachment-rejected',ledgerRetry:false};
 return {status:'saved-attachment-pending',ledgerRetry:false,bucket:'receipts',path:plan.owner+'/tx-'+exactTransactionId(receipt.recordId),upsert:true};
}

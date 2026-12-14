/* B28 R14 isolated server reply gate. No dispatch, RPC, storage or production imports.
 * Reuses B27 R5 receipt verifier; caller must supply it. Server remains authority.
 * Review verification does not authorize conversion or bypass server expiry validation. */
export function createServerReplyGateB28({verifyReceipt}={}) {
 const closed=(reason,status='unavailable')=>({status,reason,writeEnabled:false,retry:false});
 const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
 const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
 const stable=x=>JSON.stringify(x,(_k,v)=>object(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
 const live=current=>typeof current==='function'&&current()===true;
 function review({envelope,sourceRow,response,current}={}){
  try{
   const q=envelope?.request;
   if(!live(current)||envelope?.status!=='envelope-ready'||envelope.writeEnabled!==false||!['convert','currency'].includes(q?.kind)||!uuid(q.operationId)||!object(sourceRow)||!object(response)||response.status!=='review-ready'||!uuid(response.reviewId)||!object(response.before)||!object(response.after)||!object(q.patch))return closed('review unavailable');
   if(sourceRow.user_id!==q.owner||sourceRow.budget_month!==q.month+'-01'||sourceRow.currency!==(q.kind==='currency'?q.expected?.currency:q.currency)||sourceRow.budget_write_token!==q.expected?.token||sourceRow.budget_expected_token!==null)return closed('source changed','conflict');
   const {created_at,updated_at,...before}=sourceRow;
   const after={user_id:q.owner,budget_month:q.month+'-01',currency:q.currency,...q.patch};
   if(stable(response.before)!==stable(before)||stable(response.after)!==stable(after))return closed('review values changed','conflict');
   if(q.kind==='currency'&&(response.operationId!==q.operationId||stable(response.fx)!==stable(q.fx)))return closed('currency review changed','conflict');
   if(typeof response.expiresAt!=='string'||!Number.isFinite(Date.parse(response.expiresAt)))return closed('review expiry unavailable');
   if(!live(current))return closed('context changed','conflict');
   return {status:'review-verified',reviewId:response.reviewId,operationId:q.operationId,expiresAt:response.expiresAt,requiresExplicitConfirmation:true,requiresServerExpiryCheck:true,writeEnabled:false,retry:false};
  }catch{return closed('review unavailable')}
 }
 function committed({envelope,ack,read,current}={}){
  try{
   const q=envelope?.request,r=read?.receipt;
   if(!live(current)||envelope?.status!=='envelope-ready'||envelope.writeEnabled!==false||!q||ack?.status!=='committed'||ack.operationId!==q.operationId||!uuid(ack.receiptId)||read?.currentMatches!==true||r?.receiptId!==ack.receiptId||r?.snapshotId!==ack.snapshotId||typeof verifyReceipt!=='function')return closed('unconfirmed','outcome-unknown');
   const result=verifyReceipt({envelope,receipt:r,row:read.row,current});
   if(result?.status!=='candidate-match'||result.receiptId!==ack.receiptId||result.snapshotId!==ack.snapshotId||!live(current))return closed('unconfirmed','outcome-unknown');
   return {status:'candidate-match',receiptId:result.receiptId,snapshotId:result.snapshotId,writeEnabled:false,retry:false};
  }catch{return closed('unconfirmed','outcome-unknown')}
 }
 return Object.freeze({review,committed});
}

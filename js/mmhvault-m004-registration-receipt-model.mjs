/* Pure registration receipt transition model. NOT an authorization boundary.
 * No network, credentials, database, or Auth SDK. Only a trusted server may
 * supply verified events after real authorization and durable CAS.
 * One immutable slot, no reset or account deletion. */
const SLOT='qa_v2_m004';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const integer=Number.isSafeInteger;
const result=(ok,receipt,reason)=>Object.freeze({ok,receipt,reason});
const freeze=x=>Object.freeze(x);
export function reserveReceipt({slot,operationId,admissionId,now,expiresAt,admitted=false}={}){
 if(admitted!==true||slot!==SLOT||!uuid(operationId)||!uuid(admissionId)||!integer(now)||!integer(expiresAt)||expiresAt<=now||expiresAt-now>1800000)return result(false,null,'invalid_admission');
 return result(true,freeze({slot:SLOT,operationId,admissionId,expiresAt,revision:1,state:'reserved',ownerId:null}),null);
}
export function transitionReceipt(r,e){
 const deny=reason=>result(false,r,reason);
 if(!r||r.slot!==SLOT||!uuid(r.operationId)||!uuid(r.admissionId)||!integer(r.revision)||r.revision<1||!integer(r.expiresAt)||!e||e.authorized!==true||e.slot!==SLOT||e.operationId!==r.operationId||e.admissionId!==r.admissionId||e.expectedRevision!==r.revision||!integer(e.now))return deny('invalid_scope_or_revision');
 const expired=e.now>=r.expiresAt;
 const next=(state,ownerId=r.ownerId)=>result(true,freeze({slot:SLOT,operationId:r.operationId,admissionId:r.admissionId,expiresAt:r.expiresAt,revision:r.revision+1,state,ownerId}),null);
 if(e.kind==='expire'&&expired&&r.state==='reserved')return next('expired');
 if(e.kind==='claim'&&r.state==='reserved'&&!expired)return next('claiming');
 if(e.kind==='uncertain'&&r.state==='claiming')return next('reconcile');
 if(e.kind==='created'&&r.state==='claiming'&&e.bindingVerified===true&&e.nonAdmin===true&&uuid(e.ownerId))return next(expired?'reconcile':'created',e.ownerId);
 if(e.kind==='recovered'&&r.state==='reconcile'&&e.bindingVerified===true&&e.nonAdmin===true&&uuid(e.ownerId)&&(!r.ownerId||e.ownerId===r.ownerId))return next('created',e.ownerId);
 if(e.kind==='verify'&&r.state==='created'&&!expired&&uuid(r.ownerId)&&e.ownerId===r.ownerId&&e.bindingVerified===true&&e.nonAdmin===true&&e.isolationVerified===true&&e.sessionVerified===true&&e.aal==='aal2')return next('active');
 return deny('invalid_transition');
}

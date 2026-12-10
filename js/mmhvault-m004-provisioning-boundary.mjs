/* M004 server-side orchestration candidate; unmounted and disabled by default.
 * Not an HTTP handler, an authorization boundary, or an Auth Admin adapter.
 * Ports must be trusted server-only adapters, independently authorized and audited.
 * Never accept a browser-supplied admission/receipt/authorization boolean.
 * No passwords, emails, tokens or factor secrets in this module's contract.
 * One reserved slot, one claimed creation, no automatic replay or activation. */
import {transitionReceipt} from './mmhvault-m004-registration-receipt-model.mjs';
const slot='qa_v2_m004';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const fields=['slot','operationId','admissionId','expiresAt','revision','state','ownerId'];
const same=(a,b)=>!!a&&!!b&&fields.every(k=>a[k]===b[k]);
const answer=status=>Object.freeze({status});
const immutable=r=>Object.freeze(Object.fromEntries(fields.map(k=>[k,r[k]])));
export function createM004ProvisioningBoundary({enabled=false,ports,clock=Date.now}={}){
 if(enabled!==true)return Object.freeze({provision:async()=>answer('closed')});
 const required=['authorize','readReceipt','compareAndSet','createUnconfirmedIdentity','verifyCreatedBinding'];
 if(!ports||!required.every(k=>typeof ports[k]==='function')||typeof clock!=='function')throw Error('Missing reviewed server adapters');
 let busy=false;
 async function provision(){
  if(busy)return answer('busy');
  busy=true;let scope=null,claim=null,creationInvoked=false;
  const read=()=>ports.readReceipt(scope);
  const event=(kind,r,extra={})=>({kind,authorized:true,slot,operationId:r.operationId,admissionId:r.admissionId,expectedRevision:r.revision,now:clock(),...extra});
  const change=async(r,e)=>{
   const n=transitionReceipt(r,e);
   if(!n.ok)return null;
   if(await ports.compareAndSet(scope,immutable(r),immutable(n.receipt))!==true)return null;
   const actual=await read();
   return same(actual,n.receipt)?immutable(actual):null;
  };
  async function uncertain(){
   if(claim){try{const r=await read();if(same(r,claim))await change(claim,event('uncertain',claim));}catch{}}
   return answer('review-required');
  }
  try{
   // authorize() must independently authenticate the operator and resolve the
   // exact reserved operation and scope; no caller-selected target or payload.
   const a=await ports.authorize();
   if(a?.allowed!==true||a.slot!==slot||!uuid(a.operationId)||!uuid(a.admissionId))return answer('closed');
   scope=Object.freeze({slot,operationId:a.operationId,admissionId:a.admissionId});
   const raw=await read(),now=clock();
   if(!raw||raw.slot!==slot||raw.operationId!==scope.operationId||raw.admissionId!==scope.admissionId||!Number.isSafeInteger(raw.revision)||raw.revision!==1||raw.state!=='reserved'||raw.ownerId!==null||!Number.isSafeInteger(now)||!Number.isSafeInteger(raw.expiresAt)||raw.expiresAt<=now||raw.expiresAt-now>1800000)return answer('closed');
   const r=immutable(raw);
   claim=await change(r,event('claim',r));
   if(!claim)return answer('review-required');
   // Re-authorize and confirm exact durable claim immediately before the
   // external create. The adapter must ALSO enforce this boundary at dispatch.
   const check=await ports.authorize();
   if(check?.allowed!==true||check.slot!==slot||check.operationId!==scope.operationId||check.admissionId!==scope.admissionId||clock()>=claim.expiresAt||!same(await read(),claim))return uncertain();
   creationInvoked=true;
   // The server adapter resolves the pre-authorized mailbox privately.
   // Must use supported admin creation with app_metadata at creation time.
   // No invite, email delivery, auto-confirm, credential or session output.
   const created=await ports.createUnconfirmedIdentity(Object.freeze({scope,claim,
    emailConfirmed:false,role:'authenticated',
    appMetadata:Object.freeze({mmhvault_auth_kind:'v2_auth_qa',mmhvault_m004_admission:scope.admissionId,mmhvault_m004_operation:scope.operationId})}));
   if(!uuid(created?.ownerId))return uncertain();
   // Independent trusted readback, not a flag from the create response.
   const proof=await ports.verifyCreatedBinding(Object.freeze({scope,ownerId:created.ownerId}));
   if(proof?.verified!==true||proof.ownerId!==created.ownerId||proof.slot!==slot||proof.operationId!==scope.operationId||proof.admissionId!==scope.admissionId||proof.authKind!=='v2_auth_qa'||proof.role!=='authenticated'||proof.emailConfirmed!==false||proof.noSession!==true)return uncertain();
   const recorded=await change(claim,event('created',claim,{bindingVerified:true,nonAdmin:true,ownerId:created.ownerId}));
   if(!recorded||recorded.state!=='created')return uncertain();
   // This result is intentionally NOT active. Separate reviewed mailbox and
   // MFA/session acceptance, with isolation verification, must follow.
   return answer('created-unconfirmed');
  }catch{
   return claim||creationInvoked?await uncertain():answer('review-required');
  }finally{busy=false}
 }
 return Object.freeze({provision});
}

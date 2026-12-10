/* New server orchestration regression, synthetic durable store/admin ports.
 * No real Auth, SQL, secrets, mailbox, session or network. */
import {createM004ProvisioningBoundary} from '../js/mmhvault-m004-provisioning-boundary.mjs';
export async function runM004ProvisioningBoundaryChecks(){
 const results=[],check=(name,ok)=>results.push({name,ok:!!ok});
 const slot='qa_v2_m004',op='00000000-0000-4000-8000-000000000901',ad='00000000-0000-4000-8000-000000000902',owner='00000000-0000-4000-8000-000000000903';
 const fixture=(fault='')=>{
  let row={slot,operationId:op,admissionId:ad,expiresAt:10000,revision:1,state:'reserved',ownerId:null},now=1000,calls=0,auth=0,reads=0,mutations=0,request=null;
  const ports={authorize:async()=>({allowed:fault!=='unauthorized'&&!(fault==='revoked'&&++auth>1),slot,operationId:op,admissionId:ad}),
   readReceipt:async()=>{reads++;return {...row,...(fault==='readback-lost'&&reads===2?{revision:99}:{})}},
   compareAndSet:async(_scope,old,next)=>{mutations++;if(row.revision!==old.revision||row.state!==old.state||fault==='claim-conflict')return false;if(fault==='receipt-loss'&&next.state==='created')throw Error('unknown');row={...next};return true},
   createUnconfirmedIdentity:async x=>{calls++;request=x;if(fault==='timeout')throw Error('unknown');if(fault==='expired')now=20000;return {ownerId:owner}},
   verifyCreatedBinding:async()=>({verified:true,ownerId:owner,slot,operationId:op,admissionId:ad,authKind:fault==='wrong-marker'?'legacy':'v2_auth_qa',role:'authenticated',emailConfirmed:false,noSession:fault!=='has-session'})};
  return {ports,clock:()=>now,state:()=>row.state,calls:()=>calls,reads:()=>reads,request:()=>request,mutations:()=>mutations};
 };
 const make=f=>createM004ProvisioningBoundary({enabled:true,ports:f.ports,clock:f.clock});
 let f=fixture();check('default disabled does not touch ports',(await createM004ProvisioningBoundary({ports:f.ports}).provision()).status==='closed'&&f.reads()===0);
 f=fixture('unauthorized');check('operator denial no receipt access',(await make(f).provision()).status==='closed'&&f.reads()===0);
 f=fixture('claim-conflict');check('claim CAS conflict no account creation',(await make(f).provision()).status==='review-required'&&f.calls()===0);
 f=fixture('readback-lost');check('uncertain durable claim blocks account creation',(await make(f).provision()).status==='review-required'&&f.calls()===0);
 f=fixture('revoked');check('revoked operator after claim blocks create',(await make(f).provision()).status==='review-required'&&f.calls()===0&&f.state()==='reconcile');
 f=fixture();let a=make(f);let r=await a.provision();check('one confirmed create remains unconfirmed and inactive',r.status==='created-unconfirmed'&&f.state()==='created'&&f.calls()===1);
 let q=f.request();check('server-owned metadata and unconfirmed role are fixed',q.emailConfirmed===false&&q.role==='authenticated'&&q.appMetadata.mmhvault_auth_kind==='v2_auth_qa'&&q.appMetadata.mmhvault_m004_admission===ad&&q.appMetadata.mmhvault_m004_operation===op);
 check('result contains no owner or credentials',Object.keys(r).join()==='status');
 check('reload cannot create again',(await make(f).provision()).status==='closed'&&f.calls()===1);
 for(const fault of ['timeout','wrong-marker','has-session','receipt-loss','expired']){
  f=fixture(fault);r=await make(f).provision();check(fault+' quarantines without replay',r.status==='review-required'&&f.state()==='reconcile'&&f.calls()===1&&(await make(f).provision()).status==='closed'&&f.calls()===1)
 }
 f=fixture();a=make(f);const concurrent=await Promise.all([a.provision(),a.provision()]);check('concurrent local calls create at most once',f.calls()===1&&concurrent.some(x=>x.status==='busy'));
 return {total:results.length,passed:results.filter(x=>x.ok).length,results};
}

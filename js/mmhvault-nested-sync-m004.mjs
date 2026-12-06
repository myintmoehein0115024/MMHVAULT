/* M004 transport contract, isolated simulation only. No live endpoint.
 * Trusted server adapter must independently enforce identity/MFA, CAS,
 * durable operation receipts, canonical graph/ledger reads and atomicity.
 */
import {emptyNestedConfig,readNestedConfig,changeNestedConfig,captureNestedIntent,linkConfirmedNestedRecord,compareNestedRevision,storedNestedLinkMatches} from './mmhvault-nested-persistence-m004.mjs';
const clone=v=>JSON.parse(JSON.stringify(v));
const validToken=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const fail=m=>{throw Error(m)};
const stable=x=>Array.isArray(x)?'['+x.map(stable).join(',')+']':x&&typeof x==='object'?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k])).join(',')+'}':JSON.stringify(x);
function command(raw){
 if(!raw||!validToken(raw.operationId)||!Number.isSafeInteger(raw.expectedRevision)||raw.expectedRevision<0)fail('Invalid command');
 const common={operationId:raw.operationId,expectedRevision:raw.expectedRevision,kind:raw.kind};
 if(raw.kind==='manage'){
  if(!raw.ids||!raw.action||!['add','rename','archive','restore','reorder'].includes(raw.action.kind))fail('Invalid Manage command');
  return {...common,ids:clone(raw.ids),action:clone(raw.action)};
 }
 if(raw.kind==='link'){
  if(!raw.intent||typeof raw.recordId!=='string'||!raw.recordId)fail('Invalid link command');
  return {...common,intent:clone(raw.intent),recordId:raw.recordId};
 }
 fail('Unsupported command');
}
// Simulation of a trusted transaction boundary. The authenticated identity
// is supplied by the fixture, NOT inferred from a command or client owner.
export function createNestedMockStore({readGraph,readLedger}){
 if(typeof readGraph!=='function'||typeof readLedger!=='function')fail('Trusted fixture ports required');
 const states=new Map(),receipts=new Map();
 function identity(auth){if(!auth||!validToken(auth.owner)||auth.aal!=='aal2')fail('Owner MFA required');return auth.owner}
 const state=owner=>states.get(owner)||emptyNestedConfig(owner);
 const receiptKey=(owner,id)=>JSON.stringify([owner,id]);
 return {
  read(auth){const owner=identity(auth);return clone(readNestedConfig(state(owner),owner))},
  receipt(auth,id){const owner=identity(auth);if(!validToken(id))fail('Invalid operation ID');const v=receipts.get(receiptKey(owner,id));return v?clone(v.result):null},
  execute(auth,raw){
   const owner=identity(auth),cmd=command(raw),k=receiptKey(owner,cmd.operationId),fingerprint=stable(cmd),old=receipts.get(k);
   if(old){if(old.fingerprint!==fingerprint)fail('Operation ID collision');return clone(old.result)}
   const a=state(owner);if(a.revision!==cmd.expectedRevision)fail('Revision conflict');
   const graph=readGraph(owner);let next;
   if(cmd.kind==='manage')next=changeNestedConfig(a,owner,graph,cmd.ids,cmd.action);
   else{
    const row=readLedger(owner,cmd.recordId);
    if(!row||row.id!==cmd.recordId)fail('Confirmed ledger row unavailable');
    next=linkConfirmedNestedRecord(a,owner,graph,cmd.intent,row);
   }
   if(next.revision!==a.revision)next=compareNestedRevision(a,next,owner,cmd.expectedRevision);
   else if(stable(next)!==stable(a))fail('Unversioned mutation');
   const result={owner,operationId:cmd.operationId,revision:next.revision,kind:cmd.kind};
   if(cmd.kind==='link'&&cmd.intent.path.length){
    const link=next.links.find(x=>x.recordId===cmd.recordId);if(!link)fail('Link missing');
    result.link=clone(link);
   }
   // No await between state and receipt in this fixture. Real storage
   // must commit both in the same DB transaction, not emulate two writes.
   states.set(owner,next);receipts.set(k,{fingerprint,result});return clone(result);
  }
 };
}
export function createNestedSyncClient({currentOwner,configOwner,port}){
 if(typeof currentOwner!=='function'||typeof configOwner!=='function'||!port||!['read','execute','receipt'].every(k=>typeof port[k]==='function'))fail('Invalid sync ports');
 const scope=()=>{const owner=currentOwner();if(!validToken(owner)||configOwner()!==owner)fail('Owner not ready');return owner};
 const same=owner=>currentOwner()===owner&&configOwner()===owner;
 let generation=0,pending=null,busy=false;
 function guard(owner,epoch){if(!same(owner)||generation!==epoch)fail('Owner session changed')}
 function validateReceipt(res,owner,cmd){
  if(!res||res.owner!==owner||res.operationId!==cmd.operationId||res.kind!==cmd.kind||!Number.isSafeInteger(res.revision)||res.revision<cmd.expectedRevision||res.revision>cmd.expectedRevision+1)fail('Unverified operation receipt');
  if(cmd.kind==='manage'&&res.revision!==cmd.expectedRevision+1)fail('Manage revision not committed');
  if(cmd.kind==='link'&&cmd.intent.path.length&&(!res.link||res.link.recordId!==cmd.recordId||stable(res.link.ids)!==stable(cmd.intent.ids)||stable(res.link.path)!==stable(cmd.intent.path)||stable(res.link.canonical)!==stable(cmd.intent.canonical)))fail('Unverified link receipt');
  return res;
 }
 async function verify(owner,epoch,cmd,res){
  validateReceipt(res,owner,cmd);
  const receipt=await port.receipt(cmd.operationId);guard(owner,epoch);
  validateReceipt(receipt,owner,cmd);if(stable(receipt)!==stable(res))fail('Receipt readback mismatch');
  const state=readNestedConfig(await port.read(),owner);guard(owner,epoch);
  if(state.revision<receipt.revision)fail('Stale remote state');
  if(receipt.link&&!storedNestedLinkMatches(state,owner,receipt.link))fail('Link readback mismatch');
  return {status:'verified',receipt:clone(receipt),state};
 }
 async function run(raw,{recover=false}={}){
  const owner=scope(),epoch=generation,cmd=command(raw);
  if(busy)fail('Operation already in flight');
  if(pending&&(pending.owner!==owner||stable(pending.cmd)!==stable(cmd)))fail('Resolve pending operation first');
  if(recover&&(!pending||pending.owner!==owner))fail('No pending operation');
  if(!recover&&pending)fail('Use explicit recovery');
  pending={owner,cmd};busy=true;
  try{
   let res;
   if(recover){
    res=await port.receipt(cmd.operationId);guard(owner,epoch);
    if(!res)return {status:'pending',reason:'No durable receipt; do not repeat ledger insert'};
   }else{res=await port.execute(clone(cmd));guard(owner,epoch)}
   const out=await verify(owner,epoch,cmd,res);pending=null;return out;
  }catch(e){
   if(!same(owner)||generation!==epoch)return {status:'session-changed'};
   // A transport failure could occur after commit. Never auto-retry or infer success.
   return {status:'pending',reason:String(e?.message||'Verification failed')};
  }finally{busy=false}
 }
 return {load:async()=>{const owner=scope(),epoch=generation;const v=readNestedConfig(await port.read(),owner);guard(owner,epoch);return v},
  submit:raw=>run(raw),recover:()=>{if(!pending||pending.owner!==scope())fail('No pending operation');return run(pending.cmd,{recover:true})},
  pending:()=>pending&&same(pending.owner)?clone(pending.cmd):null,
  resetSession:()=>{generation++;pending=null} // live version must keep durable server intent, not local memory alone
 };
}

/* M004 atomic save design fixture, NOT a live ledger API.
 * The mock server assigns IDs and commits the ledger, legacy root link,
 * immutable nested path and receipt together. Never accept a client-chosen
 * existing transaction ID. Real SQL must enforce this boundary independently. */
import {normalizePersistedHierarchy,pathFor,recordLink,storedLinkMatches} from './mmhvault-v11-manage-hierarchy-model.mjs?v=0.16.2';
import {readNestedConfig,captureNestedIntent,linkConfirmedNestedRecord,changeNestedConfig} from './mmhvault-nested-persistence-m004.mjs';
const fail=m=>{throw Error(m)};
const clone=x=>JSON.parse(JSON.stringify(x));
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const stable=x=>Array.isArray(x)?'['+x.map(stable).join(',')+']':x&&typeof x==='object'?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k])).join(',')+'}':JSON.stringify(x);
export function exactTransactionId(value){
 if(typeof value!=='string'||!(/^[1-9][0-9]{0,18}$/).test(value)||BigInt(value)>9223372036854775807n)fail('Exact positive bigint text required');
 return value;
}
const idsOf=x=>{if(!x||!['type','transaction','category'].every(k=>typeof x[k]==='string'&&x[k].length>0&&x[k].length<=180))fail('Invalid root IDs');return {type:x.type,transaction:x.transaction,category:x.category}};
function request(raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||!token(raw.operationId)||!Number.isSafeInteger(raw.expectedRevision)||raw.expectedRevision<0||!Array.isArray(raw.path)||raw.path.length>64||!raw.path.every(token))fail('Invalid save request');
 if(Object.keys(raw).some(k=>!['operationId','expectedRevision','ids','path','fixturePayload'].includes(k)))fail('Unsupported save field');
 // Deliberately synthetic payload. No amount/account/receipt validation or actual financial calculation is implemented here.
 if(typeof raw.fixturePayload!=='string'||raw.fixturePayload.length>200)fail('Invalid fixture payload');
 return {operationId:raw.operationId,expectedRevision:raw.expectedRevision,ids:idsOf(raw.ids),path:[...raw.path],fixturePayload:raw.fixturePayload};
}
export function createAtomicSaveFixture({owners,firstId='9007199254740993',fault=()=>{}}){
 let next=BigInt(exactTransactionId(firstId));const states=new Map(),allIds=new Set();
 for(const [owner,entry] of Object.entries(owners)){
  if(!token(owner))fail('Invalid fixture owner');
  const graph=normalizePersistedHierarchy(entry.graph,owner),nested=readNestedConfig(entry.nested,owner);
  if(!graph)fail('Missing root graph');
  states.set(owner,{graph,nested,ledger:[],receipts:[]});
 }
 function scope(auth){if(!auth||auth.aal!=='aal2'||!states.has(auth.owner))fail('Owner MFA required');return auth.owner}
 function inspect(auth){return clone(states.get(scope(auth)))}
 function receipt(auth,operationId){const owner=scope(auth);if(!token(operationId))fail('Invalid operation ID');const hit=states.get(owner).receipts.find(x=>x.operationId===operationId);return hit?clone(hit.result):null}
 function save(auth,raw){
  const owner=scope(auth),cmd=request(raw),old=states.get(owner),fingerprint=stable(cmd),hit=old.receipts.find(x=>x.operationId===cmd.operationId);
  if(hit){if(hit.fingerprint!==fingerprint)fail('Operation ID collision');return clone(hit.result)}
  if(old.nested.revision!==cmd.expectedRevision)fail('Revision conflict');
  const draft=clone(old),intent=captureNestedIntent(draft.nested,owner,draft.graph,cmd.ids,cmd.path);
  const id=exactTransactionId(next.toString());if(allIds.has(id))fail('Duplicate generated ID');
  const row={id,user_id:owner,type:intent.canonical.type,category:intent.canonical.category,fixturePayload:cmd.fixturePayload};
  draft.ledger.push(row);fault('after-ledger');
  recordLink(draft.graph,owner,id,cmd.ids.type,cmd.ids.transaction,cmd.ids.category);fault('after-root-link');
  draft.nested=linkConfirmedNestedRecord(draft.nested,owner,draft.graph,intent,row);fault('after-nested-link');
  const result={owner,operationId:cmd.operationId,recordId:id,revision:draft.nested.revision,canonical:clone(intent.canonical),ids:clone(intent.ids),path:clone(intent.path)};
  draft.receipts.push({operationId:cmd.operationId,fingerprint,result});fault('after-receipt');
  // Only one synchronous simulated commit point. A real sequence can consume IDs on rollback.
  states.set(owner,draft);allIds.add(id);next++;return clone(result);
 }
 return {save,receipt,inspect,manage(auth,ids,action){const owner=scope(auth),draft=clone(states.get(owner));draft.nested=changeNestedConfig(draft.nested,owner,draft.graph,ids,action);states.set(owner,draft);return draft.nested.revision}};
}
export function verifyAtomicReceipt(result,{owner,operationId,recordId}={}){
 try{return !!result&&result.owner===owner&&result.operationId===operationId&&exactTransactionId(result.recordId)===result.recordId&&(!recordId||exactTransactionId(recordId)===result.recordId)&&Array.isArray(result.path)&&Number.isSafeInteger(result.revision)&&result.revision>=0}catch{return false}
}
// Read-only recovery, using server receipt keyed by owner + operation ID.
// No client-supplied transaction ID is accepted for binding or recovery.
export async function recoverAtomicSave({currentOwner,configOwner,expectedOwner,operationId,readReceipt,readConfirmed}){
 if(!token(expectedOwner)||!token(operationId)||typeof currentOwner!=='function'||typeof configOwner!=='function'||typeof readReceipt!=='function'||typeof readConfirmed!=='function')return {status:'unverified'};
 const same=()=>currentOwner()===expectedOwner&&configOwner()===expectedOwner;
 if(!same())return {status:'session-changed'};
 try{
  const receipt=await readReceipt(operationId);if(!same())return {status:'session-changed'};
  if(!receipt)return {status:'pending'};
  if(!verifyAtomicReceipt(receipt,{owner:expectedOwner,operationId}))return {status:'unverified'};
  const actual=await readConfirmed(receipt.recordId);if(!same())return {status:'session-changed'};
  if(!actual||actual.row?.user_id!==expectedOwner||actual.row.id!==receipt.recordId||actual.row.type!==receipt.canonical?.type||actual.row.category!==receipt.canonical?.category||!storedLinkMatches(actual.graph,expectedOwner,receipt.recordId,receipt.ids,receipt.canonical))return {status:'unverified'};
  const nested=readNestedConfig(actual.nested,expectedOwner);
  const link=nested.links.find(x=>x.recordId===receipt.recordId);
  if(receipt.path.length?(!link||stable(link.path)!==stable(receipt.path)||stable(link.ids)!==stable(receipt.ids)||stable(link.canonical)!==stable(receipt.canonical)):!!link)return {status:'unverified'};
  return {status:'verified',receipt:clone(receipt)};
 }catch{return same()?{status:'pending'}:{status:'session-changed'}}
}

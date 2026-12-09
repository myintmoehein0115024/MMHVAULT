/* M004 Phase A: synthetic-only adapter for the reviewed storage contract.
 * No HTTP, credentials, database calls, or application authorization.
 * The injected fixture must return an owner-bound snapshot and command envelope.
 * Do not activate for real sessions or infer a source revision from client timestamps. */
import {normalizePersistedHierarchy,pathFor} from './mmhvault-v11-manage-hierarchy-model.mjs?v=0.16.2';
import {readNestedConfig,changeNestedConfig} from './mmhvault-nested-persistence-m004.mjs';
import {projectManageSource} from './mmhvault-m004-manage-source-guard.mjs';
const fail=m=>{throw Error(m)};
const stable=x=>Array.isArray(x)?'['+x.map(stable).join(',')+']':x&&typeof x==='object'?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k])).join(',')+'}':JSON.stringify(x);
const copy=x=>JSON.parse(JSON.stringify(x));
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const wireRevision=x=>{if(typeof x!=='string'||!/^(0|[1-9][0-9]{0,15})$/.test(x)||!integer(Number(x)))fail('Invalid revision');return Number(x)};
const off=()=>Object.freeze({enabled:false,syntheticOnly:true,read:()=>fail('Closed'),manage:()=>fail('Closed'),reset(){}});
export function createManageStorageContract({enabled=false,scope,fixture}={}){
 if(!enabled)return off();
 if(typeof scope!=='function'||fixture?.syntheticOnly!==true||typeof fixture.snapshot!=='function'||typeof fixture.command!=='function')fail('Synthetic storage fixture required');
 let epoch=0,busy=false,loaded=null,watermark=null;
 function reset(){epoch++;loaded=null;watermark=null}
 function context(owner){
  const s=scope();
  if(!s||s.syntheticOnly!==true||s.isolatedWorkspace!==true||s.realSession||!s.ready||s.conflict||typeof owner!=='string'||!/^synthetic-[A-Za-z0-9_-]{1,100}$/.test(owner)||s.owner!==owner||s.configOwner!==owner||typeof s.generation!=='string'||!s.generation){reset();fail('Invalid workspace')}
  const fullGraph=normalizePersistedHierarchy(s.graph,owner);if(!fullGraph){reset();fail('Invalid graph')}
  // Keep the local complete source as an in-flight guard, but exchange only
  // the projected category structure with the independent Manage fixture.
  const graph=projectManageSource(s.graph,owner);if(!graph){reset();fail('Invalid projected graph')}
  const identity=stable([owner,s.generation]);if(watermark&&watermark.identity!==identity)reset();
  return {owner,identity,epoch,graph,graphKey:stable(graph),fullGraphKey:stable(fullGraph)};
 }
 function guard(c){const n=context(c.owner);if(c.epoch!==epoch||n.identity!==c.identity||n.graphKey!==c.graphKey||n.fullGraphKey!==c.fullGraphKey)fail('Workspace changed');return n}
 function parse(raw,c){
  if(!raw||raw.owner!==c.owner||raw.syntheticOnly!==true)fail('Foreign snapshot');
  const revision=wireRevision(raw.revision),sourceRevision=wireRevision(raw.sourceRevision);
  const graph=projectManageSource(raw.graph,c.owner),config=readNestedConfig(raw.config,c.owner);
  // Do not silently strip forbidden fields from a returned snapshot. The
  // authoritative candidate must already contain only the projected graph.
  if(stable(raw.graph)!==stable(graph))fail('Snapshot contains non-projected source fields');
  if(!graph||stable(graph)!==c.graphKey||config.revision!==revision||config.links.length)fail('Unverified Manage snapshot');
  const next={identity:c.identity,graphKey:c.graphKey,fullGraphKey:c.fullGraphKey,revision,sourceRevision,config};
  if(watermark&&(revision<watermark.revision||sourceRevision<watermark.sourceRevision||revision===watermark.revision&&stable(config)!==stable(watermark.config)||sourceRevision===watermark.sourceRevision&&c.graphKey!==watermark.graphKey))fail('Stale or inconsistent snapshot');
  return next;
 }
 async function read(owner){
  if(busy)fail('Operation pending');const c=context(owner);busy=true;loaded=null;
  try{const raw=await fixture.snapshot(owner);guard(c);const next=parse(raw,c);loaded=next;watermark=next;return copy(next.config)}
  finally{busy=false}
 }
 async function manage(owner,cmd){
  if(busy)fail('Operation pending');const c=context(owner),before=loaded;
  if(!before||before.identity!==c.identity||before.graphKey!==c.graphKey||before.fullGraphKey!==c.fullGraphKey)fail('Refresh required');
  if(!cmd||!uuid(cmd.operationId)||cmd.expectedRevision!==before.revision||!['add','rename','archive','restore'].includes(cmd.action?.kind)||before.revision>=Number.MAX_SAFE_INTEGER)fail('Invalid Manage command');
  const ids=copy(cmd.ids),action=copy(cmd.action);pathFor(c.graph,owner,ids.type,ids.transaction,ids.category);
  // Match the reviewed SQL action shape, including explicit null root parent.
  if(action.kind==='add'&&action.parent===undefined)action.parent=null;
  const fields={add:['id','kind','name','parent'],rename:['id','kind','name'],archive:['id','kind'],restore:['id','kind']}[action.kind];
  if(stable(Object.keys(action).sort())!==stable(fields)||stable(Object.keys(ids).sort())!==stable(['category','transaction','type']))fail('Invalid command fields');
  if(action.kind==='add'||action.kind==='rename'){if(typeof action.name!=='string'||action.name!==action.name.trim())fail('Invalid name')}
  const expected=changeNestedConfig(before.config,owner,c.graph,ids,action);
  if(expected.links.length)fail('Unexpected ledger link');
  loaded=null;busy=true;
  try{
   const out=await fixture.command(owner,{operationId:cmd.operationId,expectedRevision:String(before.revision),expectedSourceRevision:String(before.sourceRevision),ids,action});
   guard(c);
   if(!out||out.syntheticOnly!==true||out.owner!==owner||wireRevision(out.sourceRevision)!==before.sourceRevision||out.result?.status!=='committed'||out.result.operationId!==cmd.operationId||wireRevision(out.result.revision)!==expected.revision||typeof out.result.replayed!=='boolean')fail('Unverified receipt');
   // Force independent readback; even a successful receipt does not unlock another command.
   const raw=await fixture.snapshot(owner);guard(c);const next=parse(raw,c);
   if(next.sourceRevision!==before.sourceRevision||stable(next.config)!==stable(expected))fail('Unverified readback');
   watermark=next;
   return {owner,operationId:cmd.operationId,revision:expected.revision};
  }finally{busy=false}
 }
 return Object.freeze({enabled:true,syntheticOnly:true,read,manage,reset});
}

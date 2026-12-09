/* M004 Phase A: independent Manage-only review controller.
 * Synthetic workspace only. No ledger, Budget, auth, storage or network API.
 * The real storage adapter and its security gate are deliberately absent. */
import {normalizePersistedHierarchy,pathFor} from './mmhvault-v11-manage-hierarchy-model.mjs?v=0.16.2';
import {readNestedConfig,changeNestedConfig} from './mmhvault-nested-persistence-m004.mjs';
import {categoryTree} from './mmhvault-nested-categories-m004.mjs';
const copy=x=>JSON.parse(JSON.stringify(x));
const stable=x=>Array.isArray(x)?'['+x.map(stable).join(',')+']':x&&typeof x==='object'?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k])).join(',')+'}':JSON.stringify(x);
const key=x=>JSON.stringify([x.type,x.transaction,x.category]);
const fail=x=>{throw Error(x)};
const off=()=>Object.freeze({enabled:false,view:()=>({status:'closed',syntheticOnly:true}),reset(){}});
export function createManageOnlyReview({enabled=false,scope,port,newId}={}){
 if(!enabled)return off();
 if(typeof scope!=='function'||port?.syntheticOnly!==true||typeof port.read!=='function'||typeof port.manage!=='function'||typeof newId!=='function')fail('Isolated Manage port required');
 let epoch=0,busy=false,nested=null,bound=null,status='idle',usedIds=new Set();
 const reset=()=>{epoch++;nested=null;bound=null;status='idle';usedIds.clear()};
 function context(){
  const s=scope();
  if(!s||s.syntheticOnly!==true||s.realSession||!s.isolatedWorkspace||!s.ready||s.conflict||typeof s.owner!=='string'||!s.owner.startsWith('synthetic-')||s.configOwner!==s.owner||typeof s.generation!=='string'||!s.generation){reset();fail('Synthetic workspace unavailable')}
  const g=normalizePersistedHierarchy(s.graph,s.owner);if(!g){reset();fail('Invalid graph')}
  const identity=JSON.stringify([s.owner,s.generation]);
  if(bound!==identity){reset();bound=identity}
  return {owner:s.owner,identity,graph:g,graphKey:stable(g),epoch};
 }
 function guard(c){const n=context();if(c.epoch!==epoch||c.identity!==n.identity||c.graphKey!==n.graphKey)fail('Workspace changed');return n}
 function active(c,ids){pathFor(c.graph,c.owner,ids.type,ids.transaction,ids.category)}
 function roots(){const c=context(),g=c.graph;return g.categories.flatMap(a=>{const t=g.transactions.find(x=>x.id===a.parentId),p=g.types.find(x=>x.id===t?.parentId);if(!t||!p||a.archived||t.archived||p.archived)return [];const ids={type:p.id,transaction:t.id,category:a.id};try{active(c,ids);return [{ids,label:[p.label,t.label,a.label].join(' / ')}]}catch{return []}})}
 function view(){context();return {status,busy,syntheticOnly:true,revision:nested?.revision??null,roots:roots()}}
 function tree(ids){const c=context();active(c,ids);if(!nested||status!=='ready')fail('Read current categories first');const part=nested.roots.find(x=>key(x.ids)===key(ids));return categoryTree(part?.tree||{owner:c.owner,nodes:[]},c.owner)}
 async function refresh(){if(busy)fail('Operation pending');const c=context(),prior=nested;busy=true;status='loading';try{const raw=await port.read(c.owner);guard(c);const next=readNestedConfig(raw,c.owner);if(prior&&(next.revision<prior.revision||next.revision===prior.revision&&stable(next)!==stable(prior)))fail('Stale or inconsistent read');nested=next;status='ready';return next.revision}catch(e){if(epoch===c.epoch){nested=null;status='refresh-required'}throw e}finally{busy=false}}
 async function change(ids,action){
  if(busy)fail('Operation pending');const c=context();if(!nested||status!=='ready')fail('Read current categories first');
  const root=copy(ids),cmd=copy(action);
  if(!['add','rename','archive','restore'].includes(cmd?.kind))fail('Unsupported Manage action');
  active(c,root);
  const before=nested,expected=changeNestedConfig(before,c.owner,c.graph,root,cmd);
  if(stable(expected.links)!==stable(before.links))fail('Historical links changed');
  const op=newId();if(typeof op!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(op)||usedIds.has(op))fail('Invalid operation ID');
  usedIds.add(op);busy=true;status='saving';
  try{
   const receipt=await port.manage(c.owner,{operationId:op,expectedRevision:before.revision,ids:root,action:cmd});guard(c);
   if(!receipt||receipt.owner!==c.owner||receipt.operationId!==op||receipt.revision!==expected.revision)fail('Unconfirmed operation');
   const next=readNestedConfig(await port.read(c.owner),c.owner);guard(c);
   if(stable(next)!==stable(expected))fail('Readback mismatch');
   nested=next;status='ready';return {status:'verified-simulation',revision:next.revision};
  }catch(e){if(epoch===c.epoch){nested=null;status='refresh-required'}throw e}finally{busy=false}
 }
 return Object.freeze({enabled:true,view,roots,tree,refresh,change,reset});
}

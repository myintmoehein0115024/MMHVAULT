/* M004 legacy config compatibility candidate. Pure only, not mounted.
 * Explicit extension field in existing personal_configuration.config.
 * Old clients omit this field; this module cannot enforce server-side protection.
 * Never use it to authorize a database write or claim atomic ledger storage. */
import {normalizePersistedHierarchy,storedLinkMatches} from './mmhvault-v11-manage-hierarchy-model.mjs';
import {emptyNestedConfig,readNestedConfig,compareNestedRevision} from './mmhvault-nested-persistence-m004.mjs';
const FIELD='txSubcategoriesM004',copy=x=>JSON.parse(JSON.stringify(x));
const fail=m=>{throw Error(m)};
const stable=x=>JSON.stringify(x,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const object=x=>x&&typeof x==='object'&&!Array.isArray(x);
function scope(config,owner){
 if(!object(config)||!owner||config.ownerId&&config.ownerId!==owner)fail('Configuration owner mismatch');
 const graph=normalizePersistedHierarchy(config.txHierarchyV11,owner);
 if(!graph)fail('Verified Manage hierarchy required');
 return graph;
}
export function readM004Config(config,owner){
 const graph=scope(config,owner),exists=Object.hasOwn(config,FIELD);
 const nested=exists?readNestedConfig(config[FIELD],owner):emptyNestedConfig(owner);
 for(const root of nested.roots){
  const i=root.ids,t=graph.types.find(x=>x.id===i.type),q=graph.transactions.find(x=>x.id===i.transaction),c=graph.categories.find(x=>x.id===i.category);
  if(!t||!q||!c||q.parentId!==t.id||c.parentId!==q.id)fail('Missing stable root');
 }
 for(const link of nested.links)if(!storedLinkMatches(graph,owner,link.recordId,link.ids,link.canonical))fail('Unverified historical root link');
 return {graph,nested,exists};
}
export function prepareM004ConfigChange({owner,cloud,expectedStamp,expectedRevision,candidate}={}){
 if(!cloud||cloud.user_id!==owner||typeof expectedStamp!=='string'||!expectedStamp||cloud.updated_at!==expectedStamp)fail('Cloud owner or timestamp conflict');
 const current=readM004Config(cloud.config,owner);
 const next=compareNestedRevision(current.nested,candidate,owner,expectedRevision);
 const config={...copy(cloud.config),[FIELD]:next};
 readM004Config(config,owner);
 if(JSON.stringify(config).length>5000000)fail('Configuration size limit');
 return {owner,expectedStamp,expectedRevision,config};
}
export function verifyM004ConfigReadback({owner,prepared,row}={}){
 try{
  if(prepared?.owner!==owner||row?.user_id!==owner||typeof row.updated_at!=='string'||!row.updated_at||row.updated_at===prepared.expectedStamp)return false;
  const v=readM004Config(row.config,owner);
  return v.exists&&stable(row.config)===stable(prepared.config);
 }catch{return false}
}
// Conservative new-client decision only; old deployed clients do not run it.
export function assessM004ConfigReplacement({owner,current,incoming}={}){
 try{
  const a=readM004Config(current,owner),b=readM004Config(incoming,owner);
  if(!a.exists)return {safe:true,reason:'no-existing-extension'};
  if(!b.exists)return {safe:false,reason:'missing-extension'};
  if(stable(a.nested)===stable(b.nested))return {safe:true,reason:'extension-preserved'};
  return {safe:false,reason:'explicit-nested-revision-required'};
 }catch{return {safe:false,reason:'invalid-config'}}
}

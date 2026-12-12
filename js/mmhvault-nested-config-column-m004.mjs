/* M004 separate-column adapter. Pure, unmounted candidate, not an authorization boundary. */
import {legacyHierarchy,emptyHierarchy,normalizePersistedHierarchy} from './mmhvault-v11-manage-hierarchy-model.mjs?v=0.16.2';
import {readM004Config} from './mmhvault-nested-config-compat-m004.mjs';
import {compareNestedRevision} from './mmhvault-nested-persistence-m004.mjs';
const fail=m=>{throw Error(m)};
const stable=x=>JSON.stringify(x,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const stamp=x=>typeof x==='string'&&x.length>0&&Number.isFinite(Date.parse(x));
export function readM004Column(row,owner,{legacyHistory=false}={}){
 if(!owner||row?.user_id!==owner||!stamp(row.updated_at)||!row.config||!Object.hasOwn(row,'subcategories_m004'))fail('Unverified configuration row or column unavailable');
 if(Object.hasOwn(row.config,'txSubcategoriesM004'))fail('Ambiguous legacy extension');
 // Pre-V11 configurations can have valid legacy categories without a stored
 // graph. Derive as the existing controller does; do not repair malformed
 // persisted graphs or an existing nested extension.
 let raw=row.config,bootstrap=false;
 if(raw.txHierarchyV11==null&&row.subcategories_m004===null){
  if(typeof raw!=='object'||Array.isArray(raw)||raw.ownerId&&raw.ownerId!==owner)fail('Configuration owner mismatch');
  const f=raw.txFieldsV12,hasLegacy=!f||f.version!==1||['type','transaction','category'].some(k=>Array.isArray(f[k])&&f[k].length>0);
  const graph=!hasLegacy&&legacyHistory!==true?emptyHierarchy(owner):legacyHierarchy(owner,hasLegacy?raw:{...raw,txFieldsV12:null});
  raw={...raw,txHierarchyV11:normalizePersistedHierarchy(graph,owner)};bootstrap=true;
 }
 const config=row.subcategories_m004===null?raw:{...raw,txSubcategoriesM004:row.subcategories_m004};
 return {...readM004Config(config,owner),stamp:row.updated_at,bootstrap};
}
export function prepareM004ColumnChange({owner,row,expectedStamp,expectedRevision,candidate,legacyHistory=false}={}){
 const current=readM004Column(row,owner,{legacyHistory});
 if(current.stamp!==expectedStamp)fail('Cloud timestamp conflict');
 const next=compareNestedRevision(current.nested,candidate,owner,expectedRevision);
 const patch={subcategories_m004:next};
 // Only the first explicit save persists the derived hierarchy. All other
 // configuration keys are copied unchanged; the transport retains owner/CAS.
 if(current.bootstrap)patch.config={...row.config,txHierarchyV11:current.graph};
 readM004Column({...row,...patch},owner);
 return {owner,expectedStamp,expectedRevision,expectedNull:!current.exists,patch,baseConfig:JSON.parse(JSON.stringify(row.config))};
}
export function verifyM004ColumnReadback({owner,prepared,row}={}){
 try{
 const current=readM004Column(row,owner);
 return prepared?.owner===owner&&current.exists&&current.stamp!==prepared.expectedStamp&&stable(row.config)===stable(prepared.patch.config??prepared.baseConfig)&&stable(current.nested)===stable(prepared.patch.subcategories_m004);
 }catch{return false}
}

/* M004 separate-column adapter. Pure, unmounted candidate, not an authorization boundary. */
import {readM004Config} from './mmhvault-nested-config-compat-m004.mjs';
import {compareNestedRevision} from './mmhvault-nested-persistence-m004.mjs';
const fail=m=>{throw Error(m)};
const stable=x=>JSON.stringify(x,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const stamp=x=>typeof x==='string'&&x.length>0&&Number.isFinite(Date.parse(x));
export function readM004Column(row,owner){
 if(!owner||row?.user_id!==owner||!stamp(row.updated_at)||!row.config||!Object.hasOwn(row,'subcategories_m004'))fail('Unverified configuration row or column unavailable');
 if(Object.hasOwn(row.config,'txSubcategoriesM004'))fail('Ambiguous legacy extension');
 const config=row.subcategories_m004===null?row.config:{...row.config,txSubcategoriesM004:row.subcategories_m004};
 return {...readM004Config(config,owner),stamp:row.updated_at};
}
export function prepareM004ColumnChange({owner,row,expectedStamp,expectedRevision,candidate}={}){
 const current=readM004Column(row,owner);
 if(current.stamp!==expectedStamp)fail('Cloud timestamp conflict');
 const next=compareNestedRevision(current.nested,candidate,owner,expectedRevision);
 readM004Column({...row,subcategories_m004:next},owner);
 return {owner,expectedStamp,expectedRevision,expectedNull:!current.exists,patch:{subcategories_m004:next},baseConfig:JSON.parse(JSON.stringify(row.config))};
}
export function verifyM004ColumnReadback({owner,prepared,row}={}){
 try{
 const current=readM004Column(row,owner);
 return prepared?.owner===owner&&current.exists&&current.stamp!==prepared.expectedStamp&&stable(row.config)===stable(prepared.baseConfig)&&stable(current.nested)===stable(prepared.patch.subcategories_m004);
 }catch{return false}
}

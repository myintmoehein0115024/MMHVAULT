/* M004 synthetic-only read projection for an already-confirmed column state.
 * No writes, native APP mount, network, financial arithmetic changes or authorization.
 * Null means hide nested decoration; the original financial view remains authoritative.
 * The host must invalidate its generation and snapshot whenever owner/config/ledger changes. */
import {readM004Column} from './mmhvault-nested-config-column-m004.mjs';
import {reviewNestedLifecycle} from './mmhvault-nested-lifecycle-m004.mjs';
import {nestedFinancialRollup} from './mmhvault-nested-reporting-m004.mjs';
const copy=x=>JSON.parse(JSON.stringify(x));
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function createM004FinancialProjection({enabled=false,scope,read}={}){
 if(enabled!==true)return Object.freeze({enabled:false,prepare:()=>null,dispose(){}});
 if(typeof scope!=='function'||typeof read!=='function')throw Error('Explicit isolated financial source required');
 let disposed=false;
 function identity(){
  if(disposed)return null;
  const s=scope();
  if(s?.syntheticOnly!==true||s.isolatedWorkspace!==true||s.realSession!==false||s.ready!==true||s.pending!==false||s.conflict||typeof s.owner!=='string'||!s.owner.startsWith('synthetic-')||s.configOwner!==s.owner||!Number.isSafeInteger(s.generation)||s.generation<0)return null;
  return {owner:s.owner,generation:s.generation};
 }
 function prepare(reportScope){
  try{
   const initial=identity();if(!initial)return null;
   const bounds=copy(reportScope),input=read();
   if(input?.syntheticOnly!==true||input.owner!==initial.owner||input.generation!==initial.generation)return null;
   const snap=input.snapshot,live=()=>equal(identity(),initial)&&snap?.owner===initial.owner&&snap.ready===true&&snap.isCurrent?.()===true;
   if(!live()||!Array.isArray(snap.rows))return null;
   const column=readM004Column(copy(input.row),initial.owner);
   // Capture one owner-bound row set, including out-of-period rows; missing rows
   // in a filtered snapshot are not deletion evidence.
   const rows=copy(snap.rows),snapshot={...snap,rows,isCurrent:live};
   const review=reviewNestedLifecycle({owner:initial.owner,graph:column.graph,nested:column.nested,rows,historyComplete:false});
   if(!live()||review.status!=='reviewed')return null;
   const result=nestedFinancialRollup({owner:initial.owner,snapshot,graph:column.graph,nested:column.nested,scope:bounds});
   if(!live()||result?.status!=='complete')return null;
   const verified=new Map(review.verified.map(r=>[r.recordId,r]));
   for(const r of result.rows){
    const link=verified.get(r.id);
    if(r.status==='verified'&&(!link||!equal(r.root,link.ids)||!equal(r.path,link.path)||r.group!==link.canonical.group||r.category!==link.canonical.category))return null;
    if(link&&r.status!=='verified')return null;
   }
   return live()?{status:'ready',owner:initial.owner,generation:initial.generation,stamp:column.stamp,revision:column.nested.revision,rollup:copy(result)}:null;
  }catch{return null}
 }
 return Object.freeze({enabled:true,prepare,dispose(){disposed=true}});
}

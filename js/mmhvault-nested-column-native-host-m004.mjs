/* M004 shared Manage/Transaction host candidate.
 * Existing V11 anchors, isolated synthetic workspace only. Never mount on live APP.
 * The native submit guard must also be consulted by the original capture listener
 * BEFORE any ledger side effect. This module neither saves nor links a transaction.
 */
import {mountM004ManageView} from './mmhvault-nested-manage-view-m004.mjs';
import {mountM004TransactionSelect} from './mmhvault-nested-transaction-select-m004.mjs';
const off=()=>Object.freeze({enabled:false,sync:()=>false,dispose:()=>{},capture:()=>({status:'disabled'}),blocksNativeSubmit:()=>false});
export function createM004ColumnNativeHost({enabled=false,document:doc,port,scope,readRoot,newId}={}){
 if(enabled!==true)return off();
 if(!doc||port?.enabled!==true||typeof scope!=='function'||typeof readRoot!=='function'||typeof newId!=='function'||!['view','refresh','change','recover','acceptReviewed'].every(k=>typeof port[k]==='function'))throw Error('Isolated M004 host required');
 let mounted=null,disposed=false,guardedForm=null;
 const context=()=>{
  const s=scope();
  return s?.syntheticOnly===true&&s.isolatedWorkspace===true&&s.realSession===false&&s.ready===true&&!s.conflict&&typeof s.owner==='string'&&s.owner.startsWith('synthetic-')&&s.owner===s.configOwner&&Number.isSafeInteger(s.generation)&&s.generation>=0?{owner:s.owner,generation:s.generation}:null;
 };
 const same=(a,b)=>!!a&&!!b&&a.owner===b.owner&&a.generation===b.generation;
 const blocked=()=>({status:'unavailable',editable:false,busy:false,pending:false,snapshot:null,reason:''});
 const block=e=>{e.preventDefault();e.stopImmediatePropagation()};
 function releaseForm(){if(guardedForm){guardedForm.removeEventListener('submit',block,true);guardedForm=null}}
 function guardForm(form){if(guardedForm===form)return;releaseForm();form.addEventListener('submit',block,true);guardedForm=form}
 function detach(){
  const m=mounted;mounted=null;if(!m)return;
  try{m.manager?.dispose()}finally{try{m.entry?.dispose()}finally{m.manageSlot.remove();m.entrySlot.remove()}}
 }
 function dispose(){disposed=true;try{detach()}finally{releaseForm()}}
 function fixtureForm(){const f=doc.getElementById('txForm');return f?.ownerDocument===doc&&f.isConnected&&f.getAttribute('data-m004-fixture-only')==='true'?f:null}
 function anchors(){
  const form=fixtureForm(),category=doc.getElementById('txCategory'),panel=doc.getElementById('mmhManagerCategoriesPanelV445'),anchor=category?.closest('label');
  // Explicit fixture-only marker; not a production activation switch.
  if(!form||!category||!anchor||!panel||form.getAttribute('data-m004-fixture-only')!=='true'||!form.contains(category)||!form.contains(anchor)||panel.closest('form')||!anchor.parentNode||[form,category,anchor,panel].some(n=>n.ownerDocument!==doc||!n.isConnected))return null;
  return {form,category,anchor,panel};
 }
 function matches(m,a){return !!a&&m.form===a.form&&m.category===a.category&&m.anchor===a.anchor&&m.panel===a.panel&&m.entrySlot.isConnected&&m.manageSlot.isConnected&&m.entrySlot.parentNode===a.anchor.parentNode&&a.anchor.nextElementSibling===m.entrySlot&&m.manageSlot.parentNode===a.panel}
 function present(m){return !disposed&&mounted===m&&same(context(),m.scope)&&matches(m,anchors())}
 function sync(){
  if(disposed)return false;
  try{
   const f=fixtureForm();
   if(f)guardForm(f);else releaseForm();
   const s=context(),a=anchors();
   // In a fixture, block native form writes even while identity is unavailable
   // or view slots cannot mount. Never attach to an ordinary production form.
   if(!s||!a){detach();return false}
   if(mounted&&(!same(mounted.scope,s)||!matches(mounted,a)))detach();
   if(mounted){mounted.manager.refresh();mounted.entry.refresh();return true}
   const slot=(id)=>{if(doc.getElementById(id))throw Error('M004 slot collision');const n=doc.createElement('section');n.id=id;n.className='m004-native-slot';n.setAttribute('data-m004-synthetic','');return n};
   const m={...a,scope:s,manageSlot:slot('mmhM004ColumnManage'),entrySlot:slot('mmhM004ColumnEntry'),manager:null,entry:null};
   mounted=m;a.panel.append(m.manageSlot);a.anchor.after(m.entrySlot);
   const view=()=>present(m)?port.view():blocked();
   const call=(name)=>async(...args)=>{
    if(!present(m))throw Error('M004 host changed');
    let task;
    try{task=port[name](...args);if(present(m))m.entry?.refresh();return await task}
    finally{if(present(m))m.entry?.refresh()}
   };
   const facade=Object.freeze({enabled:true,view,refresh:call('refresh'),change:call('change'),recover:call('recover'),acceptReviewed:call('acceptReviewed')});
   m.manager=mountM004ManageView({host:m.manageSlot,port:facade,newId:()=>{if(!present(m))throw Error('M004 host changed');return newId()}});
   m.entry=mountM004TransactionSelect({host:m.entrySlot,port:facade,readRoot:()=>present(m)?readRoot():null});
   return true;
  }catch{detach();return false}
 }
 function capture(){
  if(!mounted||!present(mounted))return {status:'unavailable'};
  return mounted.entry.capture();
 }
 return Object.freeze({enabled:true,sync,dispose,capture,
  // Fixture ONLY; original app's capture listener must honor this before saving.
  blocksNativeSubmit:()=>!disposed&&!!guardedForm});
}

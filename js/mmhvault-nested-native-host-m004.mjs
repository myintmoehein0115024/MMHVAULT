/* Shared native V11 host placement and cleanup for M004.
 * The live APP constructs this with a disabled bridge. Only a separate,
 * explicitly synthetic workspace can mount controls in this revision.
 */
import {mountM004HostFields} from './mmhvault-nested-app-m004.mjs';
const off=()=>Object.freeze({enabled:false,sync:()=>false,dispose:()=>{},blocksNativeSubmit:()=>false});
export function createM004NativeHost({bridge,document:doc,scope,readRows=()=>[],onError=()=>{}}={}){
 if(!bridge?.enabled)return off();
 if(!doc||typeof scope!=='function'||typeof bridge.blocksNativeSubmit!=='function'||!bridge.blocksNativeSubmit())throw Error('Isolated synthetic host required');
 let mounted=null,disposed=false;
 const context=()=>{const s=scope();return s?.syntheticOnly===true&&s?.isolatedWorkspace===true&&typeof s.owner==='string'&&s.owner.startsWith('synthetic-')&&s.configOwner===s.owner&&!s.realSession?s:null};
 const error=e=>{try{onError(e)}catch{}};
 function detach(){
  if(!mounted)return;const m=mounted;mounted=null;
  m.form.removeEventListener('submit',m.block,true);
  try{m.stop?.()}finally{for(const slot of m.slots)slot.remove()}
 }
 function dispose(){disposed=true;detach()}
 function sync(){
  if(disposed)return false;
  try{
   const s=context();if(!s){detach();return false}
   const form=doc.getElementById('txForm'),category=doc.getElementById('txCategory'),panel=doc.getElementById('mmhManagerCategoriesPanelV445'),list=doc.getElementById('txList'),anchor=category?.closest('label');
   if(!form||!anchor||!form.contains(category)||!panel||!list||!form.contains(anchor)||!anchor.parentNode||!list.parentNode||[form,category,panel,list].some(n=>n.ownerDocument!==doc)){
    detach();return false;
   }
   // No mutation of native select options or existing form values.
   const view=bridge.view();if(!view||view.owner!==s.owner){detach();return false}
   if(mounted&&(mounted.owner!==s.owner||mounted.form!==form||mounted.anchor!==anchor||mounted.panel!==panel||mounted.list!==list||mounted.slots.some(n=>!n.isConnected)))detach();
   if(!mounted){
    const slots=['mmhM004NativeEntry','mmhM004NativeManage','mmhM004NativeHistory'].map(id=>{
     if(doc.getElementById(id))throw Error('M004 host collision');
     const n=doc.createElement('section');n.id=id;n.className='m004-native-slot';n.setAttribute('data-m004-synthetic','');return n;
    });
    slots[0].className+=' m004-native-entry';slots[1].className+=' m004-native-manage';slots[2].className+=' m004-native-history';
    const block=e=>{e.preventDefault();e.stopImmediatePropagation()};
    // Block native writes before mounting even if a render fails.
    form.addEventListener('submit',block,true);
    mounted={owner:s.owner,form,anchor,panel,list,slots,block,stop:null};
    anchor.after(slots[0]);panel.append(slots[1]);list.after(slots[2]);
    mounted.stop=mountM004HostFields({bridge,host:slots[0],managerHost:slots[1],historyHost:slots[2],
      readRows:()=>{const now=context();if(!now||now.owner!==s.owner)return [];const rows=readRows();if(!Array.isArray(rows)||rows.some(r=>r?.user_id!==s.owner))return [];return rows},onError:error});
   }else mounted.stop?.refresh?.();
   return true;
  }catch(e){detach();error(e);return false}
 }
 return {enabled:true,sync,dispose,blocksNativeSubmit:()=>!!mounted};
}

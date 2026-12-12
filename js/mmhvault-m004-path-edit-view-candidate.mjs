/* Edit-only adapter over the existing V2 Add Transaction selector.
 * No automatic path replacement: opening the picker is not a save intent.
 * A confirmed draft is consumed only by the existing edit submit pipeline.
 */
import {mountM004TransactionSelect} from './mmhvault-nested-transaction-select-m004.mjs';
import {readM004NativeEntry} from './mmhvault-m004-native-entry-save.mjs?v=m004-r2-compat';
const clone=x=>JSON.parse(JSON.stringify(x));
const key=x=>JSON.stringify([x?.type,x?.transaction,x?.category]);
export function mountM004PathEditView({enabled=false,host,port,owner,row,isCurrent,readCanonical}={}){
 if(enabled!==true||!host?.ownerDocument||typeof isCurrent!=='function'||typeof readCanonical!=='function')return null;
 const id=typeof row?.id==='number'&&Number.isSafeInteger(row.id)&&row.id>0?String(row.id):row?.id;
 const displayed={...row,id},prior=readM004NativeEntry({owner,row:displayed});
 if(prior.status!=='verified-path')return null;
 const d=host.ownerDocument,entry=prior.entry;
 const el=(tag,text)=>{const n=d.createElement(tag);if(text!==undefined)n.textContent=text;return n};
 const button=(text,fn)=>{const b=el('button',text);b.type='button';b.className='btn';b.addEventListener('click',fn);return b};
 const sameCanonical=()=>{const c=readCanonical();return c?.type===entry.canonical.type&&c.group===entry.canonical.group&&c.category===entry.canonical.category};
 let active=true,picker=null,draft=null,choosing=false;
 const current=()=>active&&host.isConnected&&isCurrent()===true&&sameCanonical();
 function closePicker(){picker?.dispose();picker=null;choosing=false}
 function render(){
  closePicker();host.replaceChildren();
  const summary=el('p',draft?'Selected: '+draft.path.map(n=>n.name).join(' / '):'Saved: '+entry.path.map(n=>n.name).join(' / '));summary.className='m004-v2-status';host.append(summary);
  host.append(button('Change subcategory',open));
  if(draft)host.append(button('Keep saved path',()=>{if(current()){draft=null;render()}}));
 }
 function open(){
  if(!current())return;
  const v=port.view();if(!v?.editable||!v.snapshot?.roots.some(r=>key(r.ids)===key(entry.ids)&&r.nodes.some(n=>!n.archived&&n.parent===null)))return;
  draft=null;closePicker();choosing=true;host.replaceChildren();
  const slot=el('div');slot.className='m004-v2-fields';host.append(el('p','Choose a new subcategory path'),slot);
  picker=mountM004TransactionSelect({host:slot,port,readRoot:()=>current()?entry.ids:null});
  host.append(button('Use selected path',()=>{
   if(!choosing||!current())return;
   const next=picker.capture();
   if(next.status!=='selection-only'||!next.path.length){picker.refresh();return}
   draft=clone(next);render();
  }),button('Cancel path change',()=>{if(active){draft=null;render()}}));
 }
 render();
 return Object.freeze({request(){
  if(!draft&&!choosing)return {status:'unchanged'};
  if(!current()||choosing)return {status:'review-required'};
  const v=port.view(),s=v?.snapshot;
  if(!v?.editable||s?.ticket!==draft.ticket||s?.stamp!==draft.stamp||s?.revision!==draft.revision)return {status:'review-required'};
  return {status:'selection-only',displayedRow:clone(displayed),selection:clone(draft)};
 },dispose(){active=false;draft=null;closePicker();host.replaceChildren()}});
}

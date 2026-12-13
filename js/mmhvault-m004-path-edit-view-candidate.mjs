/* R19 edit-only V2 path selector. Opening an editor never changes its saved path.
 * Drafts use the same owner, canonical root, revision and ticket checks as R9.
 * No network/storage; the existing edit submission remains authoritative. */
import {readM004NativeEntry} from './mmhvault-m004-native-entry-save.mjs?v=m004-r2-compat';
const clone=x=>JSON.parse(JSON.stringify(x));
const key=x=>JSON.stringify([x?.type,x?.transaction,x?.category]);
const pathKey=p=>JSON.stringify(p.map(n=>n.id));
export function mountM004PathEditView({enabled=false,host,port,owner,row,isCurrent,readCanonical}={}){
 if(enabled!==true||!host?.ownerDocument||typeof isCurrent!=='function'||typeof readCanonical!=='function')return null;
 const id=typeof row?.id==='number'&&Number.isSafeInteger(row.id)&&row.id>0?String(row.id):row?.id;
 const displayed={...row,id},prior=readM004NativeEntry({owner,row:displayed});
 if(prior.status!=='verified-path')return null;
 const d=host.ownerDocument,entry=prior.entry;
 const el=(tag,text)=>{const n=d.createElement(tag);if(text!==undefined)n.textContent=text;return n};
 const sameCanonical=()=>{const c=readCanonical();return c?.type===entry.canonical.type&&c.group===entry.canonical.group&&c.category===entry.canonical.category};
 let active=true,draft=null,epoch=0,disposers=[];
 const current=()=>active&&host.isConnected&&isCurrent()===true&&sameCanonical();
 const snapshot=()=>{if(!current())return null;const v=port.view(),s=v?.snapshot,r=s?.roots?.find(r=>key(r.ids)===key(entry.ids));return v?.editable&&Number.isSafeInteger(s?.ticket)&&r?{s,r}:null};
 const matches=(a,b)=>a?.ticket===b?.ticket&&a?.stamp===b?.stamp&&a?.revision===b?.revision;
 const children=(r,parent)=>r.nodes.filter(n=>n.parent===parent&&!n.archived).sort((a,b)=>a.order-b.order||a.id.localeCompare(b.id));
 function cleanup(){const old=disposers;disposers=[];for(const fn of old)try{fn()}catch{}}
 function render(){
  if(!active)return;
  const e=++epoch;cleanup();host.replaceChildren();host.classList.add('m004-r19-path-edit');
  const v=snapshot(),selected=draft?.path||entry.path;
  if(!v){const p=el('p','Saved path: '+entry.path.map(n=>n.name).join(' - '));p.className='m004-v2-status';host.append(p);if(draft)host.append(el('p','Classification changed. Restore the saved classification or reopen the editor.'));appendReset();return;}
  const slot=el('div');slot.className='m004-r19-edit-fields';host.append(slot);
  let parent=null;
  for(let i=0;i<64;i++){
   const options=children(v.r,parent),saved=selected[i];
   if(!options.length&&!saved)break;
   const wrapper=el('div'),label=el('label'),select=el('select');
   wrapper.className='m004-r19-edit-field';label.className='m004-v2-field';
   const title=i===0?'Subcategory':'Subcategory '+(i+1);
   select.setAttribute('aria-label',title);
   if(!saved){const o=el('option','Select subcategory');o.value='';o.disabled=true;select.append(o);}
   if(saved&&!options.some(n=>n.id===saved.id)){const o=el('option',saved.name+' · historical');o.value=saved.id;o.disabled=true;select.append(o);}
   for(const n of options){const o=el('option',n.name);o.value=n.id;select.append(o);}
   select.value=saved?.id||'';select.disabled=!options.length;
   label.append(el('span',title),select);wrapper.append(label);slot.append(wrapper);
   const parentAtLevel=parent;
   select.addEventListener('change',()=>{
    if(e!==epoch||!current())return;
    const fresh=snapshot();
    if(!fresh||!matches(fresh.s,v.s)){render();return}
    const next=children(fresh.r,parentAtLevel).find(n=>n.id===select.value);if(!next){render();return}
    const ids=[...selected.slice(0,i).map(n=>n.id),next.id],path=[];
    let p=null;
    for(const choice of ids){const n=children(fresh.r,p).find(x=>x.id===choice);if(!n){render();return}path.push({id:n.id,name:n.name});p=n.id}
    // Only explicit user selection may extend/change the original path.
    for(let k=path.length;k<64;k++){const n=children(fresh.r,p)[0];if(!n)break;path.push({id:n.id,name:n.name});p=n.id}
    draft=pathKey(path)===pathKey(entry.path)?null:{status:'selection-only',ticket:fresh.s.ticket,revision:fresh.s.revision,stamp:fresh.s.stamp,ids:{...fresh.r.ids},path};
    render();
   });
   try{const dispose=d.defaultView?.MMHM004PickerR4?.mount(select);if(typeof dispose==='function')disposers.push(dispose)}catch{}
   if(!saved)break;parent=saved.id;
  }
  if(!slot.children.length){slot.remove();host.append(el('p','Saved path: '+entry.path.map(n=>n.name).join(' - ')))}
  appendReset();
 }
 function appendReset(){if(!draft)return;const b=el('button','Keep saved path');b.type='button';b.className='btn m004-r19-reset';b.addEventListener('click',()=>{if(active&&host.isConnected&&isCurrent()===true){draft=null;render()}});host.append(b)}
 const form=host.closest('form');
 const canonicalChange=e=>{if(['eType','eGroup','eCat'].includes(e.target?.id))render()};
 form?.addEventListener('change',canonicalChange);render();
 return Object.freeze({request(){
  if(!draft)return {status:'unchanged'};
  const v=snapshot();if(!v||!matches(v.s,draft))return {status:'review-required'};
  return {status:'selection-only',displayedRow:clone(displayed),selection:clone(draft)};
 },dispose(){active=false;draft=null;epoch++;cleanup();form?.removeEventListener('change',canonicalChange);host.replaceChildren()}});
}

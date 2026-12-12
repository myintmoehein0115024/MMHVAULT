/* Display/selection candidate only. No transaction submission, storage or network.
 * Host must refresh on root/session change, dispose before remount, and separately
 * validate a confirmed transaction intent before any future metadata write. */
const key=x=>x&&['type','transaction','category'].every(k=>typeof x[k]==='string'&&x[k])?JSON.stringify([x.type,x.transaction,x.category]):'';
export function mountM004TransactionSelect({host,port,readRoot}={}){
 if(port?.enabled!==true)return Object.freeze({refresh:()=>{},capture:()=>({status:'disabled'}),dispose:()=>{}});
 if(!host?.ownerDocument||typeof readRoot!=='function'||typeof port.view!=='function')throw Error('Selection host unavailable');
 const d=host.ownerDocument,el=(tag,text)=>{const n=d.createElement(tag);if(text!==undefined)n.textContent=text;return n};
 let active=true,epoch=0,ticket=null,rootKey='',ids=[],rendered=null;
 let pickerDisposers=[];
 const clearPickers=()=>{const old=pickerDisposers;pickerDisposers=[];for(const dispose of old)try{dispose()}catch{}};
 function inspect(){
  const v=port.view(),s=v.snapshot,r=readRoot(),k=key(r);
  if(!active||!v.editable||!s||!Number.isSafeInteger(s.ticket)||!k){ticket=null;rootKey='';ids=[];return null}
  const root=s.roots.find(x=>key(x.ids)===k);
  if(!root){ticket=null;rootKey='';ids=[];return null}
  if(ticket!==s.ticket||rootKey!==k){ticket=s.ticket;rootKey=k;ids=[]}
  const children=parent=>root.nodes.filter(n=>n.parent===parent&&!n.archived).sort((a,b)=>a.order-b.order||a.id.localeCompare(b.id));
  let parent=null;const selected=[],levels=[];
  for(const id of ids.slice(0,64)){
   const options=children(parent),n=options.find(x=>x.id===id);
   if(!n)break;levels.push({options,value:n.id});selected.push(n);parent=n.id;
  }
  ids=selected.map(n=>n.id);
  const options=children(parent);if(options.length&&levels.length<64)levels.push({options,value:''});
  return {s,root,levels,selected};
 }
 function render(){
  if(!active)return;const e=++epoch;rendered=null;clearPickers();host.replaceChildren();host.hidden=false;
  let data;try{data=inspect()}catch{data=null}
  if(!data){const p=el('p','Subcategories unavailable. Reload configuration.');p.className='m004-v2-status';p.setAttribute('role','status');host.append(p);return}
  const oldTicket=ticket,oldRoot=rootKey,oldIds=JSON.stringify(ids);
  rendered={ticket:oldTicket,root:oldRoot,ids:oldIds};
  if(!data.levels.length){host.hidden=true;return}
  data.levels.forEach((level,i)=>{
   const wrapper=el('div'),label=el('label'),select=el('select');wrapper.className='m004-r4-select-field'+(data.levels.length%2===1&&i===data.levels.length-1?' m004-r4-odd-last':'');
   for(const n of level.options){const o=el('option',n.name);o.value=n.id;select.append(o)}
   select.value=level.value;if(!level.value)select.selectedIndex=-1;select.setAttribute('aria-label',i===0?'Subcategory (optional)':'Subcategory '+(i+1));select.dataset.mmhP25Placeholder='Select subcategory';label.className='m004-v2-field';label.append(el('span',i===0?'Subcategory (optional)':'Subcategory '+(i+1)),select);wrapper.append(label);host.append(wrapper);if(!level.value){const hint=el('span','Select subcategory');hint.className='m004-r4-select-hint';hint.setAttribute('aria-hidden','true');wrapper.append(hint)}
   if(level.value){const clear=el('button','×');clear.type='button';clear.className='m004-r4-clear';clear.setAttribute('aria-label','Clear subcategory level '+(i+1));clear.title='Clear subcategory';clear.addEventListener('click',()=>{if(!active||e!==epoch)return;let fresh;try{fresh=inspect()}catch{fresh=null}if(!fresh||ticket!==oldTicket||rootKey!==oldRoot||JSON.stringify(ids)!==oldIds){render();return}ids=ids.slice(0,i);render()});wrapper.append(clear)}
   select.addEventListener('change',()=>{
    if(!active||e!==epoch)return;
    let fresh;try{fresh=inspect()}catch{fresh=null}
    if(!fresh||ticket!==oldTicket||rootKey!==oldRoot||JSON.stringify(ids)!==oldIds){render();return}
    const value=select.value,row=fresh.levels[i];
    if(!row||value&&!row.options.some(n=>n.id===value)){render();return}
    ids=[...ids.slice(0,i),...(value?[value]:[])];render();
   });
   try{const dispose=d.defaultView?.MMHM004PickerR4?.mount(select);if(typeof dispose==='function')pickerDisposers.push(dispose)}catch{/* native select remains the fallback */}
  });
 }
 function capture(){
  if(!active)return {status:'unavailable'};
  let x;try{x=inspect()}catch{rendered=null;return {status:'unavailable'}}
  if(!x||!rendered||rendered.ticket!==ticket||rendered.root!==rootKey||rendered.ids!==JSON.stringify(ids)){rendered=null;return {status:'review-required'}};
  // Consume this rendered selection once; a fresh render is required for another capture.
  rendered=null;
  return {status:'selection-only',ticket,revision:x.s.revision,stamp:x.s.stamp,ids:{...x.root.ids},path:x.selected.map(n=>({id:n.id,name:n.name}))};
 }
 render();
 return Object.freeze({refresh:render,capture,dispose(){active=false;epoch++;ids=[];rendered=null;clearPickers();host.replaceChildren()}});
}

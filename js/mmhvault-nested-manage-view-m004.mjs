/* Independent Manage renderer. Not mounted in app.html.
 * Host must call refresh on identity/config changes and dispose on unmount.
 * No native form submit, database calls, or financial record writes. */
const key=x=>JSON.stringify([x.type,x.transaction,x.category]);
const messages={
 unloaded:'Load subcategories',ready:'Configuration loaded',verified:'Saved successfully',
 conflict:'Configuration changed. Reload before editing.',pending:'Confirmation pending. Do not submit again.',
 'review-required':'Review current configuration. The previous save is not confirmed.',
 reconciled:'Current configuration accepted. Previous save outcome was not confirmed.',
 unavailable:'Subcategories unavailable'
};
export function mountM004ManageView({host,port,newId}={}){
 if(port?.enabled!==true)return Object.freeze({refresh:()=>{},dispose:()=>{}});
 if(!host?.ownerDocument||typeof newId!=='function'||!['view','refresh','change','recover','acceptReviewed'].every(k=>typeof port[k]==='function'))throw Error('Manage host unavailable');
 const d=host.ownerDocument;
 let active=true,renderId=0,running=false,rootKey='',nodeId='',lastTicket=null,localError=false;
 const el=(tag,label)=>{const n=d.createElement(tag);if(label!==undefined)n.textContent=label;return n};
 const field=(label,input)=>{const n=el('label');n.className='m004-v2-field';n.append(el('span',label),input);return n};
 function render(){
  if(!active)return;
  const version=++renderId;
  host.replaceChildren();
  let v;try{v=port.view()}catch{host.append(el('p',messages.unavailable));return}
  const snap=v.snapshot;
  if(lastTicket!==v.viewTicket){rootKey='';nodeId='';lastTicket=v.viewTicket??null;localError=false}
  const details={'mfa-required':'Complete MFA verification and reload.','session-mismatch':'Sign in again to verify your account.','configuration-missing':'Cloud configuration has not loaded. Reload configuration.','configuration-request':'Cloud configuration could not be read. Reload configuration.','hierarchy-missing':'Saved category structure is not available.','hierarchy-invalid':'Saved category structure needs review.','hierarchy-conflict':'Existing classification data needs review.','configuration-invalid':'Cloud configuration could not be verified.'};
  const status=el('p',running||v.busy?'Working…':localError?'Action unavailable. Reload or review before trying again.':(v.status==='unavailable'&&details[v.reason])||messages[v.status]||messages.unavailable);status.className='mmh-hier-muted m004-v2-status';status.setAttribute('role','status');const heading=el('div');heading.className='m004-v2-heading';heading.append(el('h4','Subcategories'),el('span','Linked setup'));host.append(heading,status);
  const valid=()=>active&&version===renderId&&!running&&!v.busy;
  const button=(label,fn,disabled=false)=>{
   const n=el('button',label);n.type='button';n.className='mmh-hier-btn m004-v2-action'+(label==='Add subcategory'?' m004-v2-primary':'');n.disabled=disabled||running||v.busy;
   n.addEventListener('click',async()=>{
    if(n.disabled||!valid())return;
    // Old DOM must not act after a session or snapshot transition.
    let now;try{now=port.view()}catch{render();return}
    if(!Number.isSafeInteger(v.viewTicket)||now.viewTicket!==v.viewTicket||now.snapshot?.ticket!==snap?.ticket||now.status!==v.status||now.busy){render();return}
    running=true;localError=false;
    try{const task=fn();render();await task}catch{if(active)localError=true}
    finally{running=false;if(active)render()}
   });return n;
  };
  const refresh=button('Reload configuration',()=>port.refresh(),v.pending);
  if(v.pending){host.append(button('Check save result',()=>port.recover()));}
  else if(!v.editable)host.append(refresh);
  if(!snap)return;
  const roots=snap.roots;
  if(!roots.length){host.append(el('p','No active categories'));if(v.status==='review-required')renderReview();return}
  let root=roots.find(x=>key(x.ids)===rootKey)||roots[0];rootKey=key(root.ids);
  const choose=el('select');
  for(const item of roots){const o=el('option',item.label);o.value=key(item.ids);choose.append(o)}
  choose.value=rootKey;choose.disabled=running||v.busy;
  choose.addEventListener('change',()=>{if(!valid())return;rootKey=choose.value;nodeId='';render()});
  host.append(field('Category',choose));
  const byId=new Map(root.nodes.map(n=>[n.id,n])),groups=new Map();
  for(const n of root.nodes){const a=groups.get(n.parent)||[];a.push(n);groups.set(n.parent,a)}
  for(const a of groups.values())a.sort((a,b)=>a.order-b.order||a.id.localeCompare(b.id));
  const isActive=n=>{let count=0;for(let x=n;x;x=x.parent===null?null:byId.get(x.parent)){if(x.archived||++count>64)return false}return true};
  const labels=new Map(),ordered=[];
  function walk(parent,depth){if(depth>64)return;for(const n of groups.get(parent)||[]){const label='  '.repeat(Math.min(depth,12))+n.name+(isActive(n)?'':' (Archived)');labels.set(n.id,label);ordered.push(n);walk(n.id,depth+1)}}
  walk(null,0);
  const select=el('select');const empty=el('option','Category root');empty.value='';select.append(empty);
  for(const n of ordered){const o=el('option',labels.get(n.id));o.value=n.id;select.append(o)}
  if(!byId.has(nodeId))nodeId='';
  select.value=nodeId;select.disabled=running||v.busy;select.addEventListener('change',()=>{if(valid()){nodeId=select.value;render()}});
  host.append(field('Subcategory / parent',select));
  const node=byId.get(nodeId);
  function renderReview(){
   host.append(el('p',v.reason==='candidate-state-matches'?'The proposed subcategory data matches the current state; the old save is still unconfirmed.':'The current configuration differs from the proposed change.'));
   const ack=el('input');ack.type='checkbox';host.append(field('Use the current configuration without confirming the previous save',ack));
   const accept=button('Accept current configuration',()=>{if(!ack.checked)throw Error('Acknowledgement required');return port.acceptReviewed({acknowledge:true,expectedStamp:snap.stamp,expectedRevision:snap.revision,expectedTicket:snap.ticket})},true);
   ack.addEventListener('change',()=>{if(valid())accept.disabled=!ack.checked});host.append(accept);
  }
  if(v.status==='review-required'){renderReview();return}
  if(!v.editable)return;
  const change=action=>port.change({ids:{...root.ids},action,expectedStamp:snap.stamp,expectedRevision:snap.revision,expectedTicket:snap.ticket});
  const name=el('input');name.type='text';name.maxLength=100;host.append(field(node?'New child name':'New subcategory name',name));
  host.append(button('Add subcategory',()=>change({kind:'add',id:newId(),parent:node?.id??null,name:name.value}),!!node&&!isActive(node)));
  if(!node)return;
  const rename=el('input');rename.type='text';rename.maxLength=100;rename.value=node.name;host.append(field('Name',rename));
  host.append(button('Save name',()=>change({kind:'rename',id:node.id,name:rename.value}),!isActive(node)));
  host.append(button(node.archived?'Restore':'Archive',()=>change({kind:node.archived?'restore':'archive',id:node.id}),node.archived?node.parent!==null&&!isActive(byId.get(node.parent)):!isActive(node)));
  const siblings=(groups.get(node.parent)||[]).map(n=>n.id),idx=siblings.indexOf(node.id);
  function move(delta){const ids=[...siblings];[ids[idx],ids[idx+delta]]=[ids[idx+delta],ids[idx]];return change({kind:'reorder',parent:node.parent,ids})}
  host.append(button('Move up',()=>move(-1),idx<=0||!isActive(node)),button('Move down',()=>move(1),idx>=siblings.length-1||!isActive(node)));
 }
 render();
 return Object.freeze({refresh:render,dispose(){active=false;renderId++;host.replaceChildren()}});
}

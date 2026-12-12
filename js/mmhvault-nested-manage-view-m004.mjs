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
 let active=true,renderId=0,running=false,rootKey='',nodeId='',editNodeId='',typeId='',groupId='',lastTicket=null,lastIdentity=null,localError=false;
 const collapsed=new Set();
 const deleteEnabled=port.deleteEnabled===true&&typeof port.deleteEligibility==='function';
 let eligibility=null,confirmDeleteId='',deleteMessage='';
 const clearDelete=()=>{eligibility=null;confirmDeleteId='';deleteMessage=''};
 let pickerDisposers=[];
 const clearPickers=()=>{const old=pickerDisposers;pickerDisposers=[];for(const dispose of old)try{dispose()}catch{}};
 const mountPicker=select=>{try{const dispose=d.defaultView?.MMHM004PickerR4?.mount(select);if(typeof dispose==='function')pickerDisposers.push(dispose)}catch{/* Native select fallback */}};
 const el=(tag,label)=>{const n=d.createElement(tag);if(label!==undefined)n.textContent=label;return n};
 const field=(label,input)=>{const n=el('label');n.className='m004-v2-field';n.append(el('span',label),input);return n};
 function render(){
  if(!active)return;
  const version=++renderId;
  clearPickers();host.replaceChildren();
  let v;try{v=port.view()}catch{host.append(el('p',messages.unavailable));return}
  const snap=v.snapshot;
  const identity=Number.isSafeInteger(v.identityEpoch)?v.identityEpoch:v.viewTicket;
  if(lastIdentity!==identity){rootKey='';nodeId='';editNodeId='';typeId='';groupId='';lastIdentity=identity??null;localError=false;collapsed.clear();clearDelete()}
  if(lastTicket!==v.viewTicket){lastTicket=v.viewTicket??null;localError=false;clearDelete()}
  const details={'mfa-required':'Complete MFA verification and reload.','session-mismatch':'Sign in again to verify your account.','configuration-missing':'Cloud configuration has not loaded. Reload configuration.','configuration-request':'Cloud configuration could not be read. Reload configuration.','hierarchy-missing':'Saved category structure is not available.','hierarchy-invalid':'Saved category structure needs review.','hierarchy-conflict':'Existing classification data needs review.','configuration-invalid':'Cloud configuration could not be verified.'};
  const status=el('p',running||v.busy?'Syncing…':localError?'Action unavailable. Reload or review before trying again.':(v.status==='unavailable'&&details[v.reason])||messages[v.status]||messages.unavailable);status.className='mmh-hier-muted m004-v2-status';status.setAttribute('role','status');const heading=el('div');heading.className='m004-v2-heading';heading.append(el('h4','Subcategory Settings'),status);status.dataset.busy=String(running||v.busy);host.setAttribute('aria-busy',String(running||v.busy));host.append(heading);
  const valid=()=>active&&version===renderId&&!running&&!v.busy;
  const button=(label,fn,disabled=false)=>{
   const n=el('button',label);n.type='button';n.className='mmh-hier-btn m004-v2-action'+((label==='Add subcategory'||label==='Add child category')?' m004-v2-primary':'');n.disabled=disabled||running||v.busy;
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
  else if(!v.editable&&!v.busy&&!running)host.append(refresh);
  if(!snap){if(v.busy||running){const loading=el('div','Loading subcategories…');loading.className='m004-r10-loading';host.append(loading)}return}
  const roots=snap.roots;
  if(!roots.length){host.append(el('p','No active categories'));if(v.status==='review-required')renderReview();return}
  const unique=(items,kind)=>[...new Map(items.map(r=>[r.ids[kind],r])).values()];
  const typeLabel=r=>r.typeLabel??r.label.split(' / ')[0];
  const groupLabel=r=>r.groupLabel??r.label.split(' / ')[1]??r.label;
  const categoryLabel=r=>r.categoryLabel??r.label.split(' / ').at(-1);
  const types=unique(roots,'type').sort((a,b)=>['Income','Expense','Transfer'].indexOf(typeLabel(a))-['Income','Expense','Transfer'].indexOf(typeLabel(b)));
  if(!types.some(r=>r.ids.type===typeId))typeId=types[0].ids.type;
  const tabs=el('div');tabs.className='m004-r3-types';tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Transaction type');
  for(const r of types){
   const n=el('button',typeLabel(r));n.type='button';n.className='mmh-hier-btn m004-v2-action';n.setAttribute('aria-pressed',String(typeId===r.ids.type));n.disabled=running||v.busy;
   n.addEventListener('click',()=>{if(valid()){typeId=r.ids.type;groupId='';rootKey='';nodeId='';editNodeId='';render()}});tabs.append(n);
  }
  const addBox=el('section');addBox.className='m004-r4-addbox';addBox.append(el('h4','Add New Subcategory'),tabs);host.append(addBox);
  const typeRoots=roots.filter(r=>r.ids.type===typeId),groupRoots=unique(typeRoots,'transaction');
  if(!groupRoots.some(r=>r.ids.transaction===groupId))groupId=groupRoots[0].ids.transaction;
  const groupChoose=el('select');
  for(const r of groupRoots){const o=el('option',groupLabel(r));o.value=r.ids.transaction;groupChoose.append(o)}
  groupChoose.value=groupId;groupChoose.disabled=running||v.busy;
  groupChoose.addEventListener('change',()=>{if(valid()){groupId=groupChoose.value;rootKey='';nodeId='';editNodeId='';render()}});
  if(groupRoots.length>1){const l=field('Transaction',groupChoose);l.classList.add('m004-r7-picker-field');addBox.append(l);mountPicker(groupChoose)}
  const filtered=typeRoots.filter(r=>r.ids.transaction===groupId);
  const root=filtered.find(r=>key(r.ids)===rootKey)||filtered[0];rootKey=key(root.ids);
  if(eligibility&&(eligibility.ticket!==snap.ticket||eligibility.revision!==snap.revision||eligibility.stamp!==snap.stamp||key(eligibility.ids)!==rootKey))clearDelete();
  const eligible=id=>deleteEnabled&&v.editable&&eligibility?.status==='ready'&&eligibility.eligible.includes(id)&&!root.nodes.some(n=>n.parent===id);
  const choose=el('select');
  for(const item of filtered){const o=el('option',categoryLabel(item));o.value=key(item.ids);choose.append(o)}
  choose.value=rootKey;choose.disabled=running||v.busy;
  choose.addEventListener('change',()=>{if(!valid())return;rootKey=choose.value;nodeId='';editNodeId='';render()});
  {const l=field('Category',choose);l.classList.add('m004-r7-picker-field');addBox.append(l);mountPicker(choose)}
  const byId=new Map(root.nodes.map(n=>[n.id,n])),groups=new Map();
  for(const n of root.nodes){const a=groups.get(n.parent)||[];a.push(n);groups.set(n.parent,a)}
  for(const a of groups.values())a.sort((a,b)=>a.order-b.order||a.id.localeCompare(b.id));
  const isActive=n=>{let count=0;for(let x=n;x;x=x.parent===null?null:byId.get(x.parent)){if(x.archived||++count>64)return false}return true};
  if(!byId.has(nodeId))nodeId='';if(!byId.has(editNodeId))editNodeId='';
  const tree=el('div');tree.className='m004-r3-tree m004-r7-record-list';tree.setAttribute('role','group');tree.setAttribute('aria-label','Subcategory hierarchy');
  const rootButton=el('button','+ Add to '+categoryLabel(root));rootButton.type='button';rootButton.className='mmh-hier-btn m004-v2-action';rootButton.setAttribute('aria-pressed',String(!nodeId));rootButton.disabled=running||v.busy||!v.editable;
  rootButton.addEventListener('click',()=>{if(valid()){nodeId='';editNodeId='';render();host.querySelector('.m004-r3-new-name')?.focus()}});const treeHead=el('div');treeHead.className='m004-r7-record-head';const treeTitle=el('div');treeTitle.className='m004-r7-record-title';treeTitle.append(el('h4','Subcategory List'),el('span',categoryLabel(root)+' · '+root.nodes.filter(isActive).length+' active'));treeHead.append(treeTitle,rootButton);tree.append(treeHead);
  if(deleteEnabled&&(v.editable||v.busy)&&root.nodes.length){
   const check=button('Check unused',async()=>{clearDelete();const result=await port.deleteEligibility({...root.ids});if(!active)return;let now;try{now=port.view()}catch{return}if(now.viewTicket!==v.viewTicket||now.snapshot?.ticket!==snap.ticket||rootKey!==key(root.ids))return;if(result?.status==='ready'){eligibility=result;deleteMessage=result.eligible.length?'Categories with no current references can be deleted.':'No categories verified safe to delete.'}else deleteMessage='Unable to verify deletion. Refresh before trying again.'});
   check.classList.add('m004-r10-check');check.title='Check unused categories';check.setAttribute('aria-label','Check unused categories');const tools=el('div');tools.className='m004-r10-list-tools';tools.append(check);treeHead.append(tools);if(deleteMessage){const hint=el('p',deleteMessage);hint.className='m004-v2-status';hint.setAttribute('role','status');tree.append(hint)}
  }
  if(!root.nodes.length){const empty=el('p','No subcategories yet.');empty.className='m004-r7-empty';tree.append(empty)}
  function walk(parent,depth){
   if(depth>64)return;
   for(const n of groups.get(parent)||[]){
    const row=el('div');row.className='m004-r3-node';row.style.setProperty('--m004-depth',String(Math.min(depth,6)));row.dataset.archived=String(!isActive(n));
    const branchKey=rootKey+'|'+n.id;const kids=groups.get(n.id)||[];
    if(kids.length){const toggle=el('button',collapsed.has(branchKey)?'›':'⌄');toggle.type='button';toggle.className='mmh-hier-btn m004-v2-action m004-r4-tree-toggle';toggle.setAttribute('aria-label','Toggle '+n.name);toggle.setAttribute('aria-expanded',String(!collapsed.has(branchKey)));toggle.disabled=running||v.busy;toggle.addEventListener('click',()=>{if(valid()){collapsed.has(branchKey)?collapsed.delete(branchKey):collapsed.add(branchKey);render()}});row.append(toggle)}else{const spacer=el('span');spacer.className='m004-r7-tree-spacer';spacer.setAttribute('aria-hidden','true');row.append(spacer)}
    const chooseNode=el('button',n.name+(isActive(n)?'':' (Archived)'));chooseNode.type='button';chooseNode.className='mmh-hier-btn m004-v2-action m004-r3-node-name';chooseNode.setAttribute('aria-pressed',String(nodeId===n.id));chooseNode.disabled=running||v.busy;
    chooseNode.addEventListener('click',()=>{if(valid()){nodeId=n.id;editNodeId=n.id;render()}});row.append(chooseNode);const rowActions=el('div');rowActions.className='m004-r4-actions m004-r7-row-actions';
    if(isActive(n)&&(v.editable||v.busy)&&depth<63){const plus=el('button','+');plus.type='button';plus.className='mmh-hier-btn m004-v2-action';plus.setAttribute('aria-label','Add child to '+n.name);plus.disabled=running||v.busy;plus.addEventListener('click',()=>{if(valid()){nodeId=n.id;editNodeId='';render();host.querySelector('.m004-r3-new-name')?.focus()}});rowActions.append(plus)}
    if((v.editable||v.busy)&&v.status!=='review-required'){
     const icon=(b,action,title)=>{b.dataset.m004Action=action;b.classList.add('m004-r4-icon-action');b.setAttribute('aria-label',title);b.title=title;b.textContent='';return b};
     const edit=el('button','Edit');edit.type='button';edit.className='mmh-hier-btn m004-v2-action';edit.disabled=running||v.busy||!isActive(n);
     edit.addEventListener('click',()=>{if(valid()&&!edit.disabled){nodeId=n.id;editNodeId=n.id;render();host.querySelector('.m004-r4-rename')?.focus()}});
     const archive=button(n.archived?'Restore':'Archive',()=>change({kind:n.archived?'restore':'archive',id:n.id}),n.archived?n.parent!==null&&!isActive(byId.get(n.parent)):!isActive(n));
     rowActions.append(icon(edit,'edit','Edit '+n.name),icon(archive,n.archived?'restore':'archive',(n.archived?'Restore ':'Archive ')+n.name));
     if(eligible(n.id)){
      const remove=el('button','Delete');remove.type='button';remove.className='mmh-hier-btn m004-v2-action';remove.disabled=running||v.busy;remove.addEventListener('click',()=>{if(valid()&&!remove.disabled&&eligible(n.id)){confirmDeleteId=n.id;render()}});rowActions.append(icon(remove,'delete','Delete '+n.name));
     }
    }
    row.append(rowActions);tree.append(row);
    if(confirmDeleteId===n.id&&eligible(n.id)){
     const confirm=el('div');confirm.className='m004-r10-confirm';confirm.append(el('p','Permanently delete '+n.name+'? This cannot be undone.'));
     const controls=el('div');controls.className='m004-r4-actions';const cancel=el('button','Cancel');cancel.type='button';cancel.className='mmh-hier-btn m004-v2-action';cancel.disabled=running||v.busy;cancel.addEventListener('click',()=>{if(valid()){confirmDeleteId='';render()}});
     const commit=button('Confirm delete',()=>{if(!eligible(n.id)||confirmDeleteId!==n.id)throw Error('Deletion not verified');clearDelete();return change({kind:'delete',id:n.id})});commit.dataset.m004Action='delete';controls.append(cancel,commit);confirm.append(controls);tree.append(confirm);
    }
    if(!collapsed.has(branchKey))walk(n.id,depth+1);
   }
  }
  walk(null,0);
  const node=byId.get(nodeId);
  function renderReview(){
   host.append(el('p',v.reason==='candidate-state-matches'?'The proposed subcategory data matches the current state; the old save is still unconfirmed.':'The current configuration differs from the proposed change.'));
   const ack=el('input');ack.type='checkbox';host.append(field('Use the current configuration without confirming the previous save',ack));
   const accept=button('Accept current configuration',()=>{if(!ack.checked)throw Error('Acknowledgement required');return port.acceptReviewed({acknowledge:true,expectedStamp:snap.stamp,expectedRevision:snap.revision,expectedTicket:snap.ticket})},true);
   ack.addEventListener('change',()=>{if(valid())accept.disabled=!ack.checked});host.append(accept);
  }
  if(v.status==='review-required'){host.append(tree);renderReview();return}
  if(!v.editable&&!v.busy){host.append(tree);return}
  const change=action=>port.change({ids:{...root.ids},action,expectedStamp:snap.stamp,expectedRevision:snap.revision,expectedTicket:snap.ticket});
  const addPath=el('p',root.label+(node?' / '+node.name:''));addPath.className='m004-v2-status';addBox.append(addPath);
  const name=el('input');name.type='text';name.maxLength=100;name.className='m004-r3-new-name';name.placeholder='Enter subcategory name';name.disabled=!v.editable||running||v.busy;addBox.append(field('Name',name));
  addBox.append(button(node?'Add child category':'Add subcategory',()=>change({kind:'add',id:newId(),parent:node?.id??null,name:name.value}),!!node&&!isActive(node)));host.append(tree);
  if(!node||editNodeId!==node.id)return;
  const editBox=el('section');editBox.className='m004-r4-addbox';editBox.append(el('h4','Edit '+node.name));const rename=el('input');rename.type='text';rename.className='m004-r4-rename';rename.maxLength=100;rename.value=node.name;rename.disabled=!v.editable||running||v.busy;editBox.append(field('Name',rename));const actions=el('div');actions.className='m004-r4-actions';
  actions.append(button('Save name',()=>change({kind:'rename',id:node.id,name:rename.value}),!isActive(node)));

  const siblings=(groups.get(node.parent)||[]).map(n=>n.id),idx=siblings.indexOf(node.id);
  function move(delta){const ids=[...siblings];[ids[idx],ids[idx+delta]]=[ids[idx+delta],ids[idx]];return change({kind:'reorder',parent:node.parent,ids})}
  actions.append(button('Move up',()=>move(-1),idx<=0||!isActive(node)),button('Move down',()=>move(1),idx>=siblings.length-1||!isActive(node)));editBox.append(actions);host.append(editBox);
 }
 render();
 function selectRoot(ids,parentId='',expectedTicket,mode='edit'){
  if(!active||running)return false;
  let v;try{v=port.view()}catch{return false}
  if(!v.editable||v.busy||v.pending||!v.snapshot||v.viewTicket!==expectedTicket)return false;
  const root=v.snapshot.roots.find(r=>key(r.ids)===key(ids));
  if(!root||parentId&&!root.nodes.some(n=>n.id===parentId))return false;
  typeId=root.ids.type;groupId=root.ids.transaction;rootKey=key(root.ids);nodeId=parentId;editNodeId=mode==='add'?'':parentId;
  // Reveal the chosen path without changing the persisted tree.
  const byId=new Map(root.nodes.map(n=>[n.id,n]));let n=byId.get(parentId),depth=0;
  while(n&&depth++<64){collapsed.delete(rootKey+'|'+n.id);n=byId.get(n.parent)}
  render();return true;
 }
 return Object.freeze({refresh:render,selectRoot,dispose(){active=false;renderId++;clearDelete();clearPickers();host.replaceChildren()}});
}

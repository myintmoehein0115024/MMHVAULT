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
 let eligibility=null,attempted='',checking=false,dialog=null,observer=null,queuedOpen=null,visibilityEpoch=0,wasVisible=false;
 let modalOnly=false,flowBack=null,eligibilityUpdated=null,loadingLayer=null;
 const clearLoading=()=>{loadingLayer?.remove();loadingLayer=null};
 const finishFlow=()=>{modalOnly=false;flowBack=null;queuedOpen=null;eligibilityUpdated=null;host.removeAttribute('data-m004-r14-active')};
 const clearDelete=()=>{eligibility=null;attempted=''};
 const visible=()=>host.isConnected&&(!host.getClientRects||host.getClientRects().length>0);
 const closeDialog=()=>{const old=dialog;dialog=null;eligibilityUpdated=null;if(old){try{old.close()}catch{}old.remove()}};
 const syncVisibility=()=>{const shown=visible();if(shown!==wasVisible){wasVisible=shown;visibilityEpoch++;clearDelete();if(!shown){clearLoading();closeDialog();finishFlow()}}return shown};
 let pickerDisposers=[];
 const clearPickers=()=>{const old=pickerDisposers;pickerDisposers=[];for(const dispose of old)try{dispose()}catch{}};
 const mountPicker=select=>{try{const dispose=d.defaultView?.MMHM004PickerR4?.mount(select);if(typeof dispose==='function')pickerDisposers.push(dispose)}catch{/* Native select fallback */}};
 const el=(tag,label)=>{const n=d.createElement(tag);if(label!==undefined)n.textContent=label;return n};
 // Give the existing logo a paint opportunity before starting a write.
 const paintLoading=()=>new Promise(resolve=>{
  const w=d.defaultView;
  if(!w||typeof w.requestAnimationFrame!=='function'){resolve();return}
  let done=false,first=0,second=0,timer=0;
  const finish=()=>{if(done)return;done=true;w.clearTimeout(timer);w.cancelAnimationFrame?.(first);w.cancelAnimationFrame?.(second);resolve()};
  timer=w.setTimeout(finish,120);
  first=w.requestAnimationFrame(()=>{second=w.requestAnimationFrame(finish)});
 });
 const field=(label,input)=>{const n=el('label');n.className='m004-v2-field';n.append(el('span',label),input);return n};
 function render(){
  if(!active)return;
  syncVisibility();
  const version=++renderId;
  if(dialog&&modalOnly&&!running)finishFlow();
  closeDialog();clearLoading();clearPickers();host.replaceChildren();
  let v;try{v=port.view()}catch{host.append(el('p',messages.unavailable));return}
  const snap=v.snapshot;
  const identity=Number.isSafeInteger(v.identityEpoch)?v.identityEpoch:v.viewTicket;
  if(lastIdentity!==identity){queuedOpen=null;rootKey='';nodeId='';editNodeId='';typeId='';groupId='';lastIdentity=identity??null;localError=false;collapsed.clear();clearDelete()}
  if(lastTicket!==v.viewTicket){queuedOpen=null;lastTicket=v.viewTicket??null;localError=false;clearDelete()}
  const details={'mfa-required':'Complete MFA verification and reload.','session-mismatch':'Sign in again to verify your account.','configuration-missing':'Cloud configuration has not loaded. Reload configuration.','configuration-request':'Cloud configuration could not be read. Reload configuration.','hierarchy-missing':'Saved category structure is not available.','hierarchy-invalid':'Saved category structure needs review.','hierarchy-conflict':'Existing classification data needs review.','configuration-invalid':'Cloud configuration could not be verified.'};
  const status=el('p',running||v.busy?'Syncing…':localError?'Action unavailable. Reload or review before trying again.':(v.status==='unavailable'&&details[v.reason])||messages[v.status]||messages.unavailable);status.className='mmh-hier-muted m004-v2-status';status.setAttribute('role','status');const heading=el('div');heading.className='m004-v2-heading';heading.append(el('h4','Subcategory Settings'),status);status.dataset.busy=String(running||v.busy);host.setAttribute('aria-busy',String(running||v.busy));host.append(heading);
  if((running||v.busy)&&visible()&&d.body){const loading=el('div');loading.className='m004-r17-loading';loading.setAttribute('role','status');const mark=el('div','Syncing subcategories…');mark.className='mmh-local-loading-v2115';loading.append(mark);d.body.append(loading);loadingLayer=loading}
  const valid=()=>active&&version===renderId&&!running&&!v.busy;
  const button=(label,fn,disabled=false)=>{
   const n=el('button',label);n.type='button';n.className='mmh-hier-btn m004-v2-action'+((label==='Add subcategory'||label==='Add child category')?' m004-v2-primary':'');n.disabled=disabled||running||v.busy;
   n.addEventListener('click',async()=>{
    if(n.disabled||!valid())return;
    // Old DOM must not act after a session or snapshot transition.
    let now;try{now=port.view()}catch{render();return}
    if(!Number.isSafeInteger(v.viewTicket)||now.viewTicket!==v.viewTicket||now.snapshot?.ticket!==snap?.ticket||now.status!==v.status||now.busy){render();return}
    running=true;localError=false;
    try{
     const shownAt=visibilityEpoch;
     render();
     await paintLoading();
     if(!active||!syncVisibility()||shownAt!==visibilityEpoch)return;
     const latest=port.view();
     if(latest.viewTicket!==now.viewTicket||latest.identityEpoch!==now.identityEpoch||latest.status!==now.status||latest.busy||latest.pending!==now.pending||latest.snapshot?.ticket!==now.snapshot?.ticket||latest.snapshot?.stamp!==now.snapshot?.stamp||latest.snapshot?.revision!==now.snapshot?.revision)return;
     await fn();
    }catch{if(active)localError=true}
    finally{running=false;if(active){const wasModal=modalOnly;finishFlow();render();if(wasModal&&localError){host.setAttribute('data-m004-r14-active','');modalOnly=true;const message=el('dialog');message.className='m004-r11-dialog';message.setAttribute('aria-label','Action unavailable');const panel=el('section');panel.className='m004-r11-panel';panel.append(el('h4','Action unavailable'),el('p','Reload or review the current configuration before trying again.'));const dismiss=el('button','Close');dismiss.type='button';dismiss.className='mmh-hier-btn m004-v2-action';const closeMessage=()=>{closeDialog();finishFlow();render()};dismiss.addEventListener('click',closeMessage);message.addEventListener('cancel',e=>{e.preventDefault();closeMessage()});panel.append(dismiss);message.append(panel);host.append(message);dialog=message;try{message.showModal()}catch{closeMessage()}}}}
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
  const addBox=el('section');addBox.className='m004-r4-addbox m004-r11-filters';addBox.append(tabs);host.append(addBox);
  const typeRoots=roots.filter(r=>r.ids.type===typeId),groupRoots=unique(typeRoots,'transaction');
  if(!groupRoots.some(r=>r.ids.transaction===groupId))groupId=groupRoots[0].ids.transaction;
  const groupChoose=el('select');
  for(const r of groupRoots){const o=el('option',groupLabel(r));o.value=r.ids.transaction;groupChoose.append(o)}
  groupChoose.value=groupId;groupChoose.disabled=running||v.busy;
  groupChoose.addEventListener('change',()=>{if(valid()){groupId=groupChoose.value;rootKey='';nodeId='';editNodeId='';render()}});
  if(groupRoots.length>1){const l=field('Transaction',groupChoose);l.classList.add('m004-r7-picker-field');addBox.append(l);mountPicker(groupChoose)}
  const filtered=typeRoots.filter(r=>r.ids.transaction===groupId);
  const root=filtered.find(r=>key(r.ids)===rootKey)||filtered[0];rootKey=key(root.ids);
  if(eligibility&&(eligibility.ticket!==snap.ticket||eligibility.revision!==snap.revision||eligibility.stamp!==snap.stamp||key(eligibility.ids)!==rootKey))eligibility=null;
  const requestKey=JSON.stringify([identity,v.viewTicket,snap.ticket,snap.revision,snap.stamp,rootKey]);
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
  const change=(action,target=root)=>port.change({ids:{...target.ids},action,expectedStamp:snap.stamp,expectedRevision:snap.revision,expectedTicket:snap.ticket});
  const fresh=()=>{try{const now=port.view();return valid()&&visible()&&now.editable&&now.viewTicket===v.viewTicket&&now.snapshot?.ticket===snap.ticket&&now.snapshot?.revision===snap.revision&&now.snapshot?.stamp===snap.stamp}catch{return false}};
  const local=(label,fn,disabled=false)=>{const b=el('button',label);b.type='button';b.className='mmh-hier-btn m004-v2-action';b.disabled=disabled||!v.editable||running||v.busy;b.addEventListener('click',()=>{if(!b.disabled&&fresh())fn()});return b};
  const icon=(b,action,title)=>{b.dataset.m004Action=action;b.classList.add('m004-r4-icon-action');b.setAttribute('aria-label',title);b.title=title;b.textContent='';return b};
  function popup(title,build,back=null,wizard=false){if(!fresh()||dialog)return;const modal=el('dialog');modal.className='m004-r11-dialog m004-r14-dialog';if(wizard)modal.dataset.m004R15Wizard='true';modal.setAttribute('aria-label',title);const panel=el('section');panel.className='m004-r11-panel';const top=el('div');top.className='m004-r11-modal-head m004-r14-head';const dismiss=()=>{if(dialog===modal){closeDialog();finishFlow();render()}};const previous=el('button','‹ Back');previous.type='button';previous.className='mmh-hier-btn m004-v2-action';previous.addEventListener('click',()=>{if(dialog!==modal)return;if(previous._m004R14StepBack?.()===true)return;const go=back||flowBack;if(go&&fresh()){closeDialog();if(go===flowBack){finishFlow();render()}go()}else dismiss()});const x=el('button','×');x.type='button';x.className='mmh-hier-btn m004-v2-action';x.setAttribute('aria-label','Close dialog');x.addEventListener('click',dismiss);top.append(previous,el('h4',wizard?'Add item':title),x);panel.append(top);if(wizard){const sub=el('p','Create a new transaction, category, or subcategory.');sub.className='m004-r15-subtitle';panel.append(sub)}modal.append(panel);build(panel,dismiss);modal.addEventListener('cancel',e=>{e.preventDefault();dismiss()});host.append(modal);dialog=modal;try{modal.showModal()}catch{closeDialog();finishFlow()}}
  function addPopup(parent=null){
   if(parent&&!isActive(parent))return;
   popup(parent?'Add child category':'Add subcategory',(panel,dismiss)=>{
    const top=panel.firstElementChild,back=top?.firstElementChild;
    const steps=el('div');steps.className='m004-r14-steps';
    const details=el('section');details.className='m004-r14-nested-details';const sectionTitle=el('h4',parent?'Add child category':'Add subcategory');sectionTitle.className='m004-r15-section-title';sectionTitle.dataset.m004Item='subcategory';details.append(sectionTitle);
    const path=el('p',root.label+(parent?' / '+parent.name:''));path.className='m004-r14-path';details.append(path);
    const name=el('input');name.type='text';name.maxLength=100;name.className='m004-r3-new-name';name.placeholder='Enter subcategory name';details.append(field('Name',name));
    const summary=el('section');summary.className='m004-r14-summary';summary.hidden=true;
    const actions=el('div');actions.className='m004-r4-actions m004-r14-footer';
    let confirming=false,confirmedName='';
    const save=button(parent?'Add child category':'Add subcategory',()=>{if(!confirming||!confirmedName||name.value.trim()!==confirmedName)throw Error('Name not confirmed');return change({kind:'add',id:newId(),parent:parent?.id??null,name:confirmedName})},true);save.textContent='Save';save.classList.add('m004-v2-primary');
    const next=local('Continue',()=>{if(name.value.trim()&&fresh()){confirmedName=name.value.trim();setConfirm(true)}},true);next.classList.add('m004-v2-primary');
    const setConfirm=value=>{confirming=value;steps.replaceChildren();for(const [i,t] of ['1. Choose Type','2. Details','3. Confirm'].entries()){const step=el('span',t);step.dataset.current=String(i===(value?2:1));steps.append(step)}details.hidden=value;summary.hidden=!value;next.hidden=value;save.hidden=!value;save.disabled=!value||!confirmedName||!fresh();if(value){summary.replaceChildren(el('h4','Confirm new item'));const row=(caption,value,tone='')=>{const r=el('div');r.className='m004-r16-summary-row';const c=el('span',caption);c.className='m004-r16-caption';const v=el('strong',value);v.className='m004-r16-value';if(tone)v.dataset.m004Tone=tone;r.append(c,v);summary.append(r)};row('Item type','Subcategory','subcategory');row('Name',confirmedName);row('Parent category',path.textContent);save.focus()}else{confirmedName='';next.disabled=!name.value.trim()||!fresh();name.focus()}};
    if(back)back._m004R14StepBack=()=>{if(!confirming)return false;setConfirm(false);return true};
    name.addEventListener('input',()=>{next.disabled=!name.value.trim()||!fresh()});
    actions.append(local('Cancel',dismiss),next,save);panel.append(steps,details,summary,actions);setConfirm(false);
   },null,true);
  }
  function editPopup(n){if(!isActive(n))return;popup('Edit subcategory',(panel,dismiss)=>{const path=el('p',root.label+' / '+n.name);path.className='m004-r14-path';panel.append(path);const rename=el('input');rename.type='text';rename.className='m004-r4-rename';rename.maxLength=100;rename.value=n.name;panel.append(field('Name',rename));const actions=el('div');actions.className='m004-r4-actions m004-r14-footer';const save=button('Save name',()=>{if(!rename.value.trim())throw Error('Name required');return change({kind:'rename',id:n.id,name:rename.value})});save.classList.add('m004-v2-primary');rename.addEventListener('input',()=>{save.disabled=!rename.value.trim()||!fresh()});const siblings=(groups.get(n.parent)||[]).map(x=>x.id),idx=siblings.indexOf(n.id);const move=delta=>{const ids=[...siblings];[ids[idx],ids[idx+delta]]=[ids[idx+delta],ids[idx]];return change({kind:'reorder',parent:n.parent,ids})};const extra=el('div');extra.className='m004-r4-actions m004-r14-secondary';extra.append(button('Move up',()=>move(-1),idx<=0),button('Move down',()=>move(1),idx>=siblings.length-1),local('Archive',()=>{closeDialog();popup('Archive subcategory',(confirm,cancel)=>{const notice=el('p','Archive '+n.name+'? It will be hidden from active choices. Existing transaction history is preserved.');notice.className='m004-r15-notice';confirm.append(notice);const row=el('div');row.className='m004-r4-actions';row.append(local('Cancel',cancel),button('Archive',()=>change({kind:'archive',id:n.id})));confirm.append(row)},()=>editPopup(n))}));const syncDelete=()=>{if(!extra.isConnected||!eligible(n.id)||extra.querySelector('[data-m004-action=delete]'))return;extra.append(icon(local('Delete',()=>{closeDialog();deletePopup(n,()=>editPopup(n))}),'delete','Delete '+n.name))};eligibilityUpdated=syncDelete;panel.append(extra);if(eligible(n.id))extra.append(icon(local('Delete',()=>{closeDialog();deletePopup(n,()=>editPopup(n))}),'delete','Delete '+n.name));actions.append(local('Cancel',dismiss),save);panel.append(actions)})}
  function deletePopup(n,back=null){if(!eligible(n.id))return;popup('Delete subcategory',(panel,dismiss)=>{const notice=el('p','Permanently delete '+n.name+'? This action cannot be undone.');notice.className='m004-r15-notice m004-r15-warning';panel.append(notice);const actions=el('div');actions.className='m004-r4-actions';const commit=button('Delete',()=>{if(!eligible(n.id))throw Error('Deletion not verified');clearDelete();return change({kind:'delete',id:n.id})});commit.classList.add('m004-r11-danger');actions.append(local('Cancel',dismiss),commit);panel.append(actions)},back)}
  function archivePopup(){popup('Archive Center',(panel,dismiss)=>{let count=0;for(const target of roots){const map=new Map(target.nodes.map(n=>[n.id,n]));const parentActive=n=>{let depth=0;for(let x=n.parent===null?null:map.get(n.parent);x;x=x.parent===null?null:map.get(x.parent)){if(x.archived||++depth>64)return false}return true};for(const n of target.nodes.filter(n=>n.archived)){count++;const row=el('div');row.className='m004-r11-archive-row';const info=el('div');info.append(el('strong',n.name),el('p',target.label));const actions=el('div');actions.className='m004-r4-actions';actions.append(button('Restore',()=>change({kind:'restore',id:n.id},target),!parentActive(n)));if(key(target.ids)===rootKey&&eligible(n.id))actions.append(icon(local('Delete',()=>{closeDialog();deletePopup(n)}),'delete','Delete '+n.name));row.append(info,actions);panel.append(row)}}if(!count)panel.append(el('p','No archived subcategories.'));panel.append(local('Close',dismiss))})}
  function autoCheck(){if(!deleteEnabled||!fresh()||!root.nodes.length||checking||attempted===requestKey)return;attempted=requestKey;checking=true;const requestedRoot=rootKey,requestedVisibility=visibilityEpoch;Promise.resolve().then(()=>active&&visible()&&requestedVisibility===visibilityEpoch?port.deleteEligibility({...root.ids}):null).then(result=>{if(!active||!visible()||requestedVisibility!==visibilityEpoch)return;let now;try{now=port.view()}catch{return}if(rootKey!==requestedRoot||now.viewTicket!==v.viewTicket||now.snapshot?.ticket!==snap.ticket||now.snapshot?.revision!==snap.revision||now.snapshot?.stamp!==snap.stamp)return;if(result?.status==='ready'&&result.ticket===snap.ticket&&result.revision===snap.revision&&result.stamp===snap.stamp&&key(result.ids)===requestedRoot)eligibility=result}).catch(()=>{}).finally(()=>{checking=false;if(active&&visible()){if(dialog)eligibilityUpdated?.();else render()}})}
  const tree=el('div');tree.className='m004-r3-tree m004-r7-record-list';tree.setAttribute('role','group');tree.setAttribute('aria-label','Subcategory hierarchy');
  const rootButton=local('+ Add Subcategory',()=>addPopup());rootButton.classList.add('m004-v2-primary');const archiveCenter=icon(local('Archive Center',archivePopup),'archive','Archive Center');const tools=el('div');tools.className='m004-r4-actions m004-r11-toolbar';tools.append(rootButton,archiveCenter);heading.append(tools);const treeHead=el('div');treeHead.className='m004-r7-record-head';const treeTitle=el('div');treeTitle.className='m004-r7-record-title';treeTitle.append(el('h4','Subcategory List'),el('span',categoryLabel(root)+' · '+root.nodes.filter(isActive).length+' active'));treeHead.append(treeTitle);tree.append(treeHead);
  if(!root.nodes.length){const empty=el('p','No subcategories yet.');empty.className='m004-r7-empty';tree.append(empty)}
  function walk(parent,depth){
   if(depth>64)return;
   for(const n of groups.get(parent)||[]){
    if(!isActive(n))continue;
    const row=el('div');row.className='m004-r3-node';row.style.setProperty('--m004-depth',String(Math.min(depth,6)));row.dataset.m004R13Depth=String(Math.min(depth,3));row.dataset.archived=String(!isActive(n));
    const branchKey=rootKey+'|'+n.id;const kids=groups.get(n.id)||[];
    if(kids.length){const toggle=el('button',collapsed.has(branchKey)?'›':'⌄');toggle.type='button';toggle.className='mmh-hier-btn m004-v2-action m004-r4-tree-toggle';toggle.setAttribute('aria-label','Toggle '+n.name);toggle.setAttribute('aria-expanded',String(!collapsed.has(branchKey)));toggle.disabled=running||v.busy;toggle.addEventListener('click',()=>{if(valid()){collapsed.has(branchKey)?collapsed.delete(branchKey):collapsed.add(branchKey);render()}});row.append(toggle)}else{const spacer=el('span');spacer.className='m004-r7-tree-spacer';spacer.setAttribute('aria-hidden','true');row.append(spacer)}
    const chooseNode=el('button',n.name+(isActive(n)?'':' (Archived)'));chooseNode.type='button';chooseNode.className='mmh-hier-btn m004-v2-action m004-r3-node-name';chooseNode.setAttribute('aria-pressed',String(nodeId===n.id));chooseNode.disabled=running||v.busy;
    chooseNode.addEventListener('click',()=>{if(fresh())editPopup(n)});row.append(chooseNode);const rowActions=el('div');rowActions.className='m004-r4-actions m004-r7-row-actions';
    if(v.editable){if(depth<63){const plus=local('+',()=>addPopup(n));plus.setAttribute('aria-label','Add child to '+n.name);rowActions.append(plus)}rowActions.append(icon(local('Edit',()=>editPopup(n)),'edit','Edit '+n.name),icon(button('Archive',()=>change({kind:'archive',id:n.id})),'archive','Archive '+n.name));if(eligible(n.id))rowActions.append(icon(local('Delete',()=>deletePopup(n)),'delete','Delete '+n.name))}
    row.append(rowActions);tree.append(row);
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
  host.append(tree);
  if(v.status==='review-required'){renderReview();return}
  if(!v.editable)return;
  if(visible()&&queuedOpen){const q=queuedOpen;queuedOpen=null;if(q.ticket===v.viewTicket&&q.root===rootKey){const n=byId.get(q.parent);if(q.mode==='archive')archivePopup();else if(q.mode==='add'&&(!q.parent||n))addPopup(n??null);else if(q.mode==='edit'&&n)editPopup(n)}}
  if(modalOnly&&!running&&!dialog){finishFlow();return}
  autoCheck();
 }
 render();
 if(typeof d.defaultView?.IntersectionObserver==='function'){observer=new d.defaultView.IntersectionObserver(entries=>{if(!active)return;const shown=syncVisibility();if(shown&&entries.some(x=>x.isIntersecting)&&!dialog)render()});observer.observe(host)}
 function selectRoot(ids,parentId='',expectedTicket,mode='edit',onBack=null){
  if(!active||running||!['add','edit','archive'].includes(mode))return false;
  let v;try{v=port.view()}catch{return false}
  if(!v.editable||v.busy||v.pending||!v.snapshot||v.viewTicket!==expectedTicket)return false;
  const root=v.snapshot.roots.find(r=>key(r.ids)===key(ids));
  if(!root||parentId&&!root.nodes.some(n=>n.id===parentId))return false;
  typeId=root.ids.type;groupId=root.ids.transaction;rootKey=key(root.ids);nodeId=parentId;editNodeId=mode==='add'?'':parentId;
  // Reveal the chosen path without changing the persisted tree.
  const byId=new Map(root.nodes.map(n=>[n.id,n]));let n=byId.get(parentId),depth=0;
  while(n&&depth++<64){collapsed.delete(rootKey+'|'+n.id);n=byId.get(n.parent)}
  modalOnly=host.parentNode?.dataset?.m004R4Tab!=='subcategory';flowBack=typeof onBack==='function'?onBack:null;
  if(modalOnly)host.setAttribute('data-m004-r14-active','');
  queuedOpen={ticket:expectedTicket,root:rootKey,parent:parentId,mode};render();
  if(modalOnly&&!dialog){finishFlow();return false}
  return !!dialog;
 }
 return Object.freeze({refresh:render,selectRoot,dispose(){active=false;renderId++;queuedOpen=null;observer?.disconnect();closeDialog();clearLoading();finishFlow();clearDelete();clearPickers();host.replaceChildren()}});
}

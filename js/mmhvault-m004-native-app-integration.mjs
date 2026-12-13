/* M004 native APP integration candidate. Default closed.
 * No runtime/localStorage toggle. Real use requires a reviewed target deployment
 * and separately approved database activation.
 */
import {createM004ColumnTransport} from './mmhvault-nested-column-transport-m004.mjs?v=m004-r9-delete1';
import {createM004ManagePort} from './mmhvault-nested-manage-port-m004.mjs?v=m004-r9-delete1';
import {mountM004ManageView} from './mmhvault-nested-manage-view-m004.mjs?v=m004-r17-layout1';
import {mountM004TransactionSelect} from './mmhvault-nested-transaction-select-m004.mjs?v=m004-r9-boot1';
import {createM004NativeEntryTransport} from './mmhvault-m004-native-entry-transport.mjs?v=m004-r3-cloud';
import {nativeAnalysisRows,verifiedNativeFinancialRollup} from './mmhvault-m004-native-analysis.mjs?v=m004-r46';
import {nativeBudgetRows,nativeFutureRows} from './mmhvault-m004-native-budget-reference.mjs?v=b28-r11';
import {nativeSavedDailyBudget} from './mmhvault-m004-native-saved-daily-budget.mjs';
import {createNativeBudgetTransport} from './mmhvault-m004-native-budget-transport.mjs?v=budget-b21';
import {nativeSavedFutureBudget} from './mmhvault-m004-native-saved-future-budget.mjs?v=budget-b15';
import {isM004NativeTarget} from './mmhvault-m004-native-target.mjs';
import {createM004DeleteEligibilityReader} from './mmhvault-m004-delete-client-candidate.mjs?v=m004-r9-delete1';
// Compile-time gate; keep false until database and APP acceptance are approved.
const M004_DELETE_BUILD_ENABLED=true;
const M004_PATH_EDIT_BUILD_ENABLED=true;
import {mountM004PathEditView} from './mmhvault-m004-path-edit-view-candidate.mjs?v=m004-r19-direct1';
import {prepareM004NativePathEdit,confirmM004NativePathEdit} from './mmhvault-m004-native-path-edit-candidate.mjs?v=m004-r9-edit1';
import {requireM004Assurance} from './mmhvault-m004-assurance.mjs?v=m004-r3-cloud';
const key=x=>JSON.stringify(x||null);
const off=()=>Object.freeze({enabled:false,sync:()=>{},reset:()=>{},capture:()=>true,analysis:()=>null,financialRollup:()=>null,budget:()=>null,future:()=>null,daily:()=>null,savedFuture:()=>null,budgetContext:()=>null,budgetPending:()=>false,budgetBusy:()=>false,budgetSave:async()=>({status:'closed'}),budgetRecover:async()=>({status:'closed'}),budgetAccept:async()=>({status:'closed'}),save:async()=>({status:'legacy'})});
const blocked=()=>Object.freeze({enabled:true,sync:()=>{},reset:()=>{},capture:()=>false,analysis:()=>null,financialRollup:()=>null,budget:()=>null,future:()=>null,daily:()=>null,savedFuture:()=>null,budgetContext:()=>null,budgetPending:()=>true,budgetBusy:()=>false,budgetSave:async()=>({status:'unavailable'}),budgetRecover:async()=>({status:'unavailable'}),budgetAccept:async()=>({status:'unavailable'}),save:async()=>({status:'unavailable'})});
function budgetVersionVisible(row,verified){
 if(!verified)return true;
 if(row?.user_id!==verified.owner||row.budget_month!==verified.month||row.budget_expected_token!==null)return false;
 if(row.budget_write_token===verified.token)return true;
 const next=Date.parse(row.updated_at),floor=Date.parse(verified.updatedAt);
 return typeof row.budget_write_token==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(row.budget_write_token)&&row.budget_write_token!=='00000000-0000-0000-0000-000000000000'&&Number.isFinite(next)&&Number.isFinite(floor)&&next>floor;
}
export function createM004NativeAppIntegration({enabled=false,financialEnabled=false,readOnlyFinancialEnabled=financialEnabled,target='staging',db,scope,readRoot,document:doc,origin,newOperationId,newCategoryId,notice,financialChanged=()=>{},budgetChanged=()=>{}}={}){
 if(enabled!==true)return off();
 if(!isM004NativeTarget(target,origin,db?.supabaseUrl)||!doc||typeof scope!=='function'||typeof readRoot!=='function'||typeof newOperationId!=='function'||typeof newCategoryId!=='function'||typeof notice!=='function')return blocked();
 // Release candidate: exact target verified above. Server-side conditional MFA must be installed before production release.
 const allowUnenrolled=target==='staging'||target==='production';
 const config=createM004ColumnTransport({enabled:true,db,scope,requireAal2:allowUnenrolled?'if-enrolled':true,deleteEnabled:M004_DELETE_BUILD_ENABLED});
 const manage=createM004ManagePort({enabled:true,transport:config,scope});
 const deletion=createM004DeleteEligibilityReader({enabled:M004_DELETE_BUILD_ENABLED&&manage.deleteEnabled===true,db,scope,view:()=>manage.view()});
 const storage={getItem:k=>doc.defaultView.sessionStorage.getItem(k),setItem:(k,v)=>doc.defaultView.sessionStorage.setItem(k,v),removeItem:k=>doc.defaultView.sessionStorage.removeItem(k)};
 const entry=createM004NativeEntryTransport({enabled:true,db,scope,storage,allowUnenrolled});
 const budgetVersions=new Map();let budgetVersionEpoch=0;
 const versionKey=(owner,month)=>JSON.stringify([owner,month]);
 const budgetVersionCurrent=input=>budgetVersionVisible(input?.budget,budgetVersions.get(versionKey(input?.owner,input?.month+'-01')));
 const rememberBudgetVersion=row=>{budgetVersions.set(versionKey(row.user_id,row.budget_month),{owner:row.user_id,month:row.budget_month,token:row.budget_write_token,updatedAt:row.updated_at});budgetVersionEpoch++};
 const budgetTransport=createNativeBudgetTransport({enabled:financialEnabled===true,target,db,scope,origin,storage,newToken:newOperationId,newOperationId,onConfirmed:rememberBudgetVersion});
 let mounted=null,budgetReadBusy=0;const captures=new WeakMap(),capturedEvents=new WeakSet();
 const changed=()=>{try{financialChanged()}catch{}};
 const paint=fn=>{try{fn()}catch{/* UI failure must not replace an authoritative transport result */}};
 const repaint=m=>paint(()=>{if(present(m)){m.manager?.refresh();m.selector?.refresh();renderRecovery(m)}});
 const identity=()=>{try{const s=scope();return s?.ready&&!s.conflict&&s.owner&&s.owner===s.configOwner&&Number.isSafeInteger(s.generation)&&s.generation>=0?{owner:s.owner,generation:s.generation}:null}catch{return null}};
 const same=(a,b)=>!!a&&!!b&&a.owner===b.owner&&a.generation===b.generation;
 function reset(){const m=mounted;mounted=null;if(!m)return;paint(()=>m.manager?.dispose());paint(()=>m.selector?.dispose());paint(()=>m.manageSlot.remove());paint(()=>m.entrySlot.remove());changed()}
 function anchors(){const form=doc.getElementById('txForm'),category=doc.getElementById('txCategory'),anchor=category?.closest('label'),panel=doc.getElementById('mmhManagerCategoriesPanelV445');return form?.isConnected&&anchor?.isConnected&&panel?.isConnected&&form.contains(category)&&form.contains(anchor)&&!panel.closest('form')?{form,anchor,panel}:null}
 const present=m=>{const a=anchors();return mounted===m&&same(identity(),m.scope)&&a?.form===m.form&&a?.anchor===m.anchor&&a?.panel===m.panel&&m.manageSlot.parentNode===m.panel&&m.entrySlot.parentNode===m.anchor.parentNode&&m.anchor.nextElementSibling===m.entrySlot&&m.selectorSlot.parentNode===m.entrySlot&&m.recoverySlot.parentNode===m.entrySlot&&m.refreshSlot.parentNode===m.entrySlot};
 function renderRefresh(m){
  if(!present(m))return;
  const v=manage.view();
  // Initial read uses the existing automatic cloud refresh. Show retry only after a settled failure.
  m.refreshSlot.hidden=!!(v.editable||v.pending||v.busy||v.status==='unloaded'||m.refreshing||m.saving||m.recovering||entry.pendingOperation());
  m.entrySlot.hidden=m.selectorSlot.hidden&&m.refreshSlot.hidden&&!entry.pendingOperation();
  m.refreshButton.disabled=!!(m.refreshing||m.saving||m.recovering||v.busy||v.pending||entry.pendingOperation());
 }
 function renderRecovery(m){
  if(!present(m))return;
  // Selector refreshes replace their own children; keep recovery independent.
  // Do not replace an in-flight recovery button during an unrelated repaint.
  renderRefresh(m);
  if(m.recovering)return;
  const op=entry.pendingOperation();
  m.recoverySlot.replaceChildren();
  if(!op)return;
  const box=doc.createElement('div');box.setAttribute('data-m004-recover','');const button=doc.createElement('button');button.type='button';button.className='mmh-hier-btn m004-v2-action';button.textContent='Check saved transaction';box.append(button);m.recoverySlot.append(box);
  button.addEventListener('click',async()=>{
   if(!present(m)||!m.recoverySlot.contains(button)||entry.pendingOperation()!==op||button.disabled||m.recovering)return;
   m.recovering=true;button.disabled=true;paint(()=>renderRefresh(m));changed();
   try{
    const r=await entry.recover(op);if(!present(m))return;
    notice(r.status==='ledger-confirmed'?'Transaction already saved. Reload your records; do not submit it again.':'Transaction outcome not confirmed. Review your records; do not submit it again.');
   }finally{m.recovering=false;repaint(m);changed()}
  });
 }
 function sync(){
  try{
   const s=identity(),a=anchors();
   if(!s||!a){reset();return}
   if(mounted&&!present(mounted))reset();
   if(mounted){
    const m=mounted,v=manage.view(),root=key(readRoot()),ticket=key([v.viewTicket,v.status,v.busy,v.pending]);
    if(ticket!==m.ticket){m.ticket=ticket;m.manager.refresh();m.selector.refresh();renderRecovery(m)}
    else if(root!==m.root){m.selector.refresh();renderRecovery(m)}
    m.root=root;return;
   }
   const slot=id=>{if(doc.getElementById(id))throw Error('M004 slot collision');const n=doc.createElement('section');n.id=id;n.className='m004-native-slot';return n};
   const m={...a,scope:s,manageSlot:slot('mmhM004LiveManage'),entrySlot:slot('mmhM004LiveEntry'),ticket:'',root:'',manager:null,selector:null,selectorSlot:doc.createElement('div'),recoverySlot:doc.createElement('div'),refreshSlot:doc.createElement('div'),refreshButton:doc.createElement('button'),recovering:false,refreshing:false,saving:false};
   m.refreshButton.type='button';m.refreshButton.className='mmh-hier-btn m004-v2-action';m.refreshButton.textContent='Retry';m.refreshButton.setAttribute('aria-label','Retry loading cloud categories');
   m.refreshSlot.append(m.refreshButton);
   m.entrySlot.classList.add('m004-v2-entry');m.manageSlot.classList.add('m004-v2-manage','mmh-hier-card');m.selectorSlot.className='m004-v2-fields';
   m.entrySlot.append(m.selectorSlot,m.refreshSlot,m.recoverySlot);mounted=m;a.panel.append(m.manageSlot);a.anchor.after(m.entrySlot);
   const facade=Object.freeze({enabled:true,deleteEnabled:M004_DELETE_BUILD_ENABLED&&manage.deleteEnabled===true,deleteEligibility:async ids=>{if(!present(m)||m.saving||m.recovering||entry.pendingOperation())return {status:'unavailable'};const r=await deletion.read(ids);return present(m)?r:{status:'stale'}},view:()=>{if(!present(m))return {status:'unavailable',editable:false,snapshot:null};return manage.view()},...Object.fromEntries(['refresh','change','recover','acceptReviewed'].map(name=>[name,async(...args)=>{if(!present(m))throw Error('Account changed');try{const task=manage[name](...args);changed();return await task}finally{paint(()=>{if(present(m)){m.selector?.refresh();renderRecovery(m)}});changed()}}]))});
   m.manager=mountM004ManageView({host:m.manageSlot,port:facade,newId:()=>{if(!present(m))throw Error('Account changed');return newCategoryId()}});
   m.selector=mountM004TransactionSelect({host:m.selectorSlot,port:facade,readRoot:()=>present(m)?readRoot():null});
   m.refreshButton.addEventListener('click',async()=>{
    if(!present(m)||m.refreshButton.disabled||m.refreshing||m.saving||m.recovering||manage.view().busy||manage.view().pending||entry.pendingOperation())return;
    m.refreshing=true;paint(()=>renderRefresh(m));changed();
    try{
     const task=facade.refresh();repaint(m);
     const v=await task;
     if(present(m))notice(v.status==='ready'?'Cloud categories refreshed. Review your subcategory selection.':'Cloud categories unavailable. Reload or review the pending save.');
    }catch{if(present(m))notice('Cloud categories unavailable.')}
    finally{m.refreshing=false;repaint(m);changed()}
   });
   if(!manage.view().pending&&!manage.view().busy)void facade.refresh().then(()=>{if(present(m)){sync();changed()}}).catch(()=>{if(present(m)){sync();changed()}});
   renderRecovery(m);
  }catch{reset()}
 }
 function capture(event){
  const m=mounted;
  try{
   if(!event||!m||!present(m)||m.refreshing||m.saving||m.recovering||event.target!==m.form||entry.pendingOperation()||capturedEvents.has(event))return false;
   // One submit event may capture only once, even after its request is consumed.
   capturedEvents.add(event);
   const selection=m.selector.capture();
   // Native validation may reject the event before save() runs. Re-arm the
   // rendered selector for a later NEW event; never reuse this event or intent.
   m.selector.refresh();
   if(selection.status!=='selection-only'||!present(m))return false;
   captures.set(event,{selection,scope:m.scope,mount:m,operationId:newOperationId()});return true;
  }catch{return false}
 }
 async function save(event,owner,nativeRow,nativeGroup){
  const request=captures.get(event);captures.delete(event);
  // Reject an event captured by a replaced form before dispatching any write.
  try{if(!request||!same(request.scope,identity())||request.scope.owner!==owner||!present(request.mount))return {status:'unavailable'}}catch{return {status:'unavailable'}}
  const m=request.mount;
  try{
   const v=manage.view(),selected=request.selection;
   if(m.refreshing||m.saving||m.recovering||entry.pendingOperation()||!v.editable||v.busy||v.pending||v.snapshot?.ticket!==selected.ticket||v.snapshot?.stamp!==selected.stamp||v.snapshot?.revision!==selected.revision||['type','transaction','category'].some(k=>readRoot()?.[k]!==selected.ids?.[k]))return {status:'unavailable'};
  }catch{return {status:'unavailable'}}
  m.saving=true;paint(()=>renderRefresh(m));changed();
  let r;
  try{r=await entry.save({nativeRow,nativeGroup,selection:request.selection,operationId:request.operationId})}
  finally{m.saving=false;paint(()=>{if(present(m))renderRefresh(m)});changed()}
  // Refresh stale cloud configuration read-only. Do not retry the transaction
  // or silently preserve an obsolete child path after a revision change.
  if(r.status==='configuration-changed'){ 
   try{
    if(!present(request.mount))return {status:'unavailable'};
    const task=manage.refresh();changed();await task;
    if(present(request.mount)){
     request.mount.manager.refresh();
     request.mount.selector.refresh();
     notice('Categories changed. Review the refreshed selection and submit again.');
    }
   }catch{/* retain the blocked save outcome; never fall back to legacy */}finally{changed()}
  }
  // Rendering is best-effort after dispatch. A failed UI refresh must never
  // obscure an authoritative save outcome or invite a second ledger INSERT.
  try{if(mounted&&present(mounted)){mounted.selector.refresh();renderRecovery(mounted)}}catch{/* next sync may refresh the view */}
  if(!same(request.scope,identity()))return {status:r.status==='confirmed'?'confirmed-session-changed':'outcome-unknown'};
  if(r.status==='root-only'&&r.legacyAllowed===true)return {status:'legacy'};
  return r;
 }
 function verifiedFinancialRead(snapshot,bounds,canonical,project){
  if(readOnlyFinancialEnabled!==true)return null;
  try{
   const m=mounted;
   if(!m||!present(m)||m.saving||m.refreshing||m.recovering||entry.pendingOperation())return null;
   const c=manage.financialConfig();
   if(!c||!same(c,m.scope))return null;
   const current=()=>{const next=manage.financialConfig();return present(m)&&!m.saving&&!m.refreshing&&!m.recovering&&!entry.pendingOperation()&&same(next,c)&&next.stamp===c.stamp&&next.revision===c.revision};
   return project({snapshot,bounds,canonical,configuration:c,current});
  }catch{return null}
 }
 const analysis=(snapshot,bounds,canonical)=>verifiedFinancialRead(snapshot,bounds,canonical,nativeAnalysisRows);
 const financialRollup=(snapshot,bounds,canonical)=>verifiedFinancialRead(snapshot,bounds,canonical,verifiedNativeFinancialRollup);
 function budgetContext(input){
  if(financialEnabled!==true)return null;
  try{
   const m=mounted,c=manage.financialConfig();if(!m||!c||!present(m)||!same(c,m.scope)||input?.owner!==c.owner||!input.isCurrent?.()||m.saving||m.refreshing||m.recovering||entry.pendingOperation())return null;
   const current=()=>{const n=manage.financialConfig();return present(m)&&same(n,c)&&n.stamp===c.stamp&&n.revision===c.revision&&!m.saving&&!m.refreshing&&!m.recovering&&!entry.pendingOperation()&&input.isCurrent?.()===true};
   if(!current()||!budgetVersionCurrent(input))return null;
   return {input:{...input,configOwner:c.owner,graph:c.graph,nested:c.nested,budgetLoaded:true,nativeEntries:true,sessionGeneration:c.generation},stamp:c.stamp,generation:c.generation,current};
  }catch{return null}
 }
 // Unknown or in-flight budget writes must not feed stale M004 projections.
 // Keep this separate from budgetContext: mutation verification must remain live.
 const budgetReferenceReady=()=>budgetReadBusy===0&&budgetTransport.enabled&&!budgetTransport.pending();
 async function runBudget(method,args){
  if(financialEnabled!==true)return {status:'closed',retry:false};
  if(budgetReadBusy!==0)return {status:'busy',retry:false};
  const before=budgetVersionEpoch;
  budgetReadBusy++;changed();
  try{return await budgetTransport[method](args)}
  finally{budgetReadBusy--;if(budgetVersionEpoch!==before)try{budgetChanged()}catch{}changed()}
 }
 function reference(kind,input){
  if(financialEnabled!==true)return null;
  try{
   if(!budgetReferenceReady()||!budgetVersionCurrent(input))return null;
   const m=mounted;if(!m||!present(m)||m.saving||m.refreshing||m.recovering||entry.pendingOperation())return null;
   const c=manage.financialConfig();if(!c||!same(c,m.scope)||input?.owner!==c.owner)return null;
   const current=()=>{const next=manage.financialConfig();return present(m)&&!m.saving&&!m.refreshing&&!m.recovering&&!entry.pendingOperation()&&same(next,c)&&next.stamp===c.stamp&&next.revision===c.revision&&input.isCurrent?.()===true&&budgetReferenceReady()&&budgetVersionCurrent(input)};
   if(kind==='daily'){
    const result=nativeSavedDailyBudget({enabled:true,input:{snapshot:input.snapshot,owner:c.owner,configOwner:c.owner,configuration:input.configuration,graph:c.graph,nested:c.nested,month:input.month,currency:input.currency,budget:input.budget,budgetLoaded:true,nativeEntries:true},today:input.today,current});
    return current()&&result.status==='ready'?result:null;
   }
   if(kind==='savedFuture'){
    const result=nativeSavedFutureBudget({enabled:true,configuration:c,budget:input.budget,month:input.month,currency:input.currency,codes:input.codes,rate:input.rate,forecast:input.forecast,current});
    return current()&&result.status==='ready'?result:null;
   }
   return (kind==='budget'?nativeBudgetRows:nativeFutureRows)({...input,c,current});
  }catch{return null}
 }
 // Keep the original edit form authoritative. This adapter never dispatches
 // an UPDATE; the host must atomically CAS the old entry and verify readback.
 const editMounts=new WeakMap();
 function mountPathEdit({host,form,row,readCanonical}={}){
  if(!M004_PATH_EDIT_BUILD_ENABLED||!form?.isConnected||!host?.isConnected||!form.contains(host)||typeof readCanonical!=='function')return null;
  const m=mounted;if(!m||!present(m)||m.saving||m.recovering||entry.pendingOperation())return null;
  const current=()=>present(m)&&form.isConnected&&form.contains(host)&&!m.saving&&!m.recovering&&!entry.pendingOperation();
  const port=Object.freeze({enabled:true,view:()=>current()?manage.view():{editable:false}});
  const view=mountM004PathEditView({enabled:true,host,port,owner:m.scope.owner,row,isCurrent:current,readCanonical});
  if(!view)return null;
  editMounts.set(form,{m,view,current});return view;
 }
 async function preparePathEdit({form,canonical}={}){
  if(!M004_PATH_EDIT_BUILD_ENABLED)return {status:'unchanged'};
  const x=editMounts.get(form);if(!x)return {status:'unchanged'};
  const req=x.view.request();if(req.status==='unchanged')return req;
  if(req.status!=='selection-only'||!x.current())return {status:'review-required'};
  const s=x.m.scope,owner=s.owner;
  const guard=()=>{if(!x.current()||!same(s,identity()))throw Error('Edit session changed');const draft=x.view.request();if(draft.status!=='selection-only'||key(draft.selection)!==key(req.selection))throw Error('Edit selection changed');const v=manage.view();if(!v.editable||v.snapshot?.ticket!==req.selection.ticket||v.snapshot?.stamp!==req.selection.stamp||v.snapshot?.revision!==req.selection.revision)throw Error('Configuration changed')};
  try{
   guard();const user=await db.auth.getUser();guard();if(user?.error||user?.data?.user?.id!==owner)return {status:'review-required'};
   await requireM004Assurance({db,owner,guard,allowUnenrolled});
   const row=await db.from('transactions').select('id::text,user_id,type,category,m004_entry').eq('id',req.displayedRow.id).eq('user_id',owner).maybeSingle();guard();
   const cfg=await db.from('personal_configuration').select('user_id,config,updated_at,subcategories_m004').eq('user_id',owner).maybeSingle();guard();
   if(row?.error||cfg?.error||!row?.data||!cfg?.data)return {status:'review-required'};
   const prepared=prepareM004NativePathEdit({enabled:true,owner,displayedRow:req.displayedRow,currentRow:row.data,configRow:cfg.data,selection:req.selection,legacyHistory:scope()?.legacyHistory===true});
   if(prepared.status==='unchanged')return prepared;
   if(prepared.status!=='prepared'||canonical?.type!==prepared.patch.m004_entry.canonical.type||canonical?.category!==prepared.patch.m004_entry.canonical.category||canonical?.group!==prepared.patch.m004_entry.canonical.group)return {status:'review-required'};
   guard();return {...prepared,guard};
  }catch{return {status:'review-required'}}
 }
 function verifyPathEdit({prepared,row}={}){
  if(!M004_PATH_EDIT_BUILD_ENABLED)return false;
  try{prepared.guard();return confirmM004NativePathEdit({owner:prepared.expected.user_id,prepared,row}).status==='confirmed'}catch{return false}
 }
 // Boot readiness is a read-only signal; no network request or mutation here.
 function startupState(){
  try{
   const m=mounted;if(!m||!present(m))return 'waiting';
   const v=manage.view();
   if(v.pending||v.status==='review-required')return 'unavailable';
   if(v.busy||v.status==='unloaded'||m.refreshing)return 'waiting';
   if(!v.editable)return 'unavailable';
   const root=readRoot();
   // A verified account can legitimately have no active root selected.
   if(!root)return Array.isArray(v.snapshot?.roots)&&m.selectorSlot.hidden===true?'ready':'waiting';
   return m.selector?.painted()===true?'ready':'waiting';
  }catch{return 'unavailable'}
 }
 function manageOverview(){
  try{
   const m=mounted;if(!m||!present(m))return null;
   const v=manage.view();
   return {status:v.status,busy:v.busy,pending:v.pending,editable:v.editable&&!m.refreshing&&!m.saving&&!m.recovering&&!entry.pendingOperation(),ticket:v.viewTicket,roots:v.snapshot?.roots??[]};
  }catch{return null}
 }
 function focusManage(ids,nodeId,ticket,mode='edit',onBack=null){
  try{
   const m=mounted,v=manageOverview();if(!m||!present(m)||!v?.editable||v.ticket!==ticket)return false;
   return m.manager?.selectRoot(ids,nodeId,ticket,mode,onBack)===true;
  }catch{return false}
 }
 return Object.freeze({enabled:true,sync,reset,capture,save,analysis,financialRollup,startupState,mountPathEdit,preparePathEdit,verifyPathEdit,manageOverview,focusManage,budget:input=>reference('budget',input),future:input=>reference('future',input),daily:input=>reference('daily',input),savedFuture:input=>reference('savedFuture',input),budgetContext,budgetPending:()=>financialEnabled===true&&(!budgetTransport.enabled||budgetTransport.pending()),budgetBusy:()=>budgetReadBusy!==0,budgetSave:args=>runBudget('save',args),budgetRecover:()=>runBudget('recover'),budgetAccept:args=>runBudget('acceptReviewed',args)});
}

/* MMHVAULT APP V11.7 — Type → Transaction → Category.
 * Draft integration candidate, requires cloud-config schema adapter + browser QA.
 * Preserves the canonical ledger values used by balance and Analyze calculations.
 */
import {createHierarchyController} from './mmhvault-v11-manage-hierarchy-controller.mjs?v=0.16.2';
import {ledgerKind,canAddItem,regularLedgerKind} from './mmhvault-v11-manage-hierarchy-model.mjs?v=0.16.2';
import {verifyStoredCloudLink} from './mmhvault-v11-manage-hierarchy-sync.mjs';
import {createNestedAppBridge} from './mmhvault-nested-app-m004.mjs';
import {createM004NativeHost} from './mmhvault-nested-native-host-m004.mjs';
import {createM004NativeAppIntegration} from './mmhvault-m004-native-app-integration.mjs?v=b28-r11';
import {createBudgetAppControllerB28} from './mmhvault-budget-b28-r53-app-controller.mjs?v=b29-r53';
import {mountBudgetPageB28} from './mmhvault-budget-b28-r54-page.mjs?v=b29-r1-cleanup-r30';
import {mountBudgetPageB29} from './mmhvault-budget-b29-r21-page-candidate.mjs?v=b29-r58-cleanup-r30';
import {createLiveIndependentBudgetTransportB29} from './mmhvault-budget-b29-r20-transport-candidate.mjs?v=b29-r53';
import {nestedBudgetProjection} from './mmhvault-nested-budget-projection-m004.mjs';
import {nativeHistoryLabel} from './mmhvault-m004-native-history-label.mjs';
import {buildAdapter,makeLegacyPorts} from './mmhvault-cashflow-v2-adapter.mjs?v=b28-r11';
import {createNativeChildBudgetEditor} from './mmhvault-m004-native-child-budget-editor.mjs';
import {mountNativeChildBudgetEditor} from './mmhvault-m004-native-child-budget-editor-host.mjs?v=budget-b18';
(()=>{
'use strict';
if(window.MMHV11HierarchyLive)return;
const $=id=>document.getElementById(id);
const owner=()=>{try{return String(currentSessionUser?.id||'')}catch(_){return''}};
const configOwner=()=>{try{return String(MMHVAULT_CONFIG_OWNER||'')}catch(_){return''}};
const config=()=>{try{return MMHVAULT_CONFIG}catch(_){return null}};
const language=()=>{try{return String(localStorage.getItem('mmhvault_language_v3363')||document.documentElement.lang||'en').toLowerCase()}catch(_){return'en'}};
const tr=(en,zh,my)=>language().startsWith('zh')?zh:/^(my|mm|burmese)/.test(language())?my:en;
const label=field=>field==='type'?tr('Type','类型','အမျိုးအစား'):field==='transaction'?tr('Transaction','交易','ငွေစာရင်း'):tr('Category','分类','အုပ်စုခွဲ');
const fixedDirections=['Income','Expense','Transfer'];
const fixedDirectionName=d=>d==='Income'?tr('Income','收入','ဝင်ငွေ'):d==='Expense'?tr('Expense','支出','အသုံးစရိတ်'):tr('Transfer','转账','ငွေလွှဲ');
const missingDirections=graph=>fixedDirections.filter(d=>!graph?.types.some(t=>!t.archived&&t.ledgerType===d));
const directionLabel=type=>type==='Income'?tr('Money increases (+)','资金增加（+）','ငွေတိုး (+)'):
  type==='Expense'?tr('Money decreases (−)','资金减少（−）','ငွေလျော့ (−)'):
  type==='Transfer'?tr('Move between accounts (− / +)','账户之间转账（一减一加）',
    'အကောင့်အချင်းချင်း ငွေလွှဲ (− / +)'):
  tr('Direction not set','未设置收支方向','အမျိုးအစား မရွေးရသေးပါ');
const meaning=id=>{
  const dict={'Income|Income':['Income','普通收入','ဝင်ငွေ'],'Expense|Expense':['Expense','普通支出','အသုံးစရိတ်'],
    'Expense|Personal':['Personal','个人支出','ကိုယ်ရေးအသုံး'],'Income|Loans':['Loan Income','借款收入','ချေးငွေဝင်ငွေ'],
    'Expense|Loans':['Loan Expense','借出支出','ချေးငွေအသုံး'],'Transfer|Transfer':['Transfer','转账','ငွေလွှဲ'],
    'Income|Data Adjustment':['Income Adjustment','收入调整','ဝင်ငွေပြင်ဆင်'],
    'Expense|Data Adjustment':['Expense Adjustment','支出调整','အသုံးစရိတ်ပြင်ဆင်']};
  return tr(...(dict[id]||[id,id,id]));
};
const elt=(tag,klass,text)=>{
  const node=document.createElement(tag);if(klass)node.className=klass;if(text!=null)node.textContent=text;return node;
};
const btn=(value,callback,klass='')=>{
  const node=elt('button',klass,value);node.type='button';node.addEventListener('click',callback);return node;
};
const makeOption=(value,name,key)=>{
  const node=elt('option','',name);node.value=value;
  if(key)node.dataset.mmhChoiceId=key;
  return node;
};
// New Manage choices must never silently inherit the first financial
// meaning or parent. Empty placeholders make every calculation rule and
// Type → Transaction → Category link an explicit owner decision.
const requireSelection=(select,prompt)=>{
  select.required=true;
  const placeholder=makeOption('',prompt);
  placeholder.disabled=true;placeholder.selected=true;
  select.append(placeholder);
  return select;
};
const uid=()=>typeof crypto!=='undefined'&&crypto.randomUUID?
  'hier_'+crypto.randomUUID():'hier_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2);
let loadedOwner='',historyReady=false,overlay=null,modalField='',modalMode='list',modalOwner='',modalEpoch=-1,selection={type:'',transaction:'',category:''};
// UI direction filter only; never a persisted Type or financial ledger value.
let directionFilter='Income', initializeEntry=true;
// Await only explicit missing-level additions for this owner/path; never replace
// an archived or manually changed selection with another existing category.
let awaitingMissing={owner:'',direction:'',typeMissing:false,transactionType:'',categoryTransaction:''};
let pendingSave=null,rendering=false,queued=false,returnFocus=null;
let linkSync=null,checkingCloud=false,cloudCheckOwner='',cloudCheckGeneration=0,cloudConflict=false;
const host={
  currentOwner:owner,configOwner,currentConfig:config,
  history:()=>{
    const rows=Array.isArray(window.transactions)?window.transactions:[];
    const verified=historyReady&&loadedOwner===owner()&&
      window.mmhWalletDataOwnerV191===owner()&&
      rows.every(row=>row?.user_id===owner());
    return {ownerId:loadedOwner,loaded:verified,rows};
  },
  newId:uid,
  persist:(id,cfg)=>{
    if(owner()!==id||configOwner()!==id||cfg!==config())
      throw Error('Account changed; settings not saved');
    if(typeof mmhVaultPersistConfig!=='function')throw Error('Settings save unavailable');
    mmhVaultPersistConfig();
    try{if(typeof mmhVaultRebuildConfigArrays==='function')mmhVaultRebuildConfigArrays();}
    catch(error){console.warn('[MMHVAULT] Category selector rebuild deferred',error);}
  },
  changed:()=>{schedule();window.dispatchEvent(new Event('mmhvault:category-config-changed'))}
};
const controller=createHierarchyController(host);
// M004 review only: no transport, no real data access, no synthetic mode in the live app.
// Activation requires a separately reviewed real endpoint and host lifecycle adapter.
const nestedM004=createNestedAppBridge();
// Default closed: no document or owner/session port is supplied in live APP.
const nestedNativeHost=createM004NativeHost({bridge:nestedM004});
const safe=(fn,fallback=null)=>{try{return fn()}catch(error){console.warn('[MMHVAULT] Manage safety guard',error);return fallback}};
const notify=(msg)=>{
  try{if(typeof mmhVaultCustomMessageV449==='function'){
    mmhVaultCustomMessageV449(tr('Manage Transaction Fields','管理记账字段','ငွေစာရင်း အကွက်စီမံရန်'),msg);return;
  }}catch(_){}
  const target=$('mmhHierarchyNotice');if(target){target.textContent=msg;target.hidden=!msg}
};
const ready=()=>owner()&&owner()===configOwner()&&loadedOwner===owner()&&historyReady;
// Reviewed build target only; closed until a separate activation approval.
// Never derive this from URL parameters, browser storage or user input.
const M004_NATIVE_BUILD_TARGET='production';
const M004_NATIVE_BUILD_ENABLED=M004_NATIVE_BUILD_TARGET==='staging'||M004_NATIVE_BUILD_TARGET==='production';
// Phase 2 must be reviewed separately; Phase 1 does not activate financial features.
// R34: verified read-only statistics are independent of child-budget writes.
const M004_READ_ONLY_FINANCIAL_BUILD_ENABLED=true;
const M004_FINANCIAL_BUILD_ENABLED=true;
const m004Live=createM004NativeAppIntegration(M004_NATIVE_BUILD_ENABLED?{
  enabled:true,financialEnabled:M004_FINANCIAL_BUILD_ENABLED,readOnlyFinancialEnabled:M004_READ_ONLY_FINANCIAL_BUILD_ENABLED,target:M004_NATIVE_BUILD_TARGET,db,document,origin:location.origin,
  scope:()=>({owner:owner(),configOwner:configOwner(),ready:!!ready(),conflict:cloudConflict,legacyHistory:!!ready()&&Array.isArray(window.transactions)&&window.transactions.length>0,generation:Number(window.__mmhSessionEpochV1239)||0}),
  readRoot:()=>valid()?{...selection}:null,newOperationId:()=>crypto.randomUUID(),newCategoryId:uid,notice:notify,financialChanged:()=>window.dispatchEvent(new Event('mmhvault:m004-config-state')),budgetChanged:()=>window.dispatchEvent(new Event('mmhvault:budget-changed'))
}:{});
window.MMHM004PathEditR9=Object.freeze({mount:args=>m004Live.mountPathEdit?.(args)??null,prepare:args=>m004Live.preparePathEdit?.(args)??{status:'unchanged'},verify:args=>m004Live.verifyPathEdit?.(args)===true});
// The app's first-load barrier is scoped to the current owner/session epoch.
window.MMHM004StartupR9=Object.freeze({state(uid,generation){
 try{
  if(uid!==owner()||generation!==(Number(window.__mmhSessionEpochV1239)||0))return 'superseded';
  if(!m004Live.enabled)return M004_NATIVE_BUILD_ENABLED?'unavailable':'ready';
  if(cloudConflict)return 'unavailable';
  if(!ready())return 'waiting';
  return m004Live.startupState?.()??'unavailable';
 }catch{return 'unavailable'}
}});
window.dispatchEvent(new Event('mmhvault:m004-config-state'));
const m004FinancialEnabled=m004Live.enabled&&M004_FINANCIAL_BUILD_ENABLED===true;
const budgetAdapterM004=m004FinancialEnabled?buildAdapter(makeLegacyPorts(window,{owner,configOwner,config,currencies:()=>typeof MMHVAULT_ACCOUNT_CURRENCY_CODES_V140==='undefined'?[]:Array.from(MMHVAULT_ACCOUNT_CURRENCY_CODES_V140),groupOf:t=>typeof inferTxGroup==='function'?inferTxGroup(t):'',isLinkedInvestment:t=>typeof isLinkedInvestmentTx!=='function'||isLinkedInvestmentTx(t)})):null;
function savedBudgetContextM004(month){
 if(!m004FinancialEnabled)return null;
 const st=window.MMHBudgetV110?.state,uid=owner(),currency=st?.currency,row=st?.row??null,request=st?.request,generation=Number(window.__mmhSessionEpochV1239)||0,configuration=config();
 const current=()=>!!uid&&owner()===uid&&configOwner()===uid&&ready()&&!cloudConflict&&generation===(Number(window.__mmhSessionEpochV1239)||0)&&st===window.MMHBudgetV110?.state&&st?.loadedOwner===uid&&st.loadedMonth===month&&st.month===month&&st.currency===currency&&st.request===request&&!st.loading&&!st.saveBusy&&!st.currencyDraft&&(st.row??null)===row&&configuration===config();
 if(!current())return null;
 const snapshot=budgetAdapterM004?.read();if(!snapshot)return null;
 return {owner:uid,snapshot,configuration,month,currency,budget:row,isCurrent:current};
}
function activeBudgetContextM004(){
 const input=savedBudgetContextM004(window.MMHBudgetV110?.state?.month);
 return input?m004Live.budgetContext(input):null;
}

// R54 candidate only: the existing verified data port is the source of truth.
// The page flag is fixed in the branch HTML, never from browser storage or URL.
// Explicit source-build gate. Never enable from URL, DOM or localStorage.
// Remains closed until server FX/read/receipt protocol and actual APP QA pass.
const B29_BUILD_ENABLED=true; // R53 candidate branch only; requires separately approved APP release.
let b28Mount=null,b28MountKey='',b28Frame=0,b28ViewScope='',b29Display=null;
const b28Candidate=()=>$('budget')?.dataset.b28Build==='candidate';
// Only an explicit successful display choice is saved; never persist accounting currency or financial data.
const b29DisplayKey=uid=>'mmhvault_budget_display_currency_v2_'+uid;
function readB29Display(uid,codes){try{if(!uid)return null;const value=window.localStorage.getItem(b29DisplayKey(uid));return codes.includes(value)?value:null}catch{return null}}
function saveB29Display(uid,codes,value){try{if(uid&&codes.includes(value))window.localStorage.setItem(b29DisplayKey(uid),value)}catch{}}
function refreshBudgetB28(){
 if(!b28Candidate())return;
 const page=$('budget'),host=$('mmhBudgetB28Host'),st=window.MMHBudgetV110?.state;
 const dispose=()=>{b28Mount?.dispose();b28Mount=null;b28MountKey='';b28ViewScope='';host?.replaceChildren();host?.removeAttribute('aria-busy')};
 if(!page?.classList.contains('active')||!host){dispose();b29Display=null;return}
 const uid=owner(),gen=Number(window.__mmhSessionEpochV1239)||0,month=st?.month,currency=st?.currency;
 const identity=()=>!!uid&&owner()===uid&&configOwner()===uid&&ready()&&!cloudConflict&&(Number(window.__mmhSessionEpochV1239)||0)===gen&&page.classList.contains('active')&&window.MMHBudgetV110?.state?.month===month&&window.MMHBudgetV110?.state?.currency===currency;
 const viewScope=JSON.stringify([uid,gen,month,currency]);
 if(B29_BUILD_ENABLED&&(!identity()||b29Display?.scope!==viewScope))b29Display=null;
 // A frozen same-scope view is visual only, never an input to the budget controller.
 const retainView=()=>{
  if(!identity()||b28ViewScope!==viewScope)return null;
  const panel=host.querySelector('.b25-preview');if(!panel)return null;
  const frozen=elt('div','b28-preview-area b29-retained-view');frozen.setAttribute('inert','');frozen.setAttribute('aria-hidden','true');frozen.style.pointerEvents='none';
  const copy=panel.cloneNode(true);for(const el of copy.querySelectorAll('[id]'))el.removeAttribute('id');
  for(const el of copy.querySelectorAll('input,button,select,textarea')){el.disabled=true;el.tabIndex=-1}
  for(const el of copy.querySelectorAll('a,[tabindex],[contenteditable]')){el.tabIndex=-1;el.removeAttribute('href');el.removeAttribute('contenteditable')}
  frozen.append(copy);return {node:frozen,scrollLeft:panel.querySelector('.b25-table-wrap')?.scrollLeft||0};
 };
 const restoreScroll=retained=>{const wrap=retained?.node.querySelector('.b25-table-wrap');if(wrap)wrap.scrollLeft=retained.scrollLeft};
 const readScope=()=>({ready:identity(),owner:uid,generation:gen,month,currency});
 const readContext=()=>{
  const c=activeBudgetContextM004(),now=window.MMHBudgetV110?.state;
  if(!identity()||!c||now?.guardEnabled!==true||m004Live.budgetPending()||now.loading||now.saveBusy||now.currencyDraft)return null;
  return {...c,absenceVerified:c.input.budget===null&&now.row===null&&now.loadedOwner===uid&&now.loadedMonth===month&&now.guardEnabled===true};
 };
 const ctx=readContext();
 if(!ctx){const retained=st?.loading===true?retainView():null;dispose();if(st?.loading===true){const loading=elt('p','b28-status mmh-local-loading-v2115 b28-loading-r83',tr('Loading Budget…','正在加载预算…','ဘတ်ဂျက် ဖွင့်နေသည်…'));loading.setAttribute('role','status');host.replaceChildren(loading);if(retained){host.append(retained.node);b28ViewScope=viewScope;restoreScroll(retained)}host.setAttribute('aria-busy','true')}else host.textContent=tr('Waiting for verified Budget data or previous save recovery.','等待已验证的预算数据或上一次保存恢复。','ဘတ်ဂျက် အချက်အလက် စောင့်ဆိုင်းနေသည်။');return}
 const key=JSON.stringify([uid,gen,month,currency,st.request,ctx.stamp,ctx.input.nested?.revision,ctx.input.budget?.budget_write_token,language()]);
 if(b28Mount&&b28MountKey===key){if(B29_BUILD_ENABLED){b28Mount.syncDisplayPicker?.();b28Mount.refreshIfRatesChanged?.()}return}
 const retained=retainView();if(B29_BUILD_ENABLED&&b28ViewScope===viewScope&&b28Mount?.displayCurrency)b29Display={scope:viewScope,currency:b28Mount.displayCurrency()};dispose();b28MountKey=key;b28ViewScope=viewScope;
 const controller=createBudgetAppControllerB28({enabled:true,readContext,readScope,db,indexedDB:window.indexedDB,newId:()=>crypto.randomUUID(),onSaved:async result=>{
  if(!identity()||result.owner!==uid||result.month!==month)return;
  await window.MMHBudgetV110.load(month);
  if(owner()===uid&&configOwner()===uid&&(Number(window.__mmhSessionEpochV1239)||0)===gen)window.dispatchEvent(new Event('mmhvault:budget-changed'));
 }});
 const reload=async()=>{if(!identity())return;await window.MMHBudgetV110.load(month);if(identity())scheduleBudgetB28()};
 if(B29_BUILD_ENABLED&&ctx.input.budget?.budget_rollup_mode!=='legacy'){
  const codes=typeof MMHVAULT_ACCOUNT_CURRENCY_CODES_V140==='undefined'?[]:Array.from(MMHVAULT_ACCOUNT_CURRENCY_CODES_V140);
  const displayRates=()=>Object.fromEntries(codes.flatMap(c=>{const v=c==='USD'?1:window.MMHExchangeEffectiveFXV2?.getUsdRate?.(c);return typeof v==='number'&&Number.isFinite(v)&&v>0?[[c,v]]:[]}));
  const transport=createLiveIndependentBudgetTransportB29({enabled:true,readScope,db,indexedDB:window.indexedDB,readContext:()=>{
   const x=readContext();if(!x||x.current?.()!==true||x.input?.isCurrent?.()!==true)return null;
   const projection=nestedBudgetProjection(x.input);
   const checked=controller.readPreview();if(!checked||checked.current()!==true)return null;
   return {projection,budget:x.input.budget,absenceVerified:x.absenceVerified,generation:x.generation,stamp:JSON.stringify([x.stamp,x.generation,st.request,x.input.budget,projection]),current:()=>identity()&&x.current()===true&&x.input.isCurrent()===true&&checked.current()===true};
  },onSaved:async result=>{
   if(!identity()||result.owner!==uid||result.month!==month)return;
   await reload();
   if(identity())window.dispatchEvent(new Event('mmhvault:budget-changed'));
  }});
  // Saved FX is read only from the owner-scoped B29 RPC, never the display cache.
  const readSavedRates=(edits,currency)=>transport.readSavedRates(edits,currency);
  b28Mount=mountBudgetPageB29({host,controller,transport,current:identity,scope:readScope,displayPicker:$('budgetCurrencyV110'),codes,displayRates,readSavedRates,reload,translate:tr,locale:language(),retainedView:retained?.node||null,initialDisplay:readB29Display(uid,codes)??(b29Display?.scope===viewScope?b29Display.currency:null),onDisplayChange:(next,explicit)=>{if(identity()){b29Display={scope:viewScope,currency:next};if(explicit)saveB29Display(uid,codes,next)}}});
  if(!b28Mount)transport.dispose();
 }else b28Mount=mountBudgetPageB28({host,controller,current:identity,scope:readScope,reload,translate:tr,locale:language(),retainedView:retained?.node||null});
 restoreScroll(retained);
 if(!b28Mount){controller.dispose();b28MountKey='';b28ViewScope='';host.textContent=tr('Budget unavailable.','预算暂不可用。','ဘတ်ဂျက် မရရှိနိုင်ပါ။')}
}
function scheduleBudgetB28(){if(b28Frame)return;b28Frame=requestAnimationFrame(()=>{b28Frame=0;refreshBudgetB28()})}
// R77: saved-budget picker requires reviewed conversion; never fall through to the legacy change handler.
document.addEventListener('change',event=>{
 const select=event.target,st=window.MMHBudgetV110?.state;
 if(select?.id!=='budgetCurrencyV110'||!b28Candidate())return;
 if(B29_BUILD_ENABLED){const next=select.value;event.stopImmediatePropagation();if(st?.row?.budget_rollup_mode==='legacy'){select.value=st.currency;window.MMHUI?.message?.(tr('Review the existing budget to enable independent currencies.','请先核对现有预算，再使用独立币种。','မူလ ဘတ်ဂျက်ကို စစ်ဆေးပါ။'),'Budget',{type:'warn'});return}if(!b28Mount?.previewCurrency(next))select.value=b28Mount?.displayCurrency?.()||st?.currency||'';return}
 if(!st?.row)return;
 const next=select.value,source=st.currency;
 select.value=source;event.stopImmediatePropagation();
 if(next===source)return;
 const uid=owner();
 if(!$('budget')?.classList.contains('active')||!b28Mount||!ready()||!uid||configOwner()!==uid||cloudConflict||st.guardEnabled!==true||st.loadedOwner!==uid||st.loadedMonth!==st.month||st.loading||st.saveBusy||st.currencyDraft)return;
 const codes=typeof MMHVAULT_ACCOUNT_CURRENCY_CODES_V140==='undefined'?[]:Array.from(MMHVAULT_ACCOUNT_CURRENCY_CODES_V140);
 const rate=c=>{if(c==='USD')return 1;try{const n=window.MMHExchangeEffectiveFXV2?.getUsdRate?.(c);return typeof n==='number'&&Number.isFinite(n)&&n>0?n:null}catch{return null}};
 if(b28Mount.previewCurrency(next,codes,rate)!==true)window.MMHUI?.message?.(tr('Currency conversion is not ready. Check the budget status first.','币种预览尚未就绪，请先检查预算状态。','ငွေကြေး အစမ်းကြည့်ရန် ဘတ်ဂျက် အခြေအနေကို စစ်ဆေးပါ။'),'Budget',{type:'warn'});
},true);

let childBudgetMount=null,childBudgetKey='',childBudgetSlot=null;
// B17: tab-memory only, scoped by owner/session/month/currency. Draft additionally binds the saved row and category revision.
let childBudgetUiScope='',childBudgetDraftScope='',childBudgetExpanded=new Map(),childBudgetDraft={value:null};
function refreshChildBudgetM004(){
 if(!m004FinancialEnabled)return;
 const page=$('budget'),list=$('budgetCategoryListV110'),ctx=activeBudgetContextM004();
 const dispose=()=>{childBudgetMount?.dispose();childBudgetMount=null;childBudgetSlot?.remove();childBudgetSlot=null;childBudgetKey=''};
 const uid=owner(),generation=Number(window.__mmhSessionEpochV1239)||0,pending=m004Live.budgetPending();
 const validIdentity=()=>!!uid&&owner()===uid&&configOwner()===uid&&ready()&&!cloudConflict&&(Number(window.__mmhSessionEpochV1239)||0)===generation;
 const st=window.MMHBudgetV110?.state;
 const uiScope=uid&&uid===configOwner()&&/^\d{4}-(0[1-9]|1[0-2])$/.test(st?.month||'')&&st?.currency?JSON.stringify([uid,generation,st.month,st.currency]):'';
 if(uiScope!==childBudgetUiScope){childBudgetUiScope=uiScope;childBudgetExpanded=new Map();childBudgetDraft={value:null};childBudgetDraftScope='';}
 if(ctx&&validIdentity()&&!pending){const draftScope=JSON.stringify([uiScope,ctx.input.budget?.budget_write_token,ctx.input.nested?.revision]);if(draftScope!==childBudgetDraftScope){childBudgetDraftScope=draftScope;childBudgetDraft={value:null};}}
 if(!page?.classList.contains('active')||!list?.isConnected||!validIdentity()||(!pending&&(!ctx||!Object.hasOwn(ctx.input.budget||{},'m004_child_budget')))){dispose();return}
 const key=JSON.stringify(pending?[uid,generation,'pending']:[uid,generation,ctx.stamp,ctx.input.month,ctx.input.currency,ctx.input.budget.budget_write_token,false]);
 if(key===childBudgetKey&&childBudgetSlot?.isConnected&&childBudgetMount?.attached?.()!==false)return;
 dispose();childBudgetKey=key;childBudgetSlot=elt('section','budget-panel-v110');childBudgetSlot.id='mmhM004ChildBudgetEditor';($('budgetPersonalM003')||list.parentElement).after(childBudgetSlot);
 const editor=createNativeChildBudgetEditor({enabled:true,readInput:()=>activeBudgetContextM004()?.input,newToken:()=>crypto.randomUUID(),newOperationId:()=>crypto.randomUUID()});
 const reload=async()=>{if(!validIdentity())return;const budget=window.MMHBudgetV110,month=budget?.state?.month;if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month||''))return;await budget.load(month);if(validIdentity())window.dispatchEvent(new Event('mmhvault:budget-changed'))};
 childBudgetMount=mountNativeChildBudgetEditor({enabled:true,host:childBudgetSlot,editor,translate:tr,sourceMonthly:ctx?.input?.budget?.monthly_amount,expanded:childBudgetExpanded,draftState:childBudgetDraft,pending:()=>m004Live.budgetPending(),
  save:async intent=>{const fresh=activeBudgetContextM004();if(!ctx||!validIdentity()||!fresh||fresh.generation!==ctx.generation||fresh.stamp!==ctx.stamp||fresh.input.budget.budget_write_token!==ctx.input.budget.budget_write_token)return {status:'conflict'};const r=await m004Live.budgetSave({...fresh,kind:'child',request:intent});if(r.status==='confirmed')try{await reload()}catch{}return r},
  rebase:async()=>{const fresh=activeBudgetContextM004();if(!ctx||!validIdentity()||!fresh||fresh.generation!==ctx.generation||fresh.stamp!==ctx.stamp)return {status:'conflict'};const r=await m004Live.budgetSave({...fresh,kind:'category-rebase',request:{expectedRevision:fresh.input.budget.m004_child_budget?.revision,expectedCategoryRevision:fresh.input.nested.revision,confirm:true}});if(r.status==='confirmed')try{await reload()}catch{}return r},
  recover:async()=>{if(!validIdentity())return {status:'unavailable'};const r=await m004Live.budgetRecover();if(r.status==='confirmed')try{await reload()}catch{}return validIdentity()?r:{status:'unavailable'}},accept:async reviewId=>{if(!validIdentity())return {status:'unavailable'};const r=await m004Live.budgetAccept({reviewId,acknowledge:true});if(r.status==='reconciled')try{await reload()}catch{}return validIdentity()?r:{status:'unavailable'}}
 });
}
// R38: independent saved-budget reader. Never load/render the Budget page or use its drafts.
// Existing child-budget feature gate remains closed.
function createR38DailyBudgetReader({scope,load,changed}){
 let cached=null;
 const identity=()=>{try{const s=scope();return s?.owner&&Number.isSafeInteger(s.generation)&&s.generation>=0?{owner:s.owner,generation:s.generation}:null}catch{return null}};
 const same=(a,b)=>!!a&&!!b&&a.owner===b.owner&&a.generation===b.generation;
 const invalidate=()=>{cached=null};
 function read(month){
  const s=identity();
  if(!s||typeof month!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)){invalidate();return null}
  if(cached&&(!same(cached,s)||cached.month!==month))invalidate();
  if(!cached){
   const ticket={...s,month,status:'loading',row:null};cached=ticket;
   const current=()=>cached===ticket&&same(identity(),s);
   void Promise.resolve().then(()=>{
    if(!current())return null;
    return load(s.owner,month);
   }).then(result=>{
    if(!current()){if(cached===ticket)invalidate();return}
    if(!result||result.error)throw Error('Budget unavailable');
    const row=result.data;
    if(row!==null&&(!row||row.user_id!==s.owner||row.budget_month!==month+'-01'||!Object.hasOwn(row,'m004_child_budget')||row.budget_expected_token!==null||typeof row.budget_write_token!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(row.budget_write_token)||row.budget_write_token==='00000000-0000-0000-0000-000000000000'))throw Error('Unverified saved budget');
    ticket.row=row;ticket.status='ready';
   }).catch(()=>{if(current())ticket.status='unavailable';else if(cached===ticket)invalidate()}).finally(()=>{if(current())try{changed()}catch{}});
  }
  const ticket=cached;
  if(ticket.status!=='ready'||!ticket.row)return null;
  return {row:ticket.row,current:()=>cached===ticket&&ticket.status==='ready'&&same(identity(),s)};
 }
 return Object.freeze({read,invalidate});
}
const dailyBudgetReaderR38=createR38DailyBudgetReader({
 scope:()=>{
  const uid=owner(),generation=Number(window.__mmhSessionEpochV1239||0);
  return m004FinancialEnabled&&uid&&uid===configOwner()&&ready()&&!cloudConflict&&!m004Live.budgetBusy()&&!m004Live.budgetPending()&&!window.MMHBudgetV110?.state?.saveBusy?{owner:uid,generation}:null;
 },
 load:(uid,month)=>db.from('budgets').select('user_id,budget_month,currency,monthly_amount,category_budgets,personal_category_budgets,budget_write_token,budget_expected_token,m004_child_budget,updated_at').eq('user_id',uid).eq('budget_month',month+'-01').maybeSingle(),
 changed:()=>window.dispatchEvent(new Event('mmhvault:m004-config-state'))
});
if(m004FinancialEnabled){
 const invalidateDailyR38=()=>{dailyBudgetReaderR38.invalidate();queueMicrotask(()=>window.dispatchEvent(new Event('mmhvault:m004-config-state')))};
 for(const event of ['mmhvault:budget-changed','mmhvault:config-owner-changed','mmhvault:data-loaded'])window.addEventListener(event,invalidateDailyR38);
}
function savedDailyM004(source,today,currency){
 try{
  if(!m004FinancialEnabled||source?.owner!==owner()||source.isCurrent?.()!==true||typeof today!=='string')return null;
  const month=today.slice(0,7),saved=dailyBudgetReaderR38.read(month),configuration=config();
  if(!saved||!saved.current()||!configuration)return null;
  return m004Live.daily({owner:source.owner,snapshot:source,configuration,month,today,currency,budget:saved.row,isCurrent:()=>saved.current()&&source.isCurrent?.()===true&&configuration===config()});
 }catch{return null}
}
let managePaintBusy=false;
const attempt=(action,success)=>{
  if(managePaintBusy||cloudConflict)return false;
  if(!ready()){notify(tr('Finish loading your account first.','请等账号数据加载完成后再操作。','အကောင့်ဒေတာ ပြည့်စုံအောင် စောင့်ပါ။'));return false;}
  const currentOwner=owner(),epoch=Number(window.__mmhSessionEpochV1239)||0,originalConfig=config(),originalOverlay=overlay,field=modalField,tab=m004R4Tab,graphKey=safe(()=>JSON.stringify(controller.read()));
  if(!graphKey)return false;
  const layer=elt('div','m004-r12-loading m004-r12-legacy-loading'),mark=elt('div','mmh-local-loading-v2115',tr('Saving settings…','正在保存设置…','ဆက်တင်များ သိမ်းနေပါသည်…'));
  layer.setAttribute('role','status');layer.append(mark);
  managePaintBusy=true;document.body.append(layer);
  let done=false,first=0,second=0,timer=0;
  const finish=()=>{
    if(done)return;done=true;clearTimeout(timer);window.cancelAnimationFrame?.(first);window.cancelAnimationFrame?.(second);
    let failure='';
    try{
      const panel=$('mmhManagerCategoriesPanelV445');
      if(!ready()||cloudConflict||owner()!==currentOwner||configOwner()!==currentOwner||(Number(window.__mmhSessionEpochV1239)||0)!==epoch||config()!==originalConfig||overlay!==originalOverlay||modalField!==field||m004R4Tab!==tab||!panel?.getClientRects().length||safe(()=>JSON.stringify(controller.read()))!==graphKey)return;
      action();if(success)success();schedule();
    }catch(error){failure=String(error?.message||'Could not save this change.')}
    finally{layer.remove();managePaintBusy=false;if(failure&&owner()===currentOwner&&(Number(window.__mmhSessionEpochV1239)||0)===epoch)notify(failure)}
  };
  timer=setTimeout(finish,120);
  if(typeof window.requestAnimationFrame==='function')first=window.requestAnimationFrame(()=>{second=window.requestAnimationFrame(finish)});
  return true;
};
function style(){
  if($('mmhHierarchyStyle'))return;
  const css=elt('style');css.id='mmhHierarchyStyle';
  css.textContent=`
  #mmhManagerCategoriesPanelV445.mmh-hierarchy-active>.mmh-manager-card-v445,
  #mmhManagerCategoriesPanelV445.mmh-hierarchy-active>#mmhV12Manage,
  #mmhManagerCategoriesPanelV445.mmh-hierarchy-active>#mmhV14Manage{display:none!important}
  /* V141's six fixed Transaction Kind buttons are legacy shortcuts,
     NOT owner-created Manage choices. They must never appear as presets
     in the V11.7 Type → Transaction → Category workflow. Leave the
     underlying V141 field-layout helper intact for ledger compatibility. */
  #txForm #txSmartV141{display:none!important}
  #txForm #mmhHierarchyDirection{margin:0 0 15px;padding:14px;border:1px solid rgba(215,184,121,.25);border-radius:15px;background:linear-gradient(130deg,rgba(17,40,61,.94),rgba(14,30,47,.88));color:#e6edf7}
  #txForm #mmhHierarchyDirection .mmh-direction-title{margin:0 0 10px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#d7b879}
  #txForm #mmhHierarchyDirection .mmh-direction-buttons{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px}
  #txForm #mmhHierarchyDirection button{min-height:47px;border:1px solid rgba(145,180,209,.25);border-radius:11px;background:rgba(17,47,71,.76);color:#e6eef6;font-size:13px;font-weight:700;cursor:pointer}
  #txForm #mmhHierarchyDirection button[aria-pressed=true]{border-color:#e2b85e;background:linear-gradient(135deg,rgba(202,153,63,.27),rgba(24,65,86,.55));box-shadow:inset 0 -2px 0 #dfb65a;color:#ffe5aa}
  #txForm #mmhHierarchyDirection button:focus-visible{outline:2px solid #e6c174;outline-offset:2px}
  #txForm #mmhHierarchyDirection .mmh-direction-help{margin:10px 0 0;font-size:12px;color:#bac8d8;line-height:1.5}
  @media(max-width:520px){#txForm #mmhHierarchyDirection{padding:11px}#txForm #mmhHierarchyDirection .mmh-direction-buttons{gap:5px}#txForm #mmhHierarchyDirection button{font-size:11px;min-height:44px}}
  body.light #txForm #mmhHierarchyDirection{background:#eef5fa;color:#253a51}
  body.light #txForm #mmhHierarchyDirection button{background:#fff;color:#354960}
  body.light #txForm #mmhHierarchyDirection button[aria-pressed=true]{background:#fff1d5;color:#6d4b0b}
  body.light #txForm #mmhHierarchyDirection .mmh-direction-help{color:#526a84}
  #txForm #mmhHierarchyEntryGuide{grid-column:1/-1;margin:0;padding:10px 13px;border:1px solid rgba(215,184,121,.27);border-radius:11px;background:rgba(24,42,61,.75);color:#e9d5ab;font-size:12px;line-height:1.6}
  #txForm #mmhHierarchyEntryGuide[hidden]{display:none!important}
  /* Narrow-screen native DATE controls can retain an intrinsic width on
     Safari with localized dates. Constrain only Transactions; do not clip
     the native calendar picker or change stored ISO date values. */
  #txForm label:has(> #txDate){min-width:0;max-width:100%;box-sizing:border-box;overflow:hidden}
  #txForm #txDate{display:block!important;inline-size:100%!important;width:100%!important;
    min-inline-size:0!important;min-width:0!important;max-inline-size:100%!important;
    max-width:100%!important;box-sizing:border-box!important;overflow:hidden}
  #txForm #txDate::-webkit-date-and-time-value{min-width:0;max-width:100%;overflow:hidden;text-align:left}
  #txForm #txDate::-webkit-datetime-edit{min-width:0;overflow:hidden}
  @media(max-width:700px){
    #txForm .formgrid{min-width:0;max-width:100%}
    #txForm .formgrid > label:has(> #txDate){grid-column:1/-1;width:100%;max-width:100%}
    #txForm #txDate{font-size:16px!important;line-height:1.3!important}
  }
  #txForm #mmhHierarchyEntryGuide .mmh-hier-entry-action-v117{display:inline-flex;align-items:center;justify-content:center;min-height:34px;margin-left:10px;padding:7px 11px;border-radius:9px;border:1px solid rgba(224,182,95,.6);background:rgba(206,160,78,.15);color:#ffe5ac;font:700 12px/1.4 system-ui,sans-serif;cursor:pointer}
  #txForm #mmhHierarchyEntryGuide .mmh-hier-entry-action-v117:focus-visible{outline:2px solid #e6c174;outline-offset:2px}
  #txForm #mmhHierarchyEntryGuide .mmh-hier-entry-action-v117:disabled{opacity:.5;cursor:not-allowed}
  @media(max-width:520px){#txForm #mmhHierarchyEntryGuide .mmh-hier-entry-action-v117{display:flex;width:100%;margin:9px 0 0}}
  .mmh-hier-summary{padding:18px;border:1px solid rgba(208,175,117,.25);border-radius:17px;background:linear-gradient(130deg,rgba(18,37,57,.75),rgba(17,27,44,.48));color:#f4eedf;box-shadow:0 16px 38px rgba(0,0,0,.12)}
  .mmh-hier-top{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}
  .mmh-hier-top h3{margin:0 0 4px;font-size:16px}
  .mmh-hier-muted{font-size:12px;color:#aebbd0;line-height:1.6}
  .mmh-hier-step{font-size:12px;color:#d7b879;border:1px solid rgba(215,184,121,.38);border-radius:30px;padding:7px 11px}
  .mmh-hier-cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-top:17px}
  .mmh-hier-card{border:1px solid rgba(193,198,209,.16);border-radius:14px;background:rgba(36,54,79,.4);padding:15px;display:flex;flex-direction:column;gap:8px;min-width:0}
  .mmh-hier-card h4{margin:0;font-size:14px}
  .mmh-hier-examples{font-size:12px;color:#c7d1dc;overflow-wrap:anywhere;min-height:30px}
  .mmh-hier-btn{color:#efdfbd;border:1px solid rgba(222,179,98,.47);background:rgba(208,165,86,.1);border-radius:10px;padding:9px 11px;font-weight:650;cursor:pointer}
  .mmh-hier-btn:disabled{opacity:.43;cursor:not-allowed}
  .mmh-hier-danger{color:#ffd1d5;border-color:rgba(249,142,155,.3)}
  .mmh-hier-empty{font-size:12px;color:#b6bfd0;margin:13px 0}
  .mmh-hier-overlay{position:fixed;inset:0;z-index:2147482500;background:rgba(3,9,19,.8);display:flex;align-items:center;justify-content:center;padding:max(16px,env(safe-area-inset-top)) 14px max(16px,env(safe-area-inset-bottom));backdrop-filter:blur(14px)}
  .mmh-hier-dialog{width:min(520px,100%);max-height:calc(100dvh - 32px);overflow:auto;border:1px solid rgba(224,181,104,.3);border-radius:22px;background:linear-gradient(150deg,#17283d,#101927);color:#f2eadc;padding:22px;box-shadow:0 24px 85px rgba(0,0,0,.5)}
  /* Override global APP header chrome; this heading is a liquid-glass
     modal subheader, never a flat black navbar on iOS Safari. */
  .mmh-hier-overlay .mmh-hier-dialog > header{
    display:flex!important;align-items:center!important;justify-content:space-between!important;
    gap:12px!important;box-sizing:border-box!important;position:static!important;
    width:100%!important;min-height:62px!important;margin:0 0 16px!important;
    padding:11px 13px!important;background:linear-gradient(120deg,rgba(48,76,102,.86),rgba(23,44,65,.78))!important;
    border:1px solid rgba(227,189,119,.27)!important;border-radius:15px!important;
    box-shadow:inset 0 1px 0 rgba(255,255,255,.10),0 8px 22px rgba(0,0,0,.10)!important;
    color:#f3ead8!important;backdrop-filter:blur(14px)
  }
  .mmh-hier-overlay .mmh-hier-dialog > header h3{font-size:18px;line-height:1.3;margin:0;color:inherit}
  .mmh-hier-overlay .mmh-hier-dialog > header .mmh-hier-close{font-size:23px;min-width:40px;min-height:40px;flex-shrink:0;background:rgba(255,255,255,.07)}
  .mmh-hier-dialog > .mmh-hier-btn{display:inline-flex;align-items:center;justify-content:center;
    margin-top:21px;min-height:43px;padding:10px 15px;border-radius:12px;
    background:linear-gradient(120deg,rgba(219,169,83,.21),rgba(216,163,79,.07));
    box-shadow:inset 0 1px 0 rgba(255,224,174,.12)}
  .mmh-hier-dialog h3{font-size:18px;margin:0}
  .mmh-hier-close{font-size:23px;min-width:36px;min-height:36px}
  .mmh-hier-row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 0;border-bottom:1px solid rgba(207,214,225,.12)}
  .mmh-hier-row strong{font-size:13px;overflow-wrap:anywhere}
  .mmh-hier-actions{display:flex;flex-wrap:wrap;gap:6px;justify-content:flex-end}
  .mmh-hier-actions .mmh-hier-btn{padding:6px 8px;font-size:11px}
  .mmh-hier-form{display:grid;gap:13px;padding-top:15px}
  .mmh-hier-form label{display:grid;gap:6px;font-size:12px;color:#b9c7d8}
  .mmh-hier-form .mmh-hier-help{font-size:12px;color:#b9c7d8;line-height:1.55;margin:0}
  .mmh-hier-form input[type="text"],.mmh-hier-form select{width:100%;min-width:0;padding:12px;border-radius:10px;border:1px solid rgba(196,202,219,.28);background:#24354d;color:#fff}
  .mmh-hier-form label.mmh-hier-toggle{display:flex;flex-direction:row;align-items:center;gap:10px;cursor:pointer}
  .mmh-hier-form label.mmh-hier-toggle input{width:17px;height:17px;accent-color:#d7b879}
  .mmh-hier-form [hidden]{display:none!important}
  .mmh-hier-footer{display:flex;justify-content:flex-end;gap:9px;margin-top:14px}
  #mmhHierarchyNotice[hidden]{display:none!important}
  #txForm .mmh-hier-field:disabled{opacity:.52}
  body.mmh-hier-modal-open{overflow:hidden}
  @media(max-width:700px){.mmh-hier-cards{grid-template-columns:minmax(0,1fr)}.mmh-hier-dialog{padding:16px;border-radius:17px}.mmh-hier-row{align-items:flex-start;flex-direction:column}.mmh-hier-actions{justify-content:flex-start}}
  body.light .mmh-hier-summary{color:#263448;background:linear-gradient(130deg,#fffaf0,#f3f6fa)}
  body.light .mmh-hier-card{background:#fff;color:#263448}body.light .mmh-hier-muted,body.light .mmh-hier-examples{color:#5f7084}
  `;
  document.head.append(css);
}
function close(restore=true){
  if(!overlay)return;
  overlay.remove();overlay=null;document.body.classList.remove('mmh-hier-modal-open');
  if(restore){const target=returnFocus;returnFocus=null;if(target?.isConnected)target.focus?.();}
}
function open(field,mode='list'){
  if(!ready())return notify(tr('Account data is still loading.','账号数据仍在加载。','အကောင့်ဒေတာ ပြန်ရယူနေပါသည်။'));
  const focus=document.activeElement;close(false);returnFocus=focus;
  modalField=field;modalMode=mode;modalOwner=owner();modalEpoch=Number(window.__mmhSessionEpochV1239)||0;drawModal();
}
const modalCurrent=()=>!!overlay&&ready()&&!cloudConflict&&owner()===modalOwner&&configOwner()===modalOwner&&modalEpoch===(Number(window.__mmhSessionEpochV1239)||0);
function drawModal(){
  if(!ready()||owner()!==modalOwner||modalEpoch!==(Number(window.__mmhSessionEpochV1239)||0)){close();return;}
  if(modalMode==='editor'&&overlay){close();return;}
  close(false);
  const overlayNode=elt('div','mmh-hier-overlay'),dialog=elt('section','mmh-hier-dialog');
  overlayNode.append(dialog);
  dialog.dataset.mmhCoachField=modalField;dialog.dataset.mmhCoachMode='list';
  dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');
  const head=elt('header'),title=elt('h3','',tr('Manage ','管理 ','စီမံရန် ')+label(modalField));
  title.id='mmhHierarchyDialogTitle';dialog.setAttribute('aria-labelledby',title.id);
  const headActions=elt('div','mmh-hier-head-actions-v2');
  const graph=controller.read();
  if(modalMode==='archive')title.textContent=label(modalField)+' · Archive Center';
  if(modalField!=='type'&&modalMode!=='archive'){
    const add=btn(tr('+ Add ','+ 添加 ','+ ထည့်ရန် ')+label(modalField),()=>drawEditor(null),'mmh-hier-btn mmh-hier-add-top-v2');
    add.disabled=cloudConflict||!canAddItem(graph,owner(),modalField);headActions.append(add);
  }
  const closeButton=btn('×',close,'mmh-hier-btn mmh-hier-close');
  closeButton.setAttribute('aria-label',tr('Close','关闭','ပိတ်ရန်'));
  headActions.append(closeButton);head.append(title,headActions);dialog.append(head);
  const explain=elt('p','mmh-hier-muted',tr(
    'Used items can only be archived. Archiving hides future choices, not saved history.',
    '已有交易使用过的项目只能归档。归档只隐藏未来的选项，不影响历史记录。',
    'အသုံးပြုပြီးသော အရာများကို သိမ်းဆည်းနိုင်ပြီး မှတ်တမ်းဟောင်းများ မပြောင်းပါ။'));
  if(modalField==='type'){
    title.textContent=tr('Fixed financial directions','固定财务方向','သတ်မှတ်ထားသော ငွေလမ်းကြောင်းများ');
    dialog.append(elt('p','mmh-hier-muted',tr('Existing Type links are preserved. Set up a direction only if it is missing.','保留现有类型关联，仅在缺少方向时进行初始化。','ရှိပြီးသား အမျိုးအစားများကို ထိန်းသိမ်းထားပြီး လိုအပ်သော ငွေလမ်းကြောင်းကိုသာ သတ်မှတ်ပါ။')));
    for(const d of fixedDirections){
      const row=elt('div','mmh-hier-row'),info=elt('div');
      info.append(elt('strong','',fixedDirectionName(d)),elt('div','mmh-hier-muted',directionLabel(d)));row.append(info);
      if(missingDirections(graph).includes(d)){
        const archived=graph.types.find(t=>t.archived&&t.ledgerType===d);
        const setup=btn(archived?tr('Restore','恢复','ပြန်ယူ'):tr('Set up','初始化','သတ်မှတ်ရန်'),()=>{
          if(cloudConflict)return;
          const fresh=controller.read();if(!missingDirections(fresh).includes(d)){drawModal();return;}
          const saved=fresh.types.find(t=>t.archived&&t.ledgerType===d);
          attempt(()=>saved?controller.archive('type',saved.id,false):controller.addType(d,d),drawModal);
        },'mmh-hier-btn');setup.disabled=cloudConflict;row.append(setup);
      }else row.append(elt('span','mmh-hier-muted',tr('Fixed','固定','သတ်မှတ်ပြီး')));
      dialog.append(row);
    }
  }else if(modalMode!=='archive')dialog.append(explain);
  const items=modalField==='type'?[]:graph[modalField==='transaction'?'transactions':'categories'].filter(x=>modalMode!=='archive'||x.archived);
  if(modalField!=='type'&&!items.length)dialog.append(elt('p','mmh-hier-empty',tr('Nothing added yet','尚未添加项目','မထည့်ရသေးပါ')));
  for(const item of items){
    const row=elt('div','mmh-hier-row'),text=elt('div');
    text.append(elt('strong','',item.label));
    let parentInfo='';
    if(modalField==='transaction')parentInfo=graph.types.find(x=>x.id===item.parentId)?.label||'';
    if(modalField==='category')parentInfo=graph.transactions.find(x=>x.id===item.parentId)?.label||'';
    const effectiveType=modalField==='type'?item:modalField==='transaction'?
      graph.types.find(x=>x.id===item.parentId):graph.types.find(x=>
        x.id===graph.transactions.find(t=>t.id===item.parentId)?.parentId);
    text.append(elt('div','mmh-hier-muted',[
      parentInfo,directionLabel(effectiveType?.ledgerType),
      item.archived?tr('Archived','已归档','သိမ်းပြီး'):tr('Active','使用中','အသုံးပြုနေ')
    ].filter(Boolean).join(' · ')));
    row.append(text);
    const actions=elt('div','mmh-hier-actions');
    const used=controller.status(modalField,item.id);
    const children=modalField==='transaction'?graph.categories.filter(c=>c.parentId===item.id):[];
    if(item.archived)actions.append(btn(tr('Restore','恢复','ပြန်ယူ'),()=>{if(modalCurrent())attempt(()=>controller.archive(modalField,item.id,false),drawModal)},'mmh-hier-btn'));
    else{
      if(used==='unused')actions.append(btn(tr('Edit','编辑','ပြင်'),()=>drawEditor(item),'mmh-hier-btn'));
      actions.append(btn(tr('Archive','归档','သိမ်း'),()=>attempt(()=>controller.archive(modalField,item.id,true),drawModal),'mmh-hier-btn'));
    }
    if(used==='unused'&&!children.length)actions.append(btn(tr('Delete','删除','ဖျက်'),()=>drawDelete(item),'mmh-hier-btn mmh-hier-danger'));
    if(used==='unused'&&children.length)text.append(elt('div','mmh-hier-muted',tr('Linked categories: ','关联分类：','ချိတ်ဆက်ထားသော Category: ')+children.length));
    row.append(actions);dialog.append(row);
  }
  if(modalField!=='type'&&modalMode!=='archive'&&!canAddItem(graph,owner(),modalField)){
    const setup=btn(modalField==='transaction'?tr('Set up fixed directions','初始化固定方向','ငွေလမ်းကြောင်း သတ်မှတ်ရန်'):tr('Add a Transaction first','先添加 Transaction','Transaction အရင်ထည့်ပါ'),()=>{
      modalField=modalField==='transaction'?'type':'transaction';drawModal();
    },'mmh-hier-btn');setup.disabled=cloudConflict;explain.after(setup);
  }
  overlayNode.addEventListener('click',e=>{if(e.target===overlayNode)close()});
  overlayNode.addEventListener('keydown',e=>{
    if(e.key==='Escape'){e.preventDefault();close();return;}
    if(e.key!=='Tab')return;
    const focusable=[...dialog.querySelectorAll('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href]')].filter(n=>n.tabIndex>=0&&n.getClientRects().length&&!n.closest('[hidden]'));
    if(!focusable.length){e.preventDefault();dialog.focus();return;}
    const first=focusable[0],last=focusable[focusable.length-1];
    if(e.shiftKey&&(document.activeElement===first||!dialog.contains(document.activeElement))){
      e.preventDefault();last.focus();
    }else if(!e.shiftKey&&(document.activeElement===last||!dialog.contains(document.activeElement))){
      e.preventDefault();first.focus();
    }
  });
  overlay=overlayNode;document.body.append(overlay);document.body.classList.add('mmh-hier-modal-open');
  closeButton.focus();
}
// R13 stage4: shared Add item entry; reuse guarded editors without changing writes.
function r13OpenNested(ids,nodeId,ticket,mode,onBack=null){
  const view=m004Live.manageOverview?.(),currentOwner=owner(),epoch=Number(window.__mmhSessionEpochV1239)||0;
  if(!ready()||cloudConflict||managePaintBusy||m004R4Tab!=='category'||!view?.editable||view.ticket!==ticket||
    !view.roots.some(r=>JSON.stringify(r.ids)===JSON.stringify(ids)))return false;
  const goBack=typeof onBack==='function'?()=>{if(ready()&&!cloudConflict&&owner()===currentOwner&&configOwner()===currentOwner&&epoch===(Number(window.__mmhSessionEpochV1239)||0)&&m004R4Tab==='category')onBack()}:null;
  close(); // The native dialog opens above the unchanged classification tree.
  if(m004Live.focusManage?.(ids,nodeId,ticket,mode,goBack)===true)return true;
  notify(tr('Refresh categories before making a change.','请刷新分类后再进行修改。','ပြင်ဆင်မှု မလုပ်မီ အမျိုးအစားများကို ပြန်လည်ဖွင့်ပါ။'));return false;
}
// R13: one archive entry, preserving existing per-level restore and deletion safeguards.
function openR13Archive(){
  if(!ready()||cloudConflict||managePaintBusy)return;
  open('category','list');
  if(!modalCurrent())return;
  const dialog=overlay.querySelector('.mmh-hier-dialog');
  if(!dialog)return;
  dialog.replaceChildren();dialog.dataset.mmhCoachMode='archive';
  const head=elt('header'),title=elt('h3','',tr('Archive Center','归档中心','သိမ်းဆည်းမှုစင်တာ'));
  title.id='mmhHierarchyDialogTitle';
  const dismiss=btn('×',()=>close(),'mmh-hier-btn mmh-hier-close');
  dismiss.setAttribute('aria-label',tr('Close','关闭','ပိတ်ရန်'));head.append(title,dismiss);dialog.append(head);
  const graph=controller.read(),overview=m004Live.manageOverview?.();
  for(const [field,items] of [['transaction',graph.transactions],['category',graph.categories]]){
    const row=elt('div','mmh-hier-row'),info=elt('strong','',label(field)+' · '+items.filter(x=>x.archived).length);
    const action=btn(tr('View','查看','ကြည့်ရန်'),()=>{
      if(!modalCurrent()||!row.isConnected||managePaintBusy)return;
      modalField=field;modalMode='archive';drawModal();
    },'mmh-hier-btn');row.append(info,action);dialog.append(row);
  }
  const row=elt('div','mmh-hier-row'),count=overview?.roots?.reduce((n,r)=>n+r.nodes.filter(x=>x.archived).length,0);
  row.append(elt('strong','',tr('Subcategory','子分类','အုပ်စုခွဲငယ်')+(Number.isInteger(count)?' · '+count:'')));
  const action=btn(tr('View','查看','ကြည့်ရန်'),()=>{
    if(!modalCurrent()||!row.isConnected)return;
    const v=m004Live.manageOverview?.(),first=v?.roots?.[0];
    if(!v?.editable||v.ticket!==overview?.ticket||!first)return;
    r13OpenNested(first.ids,'',v.ticket,'archive',openR13Archive);
  },'mmh-hier-btn');action.disabled=!overview?.editable||!overview?.roots?.length;row.append(action);dialog.append(row);
  dismiss.focus();
}
function openR13AddItem(initialField='',initialRoot=null){
  if(!ready()||cloudConflict||managePaintBusy)return;
  open('category','list');
  if(!modalCurrent())return;
  const dialog=overlay.querySelector('.mmh-hier-dialog');
  if(!dialog)return;
  dialog.replaceChildren();dialog.dataset.mmhCoachMode='add';dialog.dataset.m004R15Wizard='true';
  const head=elt('header'),title=elt('h3','',tr('Add item','添加项目','အရာထည့်ရန်'));
  title.id='mmhHierarchyDialogTitle';
  const dismiss=btn('×',()=>close(),'mmh-hier-btn mmh-hier-close');
  dismiss.setAttribute('aria-label',tr('Close','关闭','ပိတ်ရန်'));
  head.classList.add('m004-r14-head');const back=btn('‹ Back',()=>close(),'mmh-hier-btn');head.append(back,title,dismiss);dialog.append(head);dialog.append(elt('p','m004-r15-subtitle',tr('Create a new transaction, category, or subcategory.','创建新的交易分类或子分类。','Transaction၊ အုပ်စု သို့မဟုတ် အုပ်စုခွဲ အသစ်ထည့်ရန်။')));
  const steps=elt('div','m004-r14-steps');for(const [i,t] of ['1. Choose Type','2. Details','3. Confirm'].entries()){const step=elt('span','',t);step.dataset.current=String(i===0);steps.append(step)}dialog.append(steps);
  const fieldLabel=elt('label'),select=elt('select');
  fieldLabel.append(elt('span','',tr('Item type','项目类型','အရာအမျိုးအစား')),select);
  select.setAttribute('aria-label',tr('Item type','项目类型','အရာအမျိုးအစား'));
  const graph=controller.read(),overview=m004Live.manageOverview?.();
  const fields=[['transaction',label('transaction'),canAddItem(graph,owner(),'transaction')],
    ['category',label('category'),canAddItem(graph,owner(),'category')],
    ['subcategory',tr('Subcategory','子分类','အုပ်စုခွဲငယ်'),overview?.editable===true&&!!overview.roots.length]];
  const placeholder=elt('option','',tr('Select item type','选择项目类型','အမျိုးအစားရွေးရန်'));
  placeholder.value='';placeholder.disabled=true;placeholder.selected=true;select.append(placeholder);
  for(const [field,name,available] of fields){const option=elt('option','',name);option.value=field;option.disabled=!available;select.append(option)}
  const form=elt('div','mmh-hier-form m004-r16-choose');form.append(fieldLabel);
  const rootLabel=elt('label','m004-r16-linked m004-r17-parent'),rootChoice=elt('select');
  rootLabel.append(elt('span','',tr('Parent category','上级分类','မူလအုပ်စု')),rootChoice);
  const empty=elt('option','',tr('Select category','选择分类','အုပ်စုရွေးရန်'));empty.value='';empty.disabled=true;empty.selected=true;rootChoice.append(empty);
  for(const [index,root] of (overview?.roots??[]).entries()){const option=elt('option','',root.label);option.value=String(index);option.dataset.m004Direction=graph.types.find(t=>t.id===root.ids.type)?.ledgerType||'';rootChoice.append(option)}
  rootLabel.hidden=true;form.append(rootLabel);dialog.append(form);
  const footer=elt('div','mmh-hier-footer');
  const next=btn(tr('Continue','继续','ဆက်လုပ်ရန်'),()=>{
    if(!modalCurrent()||!select.isConnected||managePaintBusy)return;
    const field=select.value,fresh=controller.read();
    if(field==='subcategory'){
      const v=m004Live.manageOverview?.(),chosen=rootChoice.value===''?null:overview?.roots?.[Number(rootChoice.value)];
      if(!chosen||!v?.editable||v.ticket!==overview.ticket)return;
      r13OpenNested(chosen.ids,'',v.ticket,'add',()=>openR13AddItem('subcategory',chosen.ids));return;
    }
    if(!['transaction','category'].includes(field)||!canAddItem(fresh,owner(),field))return;
    modalField=field;modalMode='editor';drawEditor(null,null,true);
  },'mmh-hier-btn m004-r4-primary');
  const update=()=>{rootLabel.hidden=select.value!=='subcategory';rootLabel.style.display=rootLabel.hidden?'none':'';next.disabled=!fields.some(([field,,available])=>field===select.value&&available)||(select.value==='subcategory'&&!rootChoice.value)};
  if(fields.some(([f,,ok])=>f===initialField&&ok))select.value=initialField;if(initialRoot){const index=overview?.roots?.findIndex(r=>JSON.stringify(r.ids)===JSON.stringify(initialRoot));if(Number.isInteger(index)&&index>=0)rootChoice.value=String(index)}next.disabled=true;select.addEventListener('change',update);rootChoice.addEventListener('change',update);update();
  footer.append(btn(tr('Cancel','取消','မလုပ်တော့'),()=>close(),'mmh-hier-btn'),next);dialog.append(footer);select.focus();
}
function drawDelete(item,returnToTree=false){
  if(!modalCurrent())return;
  if(controller.status(modalField,item.id)!=='unused'||(modalField==='transaction'&&controller.read().categories.some(c=>c.parentId===item.id))){if(returnToTree)close();else drawModal();return;}
  const dialog=overlay.querySelector('.mmh-hier-dialog');dialog.replaceChildren();
  dialog.dataset.mmhCoachMode='delete';
  const title=elt('h3','',tr('Delete unused item?','删除未使用的项目？','မသုံးရသေးသော အရာကိုဖျက်မလား'));
  title.id='mmhHierarchyDialogTitle';
  const leave=returnToTree?()=>close():drawModal;
  const head=elt('header','m004-r14-head'),back=btn('‹ Back',()=>{if(!managePaintBusy)leave()},'mmh-hier-btn'),x=btn('×',()=>{if(!managePaintBusy)close()},'mmh-hier-btn mmh-hier-close');x.setAttribute('aria-label','Close');head.append(back,title,x);dialog.append(head);
  dialog.append(elt('p','m004-r15-notice m004-r15-warning',item.label+' — '+tr('Only unused items can be deleted. This action cannot be undone.','仅可删除未使用的项目。此操作无法撤销。','အသုံးမပြုရသေးသော အရာများသာ ဖျက်နိုင်သည်။ ပြန်ယူ၍မရပါ။')));
  const footer=elt('div','mmh-hier-footer');
  footer.append(btn(tr('Cancel','取消','မလုပ်တော့'),()=>{if(!managePaintBusy)leave()},'mmh-hier-btn'));
  footer.append(btn(tr('Delete','确认删除','ဖျက်'),()=>{if(modalCurrent()&&controller.status(modalField,item.id)==='unused'&&!(modalField==='transaction'&&controller.read().categories.some(c=>c.parentId===item.id)))attempt(()=>controller.delete(modalField,item.id),leave)},'mmh-hier-btn mmh-hier-danger'));
  dialog.append(footer);footer.querySelector('button')?.focus();
}
function drawR15Archive(item){
  if(!modalCurrent())return;
  const field=modalField,dialog=overlay.querySelector('.mmh-hier-dialog');if(!dialog)return;
  dialog.replaceChildren();dialog.dataset.mmhCoachMode='archive-confirm';
  const restoring=item.archived,action=restoring?tr('Restore','恢复','ပြန်ယူ'):tr('Archive','归档','သိမ်း');
  const title=elt('h3','',action+' '+label(field));title.id='mmhHierarchyDialogTitle';
  const head=elt('header','m004-r14-head'),leave=()=>{if(!managePaintBusy)close()},x=btn('×',leave,'mmh-hier-btn mmh-hier-close');x.setAttribute('aria-label','Close');head.append(btn('‹ Back',leave,'mmh-hier-btn'),title,x);dialog.append(head);
  dialog.append(elt('p','m004-r15-notice',item.label+' — '+(restoring?tr('Restore this item to the classification tree.','恢复至分类树。','အုပ်စုစာရင်းသို့ ပြန်ယူရန်။'):tr('Hide this item from active choices. Existing transaction history is preserved.','从可选分类中隐藏，保留历史交易。','ရှိပြီးသား မှတ်တမ်းများကို ထိန်းသိမ်းထားမည်။'))));
  const footer=elt('div','mmh-hier-footer');footer.append(btn(tr('Cancel','取消','မလုပ်တော့'),leave,'mmh-hier-btn'),btn(action,()=>{if(!modalCurrent())return;const graph=controller.read(),current=graph[field==='transaction'?'transactions':'categories'].find(n=>n.id===item.id);if(!current||current.archived!==restoring||current.label!==item.label||current.parentId!==item.parentId)return;attempt(()=>controller.archive(field,item.id,!restoring),()=>close())},'mmh-hier-btn m004-r4-primary'));dialog.append(footer);
}
function drawEditor(item,inline=null,fromAdd=false,returnToTree=false){
  const field=inline?.field??modalField;
  if((!overlay&&!inline)||field==='type'||cloudConflict||(!inline&&!modalCurrent())||inline&&(!inline.current()||item))return;
  const graph=controller.read(),graphKey=JSON.stringify(graph);
  const dialog=inline?.host??overlay.querySelector('.mmh-hier-dialog');dialog.replaceChildren();
  dialog.dataset.mmhCoachMode=item?'edit':'add';if(fromAdd)dialog.dataset.m004R15Wizard='true';else delete dialog.dataset.m004R15Wizard;
  const title=elt('h3','',tr(item?'Edit ':'Add ',item?'编辑 ':'添加 ',item?'ပြင်ရန် ':'အသစ်ထည့်ရန် ')+label(field));
  let confirmStage=false,stageBar=null,backButton=null;
  if(!inline){const head=elt('header','m004-r14-head'),mainTitle=fromAdd?elt('h3','',tr('Add item','添加项目','အရာထည့်ရန်')):title;mainTitle.id='mmhHierarchyDialogTitle';backButton=btn('‹ Back',()=>{if(!modalCurrent()||managePaintBusy)return;if(confirmStage){setConfirm(false);return}if(fromAdd){openR13AddItem(field);return}close()},'mmh-hier-btn');const x=btn('×',()=>{if(!managePaintBusy)close()},'mmh-hier-btn mmh-hier-close');x.setAttribute('aria-label','Close');head.append(backButton,mainTitle,x);dialog.append(head);if(fromAdd){dialog.append(elt('p','m004-r15-subtitle',tr('Create a new transaction, category, or subcategory.','创建新的交易分类或子分类。','Transaction၊ အုပ်စု သို့မဟုတ် အုပ်စုခွဲ အသစ်ထည့်ရန်။')));stageBar=elt('div','m004-r14-steps');dialog.append(stageBar);title.classList.add('m004-r15-section-title');title.dataset.m004Item=field;dialog.append(title)}}
  const form=elt('form','mmh-hier-form'+(inline?' m004-r4-inline-form':''));
  const control=(title,node)=>{
    const l=elt('label');if(fromAdd)l.classList.add(node.tagName==='SELECT'?'m004-r16-linked':'m004-r16-name');l.append(elt('span','',title),node);form.append(l);return node;
  };
  const name=elt('input');name.type='text';name.maxLength=40;name.required=true;
  name.value=item?.label||'';
  control(tr('Name','名称','အမည်'),name);
  let typeChoice=null,parentChoice=null,kindChoice=null,advancedToggle=null;
  const calculationHelp=()=>form.append(elt('p','mmh-hier-help',tr(
    'These are calculation rules, not preset Type or Transaction entries. Choose the real financial direction before saving.',
    '这些只是金额计算规则，不是系统预设的类型或交易项目。保存前请选择正确的收支方向。',
    'ဤအရာများသည် ငွေပမာဏတွက်ချက်ရန် စည်းမျဉ်းများသာဖြစ်ပြီး ကြိုတင်ထည့်ထားသော အမျိုးအစား / ငွေစာရင်းများ မဟုတ်ပါ။'
  )));
  if(!item&&field==='type'){
    typeChoice=requireSelection(elt('select'),tr(
      'Choose income, expense or transfer…','请选择收入、支出或转账…','ဝင်ငွေ၊ အသုံးစရိတ် သို့မဟုတ် ငွေလွှဲကို ရွေးပါ…'));
    for(const type of ['Income','Expense','Transfer'])
      typeChoice.append(makeOption(type,tr(type,type==='Income'?'收入':type==='Expense'?'支出':'转账',
        type==='Income'?'ဝင်ငွေ':type==='Expense'?'အသုံးစရိတ်':'ငွေလွှဲ'),type));
    control(tr('Balance direction','收支方向（用于余额计算）','ငွေလက်ကျန်တွက်ချက်မှု အမျိုးအစား'),typeChoice);
    calculationHelp();
  }
  if(!item&&field==='transaction'){
    parentChoice=requireSelection(elt('select'),tr(
      'Choose a Type to link…','请选择要关联的 Type…','ချိတ်ဆက်မည့် Type ကို ရွေးပါ…'));
    for(const type of graph.types.filter(x=>!x.archived)){
      const option=makeOption(type.id,type.label+' · '+directionLabel(type.ledgerType),type.id);
      if(fromAdd)option.dataset.m004Direction=type.ledgerType||'';
      parentChoice.append(option);
    }
    control(tr('Linked Type','关联 Type','ချိတ်ဆက်ထားသော Type'),parentChoice);
    const inherited=elt('p','mmh-hier-help',tr(
      'Choose a Type first. Its financial direction is inherited automatically.',
      '请先选择 Type。资金增减方向将自动继承 Type。',
      'Type ကို ရွေးပါ။ ငွေတိုး/လျော့သည် Type အတိုင်း ဖြစ်ပါမည်။'));
    inherited.setAttribute('role','status');form.append(inherited);
    advancedToggle=elt('input');advancedToggle.type='checkbox';advancedToggle.disabled=true;
    const toggleLabel=elt('label','mmh-hier-toggle');
    toggleLabel.append(advancedToggle,elt('span','',tr(
      'Special accounting purpose (loans / adjustments)',
      '特殊记账用途（借款 / 余额调整）',
      'အထူးစာရင်းအမျိုးအစား (ချေးငွေ / ညှိနှိုင်းမှု)')));
    form.append(toggleLabel);
    kindChoice=requireSelection(elt('select'),tr(
      'Choose special accounting purpose…','请选择特殊记账用途…',
      'အထူးစာရင်းအမျိုးအစား ရွေးပါ…'));
    const kindLabel=control(tr('Special accounting purpose','特殊记账用途',
      'အထူးစာရင်းအမျိုးအစား'),kindChoice).closest('label');
    kindLabel.hidden=true;
    form.append(elt('p','mmh-hier-help',tr(
      'Ordinary income/expense/transfer follows Type; enable the option above only for special accounting. This never reverses Type direction.',
      '普通收入、支出、转账自动继承 Type；仅借款、调整等特殊交易需要开启上方选项，且不能改变 Type 的资金方向。',
      'သာမန် ဝင်ငွေ၊ အသုံးစရိတ်နှင့် ငွေလွှဲသည် Type ကို လိုက်နာသည်။ အထူးစာရင်းအတွက်သာ အထက်ပါ ရွေးချယ်မှုကိုဖွင့်ပါ။')));
    const redrawKinds=()=>{
      const parent=graph.types.find(x=>x.id===parentChoice.value);
      if(fromAdd)inherited.dataset.m004Direction=parent?.ledgerType||'';
      inherited.textContent=parent?
        tr('Balance effect: ','资金变化：','ငွေလက်ကျန်: ')+directionLabel(parent.ledgerType):
        tr('Choose a Type first. Its financial direction is inherited automatically.',
          '请先选择 Type。资金增减方向将自动继承 Type。',
          'Type ကို ရွေးပါ။ ငွေတိုး/လျော့သည် Type အတိုင်း ဖြစ်ပါမည်။');
      kindChoice.replaceChildren();
      requireSelection(kindChoice,tr('Choose special accounting purpose…',
        '请选择特殊记账用途…','အထူးစာရင်းအမျိုးအစား ရွေးပါ…'));
      const regular=parent?regularLedgerKind(parent.ledgerType):null;
      let extras=0;
      for(const id of ['Income|Income','Expense|Expense','Expense|Personal','Income|Loans','Expense|Loans',
          'Transfer|Transfer','Income|Data Adjustment','Expense|Data Adjustment']){
        const kind=ledgerKind(id);
        if(parent&&kind?.type===parent.ledgerType&&id!==regular){
          kindChoice.append(makeOption(id,meaning(id),id));extras++;
        }
      }
      advancedToggle.disabled=!parent||extras===0;
      if(advancedToggle.disabled)advancedToggle.checked=false;
      kindLabel.hidden=!advancedToggle.checked;
      kindChoice.disabled=!advancedToggle.checked;
      kindChoice.required=advancedToggle.checked;
    };
    advancedToggle.addEventListener('change',redrawKinds);
    parentChoice.addEventListener('change',()=>{
      advancedToggle.checked=false;redrawKinds();
    });
    redrawKinds();
  }
  if(!item&&field==='category'){
    parentChoice=requireSelection(elt('select'),tr(
      'Choose a Transaction to link…','请选择要关联的 Transaction…','ချိတ်ဆက်မည့် Transaction ကို ရွေးပါ…'));
    for(const t of graph.transactions.filter(x=>!x.archived&&
      graph.types.some(type=>type.id===x.parentId&&!type.archived))){
      const parent=graph.types.find(x=>x.id===t.parentId);
      const option=makeOption(t.id,(parent?.label||'')+' → '+t.label,t.id);option.dataset.m004Direction=parent?.ledgerType||'';parentChoice.append(option);
    }
    control(tr('Linked Transaction','关联 Transaction','ချိတ်ဆက်ထားသော Transaction'),parentChoice);
    // Existing native financial reports encode Transfer and Data Adjustment
    // with fixed canonical Category labels. Guide the owner in the modal,
    // rather than accepting a free-form name that cannot be saved. This
    // only fills the unsaved input AFTER explicit parent selection and
    // never seeds a Category into the owner configuration.
    const fixedHelp=elt('p','mmh-hier-help');fixedHelp.hidden=true;form.append(fixedHelp);
    let previousFixed='';
    const updateFixedCategory=()=>{
      if(previousFixed&&name.readOnly&&name.value===previousFixed)name.value='';
      name.readOnly=false;previousFixed='';
      const tx=graph.transactions.find(x=>x.id===parentChoice.value);
      const group=ledgerKind(tx?.kindId)?.categoryGroup||'';
      const requiredName=group==='Transfer'?'Transfer':
        group==='Data Adjustment'?'Data Adjustment':'';
      fixedHelp.hidden=!requiredName;
      fixedHelp.textContent=requiredName?tr(
        'This special accounting purpose uses the fixed Category “'+requiredName+
        '” for compatibility with existing financial reports. It is created only after you press Save.',
        '此特殊记账用途需要使用固定 Category“'+requiredName+
        '”，以保护现有财务报表。只有点击 Save 后才会真正创建。',
        'ဤအထူးစာရင်းအတွက် Category အမည် “'+requiredName+
        '” ကိုသာ အသုံးပြုပါ။ Save နှိပ်မှသာ ဖန်တီးမည်။'):'';
      if(requiredName){name.value=requiredName;name.readOnly=true;previousFixed=requiredName;}
    };
    parentChoice.addEventListener('change',updateFixedCategory);
    updateFixedCategory();
  }
  form.addEventListener('submit',e=>{
    e.preventDefault();
    if(!form.isConnected||(inline?!inline.current():!modalCurrent())||safe(()=>JSON.stringify(controller.read()))!==graphKey)return;
    const value=name.value.trim();
    if(!value||!form.checkValidity())return;
    // HTML form validity can be bypassed by programmatic submit events.
    // Recheck that every new financial mapping is explicitly selected.
    if(!item&&((field==='type'&&!typeChoice?.value)||
      (field==='transaction'&&(!parentChoice?.value||(advancedToggle?.checked&&!kindChoice?.value)))||
      (field==='category'&&!parentChoice?.value)))return;
    if(fromAdd&&!confirmStage){setConfirm(true);return;}
    attempt(()=>{
      if(item)controller.rename(field,item.id,value);
      else if(field==='type')controller.addType(value,typeChoice.value);
      else if(field==='transaction'){
        const linkedType=graph.types.find(x=>x.id===parentChoice.value);
        const purpose=advancedToggle.checked?kindChoice.value:
          regularLedgerKind(linkedType?.ledgerType);
        if(!purpose)throw Error('Select a valid Type before saving');
        controller.addTransaction(value,parentChoice.value,purpose);
      }else controller.addCategory(value,parentChoice.value);
    },inline?inline.saved:(returnToTree||fromAdd)?()=>close():drawModal);
  });
  const footer=elt('div','mmh-hier-footer');
  footer.append(btn(tr('Cancel','取消','မလုပ်တော့'),inline?inline.cancel:(fromAdd||returnToTree)?()=>{if(!managePaintBusy)close()}:drawModal,'mmh-hier-btn'));
  const save=elt('button','mmh-hier-btn'+(inline||fromAdd?' m004-r4-primary':''),inline?tr('+ Add','+ 添加','+ ထည့်ရန်'):fromAdd?tr('Continue','继续','ဆက်လုပ်ရန်'):tr('Save','保存','သိမ်း'));save.type='submit';footer.append(save);
  const summary=elt('section','m004-r14-summary');summary.hidden=true;
  const details=[...form.children];
  const setConfirm=next=>{
    confirmStage=next;
    if(stageBar){stageBar.replaceChildren();for(const [i,labelText] of ['1. Choose Type','2. Details','3. Confirm'].entries()){const step=elt('span','',labelText);step.dataset.current=String(i===(next?2:1));stageBar.append(step)}}
    // Keep original required controls and all validation/special-accounting guards intact.
    form.classList.toggle('m004-r14-confirming',next);summary.hidden=!next;
    if(next){
      summary.replaceChildren(elt('h4','',tr('Confirm new item','确认新项目','အရာအသစ် အတည်ပြုရန်')));
      const row=(caption,value,tone='')=>{const r=elt('div','m004-r16-summary-row');r.append(elt('span','m004-r16-caption',caption));const v=elt('strong','m004-r16-value',value);if(tone)v.dataset.m004Tone=tone;r.append(v);summary.append(r)};
      row(tr('Item type','项目类型','အရာအမျိုးအစား'),label(field),field);
      row(tr('Name','名称','အမည်'),name.value.trim());
      if(parentChoice?.selectedOptions?.[0]){const parent=field==='transaction'?graph.types.find(t=>t.id===parentChoice.value):graph.types.find(t=>t.id===graph.transactions.find(x=>x.id===parentChoice.value)?.parentId);row(field==='transaction'?tr('Linked Type','关联 Type','ချိတ်ဆက်ထားသော Type'):tr('Linked Transaction','关联 Transaction','ချိတ်ဆက်ထားသော Transaction'),parentChoice.selectedOptions[0].textContent,parent?.ledgerType||'')}
      if(advancedToggle?.checked&&kindChoice?.selectedOptions?.[0])row(tr('Special accounting purpose','特殊记账用途','အထူးစာရင်းအမျိုးအစား'),kindChoice.selectedOptions[0].textContent);
    }
    save.textContent=next?tr('Save','保存','သိမ်း'):tr('Continue','继续','ဆက်လုပ်ရန်');
    if(next)save.focus();else if(fromAdd)name.focus();
  };
  if(fromAdd){for(const n of details)n.classList.add('m004-r14-details');form.append(summary);}
  form.append(footer);dialog.append(form);if(fromAdd)setConfirm(false);if(!inline)name.focus();
}
let m004R4Tab='category',m004R4Owner='',m004R4Generation=-1,m004R4Inline=null,m004R4Filter='all',m004R4Search='';
const m004R4Expanded=new Set();
let m004R7PickerDisposers=[];
function clearM004ManagePickers(){const old=m004R7PickerDisposers;m004R7PickerDisposers=[];for(const dispose of old)try{dispose()}catch{}}
function mountM004ManagePickers(editor){for(const select of editor.querySelectorAll('select'))try{const dispose=window.MMHM004PickerR4?.mount(select);if(typeof dispose==='function')m004R7PickerDisposers.push(dispose)}catch{/* Native select fallback */}}
function manager(){
  const host=$('mmhManagerCategoriesPanelV445');
  try{window.MMHM004PickerR4?.dismissManage?.()}catch{}
  clearM004ManagePickers();
  if(!host)return;
  if(!owner()||owner()!==configOwner()){
    host.classList.remove('mmh-hierarchy-active');delete host.dataset.m004R4Tab;m004R4Inline=null;m004R4Owner='';m004R4Generation=-1;m004R4Filter='all';m004R4Search='';m004R4Expanded.clear();$('mmhHierarchyManage')?.remove();close();return;
  }
  style();host.classList.add('mmh-hierarchy-active');
  let root=$('mmhHierarchyManage');
  if(!root){root=elt('section','mmh-hier-summary');root.id='mmhHierarchyManage';host.prepend(root);}
  root.replaceChildren();
  const top=elt('div','mmh-hier-top'),heading=elt('div');
  heading.append(elt('h3','',tr('Manage Transaction Fields','管理记账字段','ငွေစာရင်းအကွက်များ စီမံရန်')));
  heading.append(elt('span','mmh-hier-muted',tr('Transaction & category settings','交易与分类设置','ငွေစာရင်းနှင့် အုပ်စုခွဲ သတ်မှတ်ချက်များ')));
  top.append(heading,elt('span','mmh-hier-step',ready()?
    tr('Linked setup','关联管理','ချိတ်ဆက်စီမံ'):tr('Loading account','正在加载账号','အကောင့်ပြန်ရယူနေ')));root.append(top);
  const graph=safe(()=>controller.read());
  const fixed=elt('div','mmh-hier-fixed-v2');
  fixed.append(elt('strong','',tr('Fixed Type','固定类型','သတ်မှတ်ထားသော အမျိုးအစား')));
  for(const d of fixedDirections)fixed.append(elt('span','mmh-hier-fixed-pill-v2',fixedDirectionName(d)+' '+(d==='Income'?'+':d==='Expense'?'−':'⇄')));
  if(graph&&missingDirections(graph).length){
    const setup=btn(tr('Set up missing directions','初始化缺少的方向','လိုအပ်သော ငွေလမ်းကြောင်း သတ်မှတ်ရန်'),()=>open('type'),'mmh-hier-btn');
    setup.disabled=!ready()||cloudConflict;fixed.append(setup);
  }
  root.append(fixed);
  // Shared UI entry. Existing guarded modal editors remain authoritative for legacy items.
  const buildOwner=owner(),buildGeneration=Number(window.__mmhSessionEpochV1239)||0;
  if(m004R4Owner!==buildOwner||m004R4Generation!==buildGeneration){m004R4Owner=buildOwner;m004R4Generation=buildGeneration;m004R4Tab='category';m004R4Inline=null;m004R4Filter='all';m004R4Search='';m004R4Expanded.clear()}
  const current=()=>root.isConnected&&owner()===buildOwner&&configOwner()===buildOwner&&ready()&&!cloudConflict&&buildGeneration===(Number(window.__mmhSessionEpochV1239)||0);
  host.dataset.m004R4Tab=m004R4Tab;
  if(m004R4Tab==='subcategory')root.append(btn(tr('Back to classification tree','返回分类树','အုပ်စုခွဲစာရင်းသို့ ပြန်ရန်'),()=>{if(!current())return;m004R4Tab='category';m004R4Inline=null;manager()},'mmh-hier-btn'));
  const overview=m004Live.manageOverview?.();
  if(m004R4Tab!=='subcategory'&&overview&&!overview.busy&&(overview.pending||!overview.editable)){
    const review=btn(overview.pending||overview.status==='review-required'?'Review pending subcategory change':'Subcategory status / reload',()=>{if(!root.isConnected||owner()!==buildOwner||buildGeneration!==(Number(window.__mmhSessionEpochV1239)||0))return;m004R4Tab='subcategory';m004R4Inline=null;manager()},'mmh-hier-btn');
    root.append(review);
  }
  if(m004R4Tab!=='subcategory'){
    const field=m004R4Tab,items=graph?.[field==='transaction'?'transactions':'categories']||[];
    m004R4Inline=null;
    const canAdd=!!graph&&current()&&!host.closest('form')&&(canAddItem(graph,owner(),'transaction')||canAddItem(graph,owner(),'category')||overview?.editable===true);
    const toolbar=elt('div','m004-r12-toolbar'),heading=elt('h4','',field==='category'?'Manage categories':label(field)+' Settings'),tools=elt('div','m004-r4-actions');
    const add=btn(tr('+ Add item','+ 添加项目','+ အရာထည့်ရန်'),()=>{if(!current()||!canAdd||m004R4Tab!==field)return;openR13AddItem()},'mmh-hier-btn m004-r4-primary');
    add.disabled=!canAdd;
    const archive=btn('',()=>{if(current()&&m004R4Tab===field)openR13Archive()},'mmh-hier-btn m004-r4-icon-action');archive.dataset.m004Action='archive';archive.setAttribute('aria-label','Archive Center');archive.title='Archive Center';archive.disabled=!current();
    tools.append(add,archive);toolbar.append(heading,tools);root.append(toolbar);
    const list=elt('section','m004-r4-list'),listHead=elt('div','m004-r4-list-head');listHead.append(elt('h4','',field==='category'?'Classification tree':label(field)+' List'));
    const filters=elt('div','m004-r4-filter'),search=elt('input','m004-r4-search');search.type='search';search.placeholder='Search category…';search.setAttribute('aria-label','Search category');search.value=m004R4Search;
    const filterButtons=[];
    for(const value of ['all','Income','Expense','Transfer']){
      const b=btn(value==='all'?'All Types':value,()=>{if(!current()||!list.isConnected)return;m004R4Filter=value;applyFilter()},'mmh-hier-btn');b.dataset.direction=value;filterButtons.push(b);filters.append(b);
    }
    const filterBar=elt('div','m004-r13-filter-bar');filterBar.append(filters,search);listHead.append(filterBar);list.append(listHead);
    const rows=[],transactionBranches=new Map();
    const rootMap=new Map((overview?.roots??[]).map(r=>[JSON.stringify([r.ids.type,r.ids.transaction,r.ids.category]),r]));
    const goNested=(r,nodeId,source,mode='edit')=>{
      if(!current()||!source.isConnected||!overview?.editable||m004R4Tab!=='category')return;
      r13OpenNested(r.ids,nodeId,overview.ticket,mode);
    };
    const noMatches=elt('p','mmh-hier-muted','No matching items');noMatches.hidden=true;
    function applyFilter(){
      let count=0;const q=m004R4Search.trim().toLowerCase();
      const directionMatches=d=>m004R4Filter==='all'||d===m004R4Filter;
      for(const branch of transactionBranches.values())branch.matches=0;
      for(const r of rows){
        const show=directionMatches(r.direction)&&(!q||r.name.includes(q));
        r.node.hidden=!show;if(show){count++;if(r.branch)r.branch.matches++}
        if(r.nested){const expanded=!!q&&show||m004R4Expanded.has(r.rootKey);r.nested.hidden=!expanded;r.toggle.textContent=expanded?'⌄':'›';r.toggle.setAttribute('aria-expanded',String(expanded))}
      }
      for(const branch of transactionBranches.values()){
        const show=directionMatches(branch.direction)&&(!q||branch.matches>0||branch.name.includes(q));
        branch.node.hidden=!show;if(show)count++;
        const expanded=!!q&&show||!m004R4Expanded.has(branch.key);
        branch.children.hidden=!expanded;branch.toggle.textContent=expanded?'⌄':'›';branch.toggle.setAttribute('aria-expanded',String(expanded));
      }
      for(const b of filterButtons)b.setAttribute('aria-pressed',String(b.dataset.direction===m004R4Filter));
      noMatches.hidden=count!==0;
    }
    search.addEventListener('input',()=>{if(!current()||!list.isConnected)return;m004R4Search=search.value;applyFilter()});
    // Reuse the existing guarded legacy actions for both levels; no new writes.
    function legacyActions(kind,item,actions,source){
      const act=mode=>{
        if(!current()||!source.isConnected||!list.isConnected)return;
        const fresh=safe(()=>controller.read()),freshItem=fresh?.[kind==='transaction'?'transactions':'categories']?.find(x=>x.id===item.id);
        if(!freshItem||freshItem.archived!==item.archived||freshItem.label!==item.label||freshItem.parentId!==item.parentId)return;
        if(mode==='archive'){open(kind,'editor');if(overlay)drawR15Archive(freshItem);return}
        const usage=safe(()=>controller.status(kind,freshItem.id),'unknown'),children=kind==='transaction'&&fresh.categories.some(x=>x.parentId===item.id);
        if(mode==='delete'&&(usage!=='unused'||children)){
          if(usage==='used')notify(tr('This item cannot be deleted because it has linked records. To delete it, first remove the linked records. You can also archive it.','此项目已有关联记录，暂时不能删除。如需删除，请先清除关联记录，也可以选择归档。','ဆက်စပ်မှတ်တမ်းများရှိသဖြင့် ဤအရာကို ဖျက်၍မရပါ။ ဖျက်လိုပါက ဆက်စပ်မှတ်တမ်းများကို ဦးစွာ ဖယ်ရှားပါ။ သိမ်းဆည်းထားနိုင်သည်။'));
          else if(children)notify(tr('This item cannot be deleted while it has child categories. Remove the child categories first or archive this item.','此项目仍有下级分类，暂时不能删除。请先处理下级分类，或选择归档。','အောက်ဆင့်အမျိုးအစားများ ရှိနေသဖြင့် ဖျက်၍မရပါ။ အောက်ဆင့်အမျိုးအစားများကို ဦးစွာ ရှင်းလင်းပါ သို့မဟုတ် သိမ်းဆည်းပါ။'));
          else notify(tr('Deletion eligibility cannot be verified. Reload the records and try again.','暂时无法确认删除资格，请重新加载记录后再试。','ဖျက်ခွင့်ကို အတည်မပြုနိုင်သေးပါ။ မှတ်တမ်းများကို ပြန်ဖွင့်ပြီး ထပ်ကြိုးစားပါ။'));
          return;
        }
        if(usage!=='unused')return;
        open(kind,'editor');if(!overlay)return;mode==='edit'?drawEditor(freshItem,null,false,true):drawDelete(freshItem,true);
      };
      const used=safe(()=>controller.status(kind,item.id),'unknown'),hasChildren=kind==='transaction'&&graph.categories.some(x=>x.parentId===item.id);
      if(!item.archived&&used==='unused')actions.append(btn('Edit',()=>act('edit'),'mmh-hier-btn'));
      actions.append(btn(item.archived?'Restore':'Archive',()=>act('archive'),'mmh-hier-btn'));
      const canDelete=used==='unused'&&!hasChildren;
      const trash=btn('Delete',()=>act('delete'),canDelete?'mmh-hier-btn mmh-hier-danger':'mmh-hier-btn');
      if(!canDelete){trash.dataset.mmhDeleteBlockedR29='true';trash.style.opacity='.55';}
      actions.append(trash);
      for(const b of actions.children){b.disabled=!current();const action=({Edit:'edit',Archive:'archive',Restore:'restore',Delete:'delete'})[b.textContent];if(action){b.dataset.m004Action=action;b.classList.add('m004-r4-icon-action');b.setAttribute('aria-label',b.textContent+' '+item.label);b.title=b.textContent;if(b===trash&&!canDelete){b.title=tr('Cannot delete — view reason','暂不可删除 — 查看原因','ဖျက်၍မရပါ — အကြောင်းရင်းကြည့်ရန်');b.setAttribute('aria-label',b.title+' '+item.label)}}}
    }
    if(field==='category'&&graph){
      const referenced=new Set(items.filter(x=>!x.archived).map(x=>x.parentId));
      for(const tx of graph.transactions.filter(x=>!x.archived||referenced.has(x.id))){
        const type=graph.types.find(x=>x.id===tx.parentId),key='transaction:'+tx.id;
        const node=elt('section','m004-r13-transaction-branch'),row=elt('div','m004-r4-row m004-r13-transaction-row'),info=elt('div','m004-r4-row-info'),actions=elt('div','m004-r4-actions'),children=elt('div','m004-r13-category-branches');
        const toggle=btn('⌄',()=>{if(!current()||!node.isConnected||!list.isConnected)return;m004R4Expanded.has(key)?m004R4Expanded.delete(key):m004R4Expanded.add(key);applyFilter()},'mmh-hier-btn m004-r4-expander');
        toggle.setAttribute('aria-label','Toggle '+tx.label);
        info.append(toggle,elt('strong','',tx.label),elt('span','mmh-hier-muted',[type?.label,tx.archived?'Archived':'Transaction'].filter(Boolean).join(' · ')));
        legacyActions('transaction',tx,actions,node);
        row.append(info,actions);node.append(row,children);list.append(node);
        transactionBranches.set(tx.id,{node,children,toggle,key,direction:type?.ledgerType,name:[tx.label,type?.label].filter(Boolean).join(' ').toLowerCase(),matches:0});
      }
    }
    for(const item of items.filter(x=>!x.archived)){
      const row=elt('div','m004-r4-row'),info=elt('div','m004-r4-row-info'),actions=elt('div','m004-r4-actions');
      const group=field==='transaction'?graph.types.find(x=>x.id===item.parentId):graph.transactions.find(x=>x.id===item.parentId);
      info.append(elt('strong','',item.label),elt('span','mmh-hier-muted',[group?.label,item.archived?'Archived':'Active'].filter(Boolean).join(' · ')));
      legacyActions(field,item,actions,row);
      const direction=field==='transaction'?group?.ledgerType:graph.types.find(x=>x.id===group?.parentId)?.ledgerType;
      const entry=elt('div','m004-r4-list-entry'),r=field==='category'?rootMap.get(JSON.stringify([group?.parentId,group?.id,item.id])):null;
      const treeNames=[];let nestedFilter=null,rootFilterKey='',toggleFilter=null;
      if(r&&overview?.editable){
        const rootKey=JSON.stringify([r.ids.type,r.ids.transaction,r.ids.category]),nested=elt('div','m004-r4-inline-tree');
        const children=new Map(),byId=new Map(r.nodes.map(n=>[n.id,n]));
        for(const n of r.nodes){const a=children.get(n.parent)||[];a.push(n);children.set(n.parent,a)}
        for(const a of children.values())a.sort((a,b)=>a.order-b.order||a.id.localeCompare(b.id));
        const activeNode=n=>{let depth=0;for(let x=n;x;x=x.parent===null?null:byId.get(x.parent)){if(x.archived||++depth>64)return false}return true};
        const toggle=btn(m004R4Expanded.has(rootKey)?'⌄':'›',()=>{if(!current()||!entry.isConnected)return;const expand=!m004R4Expanded.has(rootKey);expand?m004R4Expanded.add(rootKey):m004R4Expanded.delete(rootKey);nested.hidden=!expand;toggle.textContent=expand?'⌄':'›';toggle.setAttribute('aria-expanded',String(expand))},'mmh-hier-btn m004-r4-expander');
        toggle.setAttribute('aria-label','Toggle '+item.label);toggle.setAttribute('aria-expanded',String(m004R4Expanded.has(rootKey)));
        nestedFilter=nested;rootFilterKey=rootKey;toggleFilter=toggle;
        info.prepend(toggle);
        info.append(elt('span','mmh-hier-muted m004-r4-count',String(r.nodes.filter(activeNode).length)+' subcategories'));
        const plus=btn('+',()=>goNested(r,'',plus,'add'),'mmh-hier-btn m004-r4-icon');plus.setAttribute('aria-label','Add subcategory to '+item.label);plus.title='Add subcategory';actions.prepend(plus);
        function walk(parent,depth){
          if(depth>64)return;
          for(const n of children.get(parent)||[]){
            if(!activeNode(n))continue;
            treeNames.push(n.name);
            const child=elt('div','m004-r4-child-row'),name=elt('span','',n.name+(activeNode(n)?'':' (Archived)'));
            child.dataset.m004R13Depth=String(Math.min(depth,3));
            child.style.paddingInlineStart=(Math.min(depth,5)*12)+'px';
            const actions=elt('div','m004-r4-actions');
            if(activeNode(n)&&depth<63){const add=btn('+',()=>goNested(r,n.id,add,'add'),'mmh-hier-btn m004-r4-icon');add.setAttribute('aria-label','Add child to '+n.name);add.title='Add child';actions.append(add)}
            const edit=btn('Manage',()=>goNested(r,n.id,edit),'mmh-hier-btn m004-r4-icon-action');edit.dataset.m004Action='edit';
            edit.setAttribute('aria-label','Manage '+n.name);edit.title='Manage';actions.append(edit);child.append(name,actions);nested.append(child);walk(n.id,depth+1);
          }
        }
        walk(null,0);
        if(!r.nodes.length)nested.append(elt('p','mmh-hier-muted','No subcategories'));
        nested.hidden=!m004R4Expanded.has(rootKey);
        row.append(info,actions);entry.append(row,nested);
      }else{row.append(info,actions);entry.append(row)}
      const branch=field==='category'?transactionBranches.get(item.parentId):null;
      if(branch){entry.classList.add('m004-r13-category-entry');branch.children.append(entry)}else list.append(entry);
      rows.push({node:entry,direction,branch,nested:nestedFilter,rootKey:rootFilterKey,toggle:toggleFilter,name:[item.label,group?.label,branch?.name,...treeNames].filter(Boolean).join(' ').toLowerCase()});
    }
    list.append(noMatches);applyFilter();root.append(list);
  }
  root.append(elt('p','mmh-hier-muted',tr(
    'Type sets account balance direction (+ / − / transfer). Transaction inherits it; Category is only a name.',
    '类型决定账户余额增加、减少或转账；交易自动继承，分类仅用于归类。',
    'အမျိုးအစားသည် အကောင့်လက်ကျန် တိုးခြင်း၊ လျော့ခြင်း သို့မဟုတ် လွှဲခြင်းကို သတ်မှတ်ပြီး ငွေစာရင်းက ထိုစည်းမျဉ်းအတိုင်း လိုက်နာပါသည်။')));
  root.append(elt('p','mmh-hier-muted',tr(
    'Already-used options: Archive only. Historical transactions are never changed.',
    '已使用的项目只能归档；历史交易记录始终保留。',
    'မှတ်တမ်းဟောင်းများကို မပြောင်းဘဲ အသုံးပြုပြီးသော အရာများကို သိမ်းနိုင်ပါသည်။')));
  if(cloudConflict&&owner()===configOwner()){
    const warning=elt('p','mmh-hier-muted',tr(
      'Another device has different saved Manage links. Changes are paused to protect your transaction history. Do not enter duplicate transactions. Contact support for safe reconciliation.',
      '另一台设备的记账关联与本机不同。为了保护历史交易，已暂停修改。请勿重复记账，并联系客服处理同步冲突。',
      'အခြားစက်၏ Manage ချိတ်ဆက်မှုများ မတူပါ။ မှတ်တမ်းဟောင်းများကို ကာကွယ်ရန် ပြင်ဆင်မှုကို ယာယီရပ်ထားပါသည်။ ထပ်မံမှတ်တမ်းမထည့်ပါနှင့်။ အကူအညီယူပါ။'));
    warning.setAttribute('role','alert');warning.id='mmhHierarchyCloudConflict';root.append(warning);
  }
  // A confirmed ledger insert and its configuration-sidecar cloud write are
  // separate operations. Show verification truthfully, never imply atomicity.
  if(linkSync?.owner===owner()){
    const status=elt('div','mmh-hier-muted');status.setAttribute('role','status');
    const verified=linkSync.state==='verified';
    const needsLink=linkSync.state==='needs-link';
    status.append(elt('span','',verified?tr(
      'Last transaction link: cloud verified.',
      '最近交易关联：已核对云端记录。',
      'နောက်ဆုံး မှတ်တမ်းချိတ်ဆက်မှုကို cloud တွင် စစ်ဆေးပြီးပါပြီ။'):needsLink?tr(
      'Transaction saved; its Manage link was not stored. Retry linking without creating another transaction.',
      '交易已保存，但关联没有保存。可重新关联，不会再次创建交易。',
      'မှတ်တမ်း သိမ်းပြီး၊ ချိတ်ဆက်မှုကို မှတ်မထားပါ။ ထပ်မံမှတ်တမ်းမဖန်တီးဘဲ ပြန်ချိတ်ပါ။'):tr(
      'Transaction saved; Manage link is awaiting cloud verification.',
      '交易已保存；Manage 关联尚待云端核对。',
      'မှတ်တမ်း သိမ်းပြီး၊ Manage ချိတ်ဆက်မှု cloud စစ်ဆေးရန် ကျန်ပါသည်။')));
    if(!verified){
      const retry=btn(needsLink?tr('Retry link','重新关联','ပြန်ချိတ်ပါ'):
        tr('Recheck sync','重新核对同步','ထပ်မံစစ်ဆေးရန်'),()=>{
        if(linkSync?.state==='needs-link')retryConfirmedLink(linkSync);
        else void verifyCloudLink(linkSync);
      },'mmh-hier-btn');
      retry.disabled=checkingCloud;status.append(retry);
    }
    root.append(status);
  }
  const notice=elt('div','mmh-hier-muted');notice.id='mmhHierarchyNotice';notice.hidden=true;root.append(notice);
}
const selected=(el)=>el?.selectedOptions?.[0]?.dataset?.mmhChoiceId||'';
const labels=()=>({type:$('txType')?.closest('label'),transaction:$('txGroup')?.closest('label'),category:$('txCategory')?.closest('label')});
// Preserve deliberate manual choices across ordinary UI refresh. A direction
// click may fill existing active owner choices progressively, but must never
// generate missing options or revive archived items after a change.
// Native Add Transaction selectors show only actual owner-authored choices.
// No 'Select Type…' pseudo-options in the iOS wheel or Safari/Chrome list.
// A missing or archived choice stays selectedIndex=-1 (not the first item):
// validation still blocks Save until the user explicitly chooses again.
const optionSig=(el,items)=>el&&el.options.length===items.length&&
  items.every((item,i)=>{
    const x=el.options[i];
    return x.value===item.value&&x.textContent===item.text&&x.dataset.mmhChoiceId===item.id;
  });
function put(el,items,pick,_field){
  if(!el)return;
  if(!items.length){if(el.options.length)el.replaceChildren();return;}
  if(!optionSig(el,items))
    el.replaceChildren(...items.map(x=>makeOption(x.value,x.text,x.id)));
  const index=pick?[...el.options].findIndex(x=>x.dataset.mmhChoiceId===pick):-1;
  el.selectedIndex=index;
}
// Prefer a complete owner-authored path, else the deepest available active
// chain: Type + Transaction, then Type alone. An empty direction stays selected
// and offers a Manage action instead of seeding fictitious ledger categories.
function firstLinkedPath(direction,typeId='',transactionId=''){
  const types=controller.list('type').filter(type=>
    (!direction||type.ledgerType===direction)&&(!typeId||type.id===typeId));
  let firstType=null,firstTransaction=null;
  for(const type of types){
    if(!firstType)firstType={type:type.id,transaction:'',category:''};
    for(const txn of controller.list('transaction',type.id)){
      if(transactionId&&txn.id!==transactionId)continue;
      if(!ledgerKind(txn.kindId)?.group)continue;
      const candidate={type:type.id,transaction:txn.id,category:''};
      if(!firstTransaction)firstTransaction=candidate;
      const cat=controller.list('category',txn.id)[0];
      if(cat)return {...candidate,category:cat.id};
    }
  }
  return firstTransaction||firstType;
}
// Fixed directions only filter the current owner's active Manage Type list.
// No seed choices, ledger changes, implicit Type selection or cloud writes.
const directions=[
  ['Income','＋',()=>tr('Money in','资金进','ငွေဝင်')],
  ['Expense','－',()=>tr('Money out','资金出','ငွေထွက်')],
  ['Transfer','⇄',()=>tr('Transfer','转账','ငွေလွှဲ')]
];
// Browser-local defaults only; no database or network writes.
// Browser-local memory of confirmed, current-owner entry choice IDs.
const entryMemoryKey=(user,direction='last')=>'mmh_tx_last_path_v2113:'+user+':'+direction;
function validatedEntryPath(direction,ids){
  if(!fixedDirections.includes(direction)||!ids||
    !['type','transaction','category'].every(k=>typeof ids[k]==='string'&&ids[k].length>0&&ids[k].length<=256))return null;
  const type=controller.list('type').find(x=>x.id===ids.type&&x.ledgerType===direction);
  if(!type||!controller.list('transaction',type.id).some(x=>x.id===ids.transaction)||
    !controller.list('category',ids.transaction).some(x=>x.id===ids.category))return null;
  const path=safe(()=>controller.path(ids.type,ids.transaction,ids.category));
  return path?.type===direction?{type:ids.type,transaction:ids.transaction,category:ids.category}:null;
}
function rememberEntryPath(user,direction,ids){
  if(!ready()||!user||user!==owner()||user!==configOwner())return;
  const path=validatedEntryPath(direction,ids);if(!path)return;
  const value=JSON.stringify({direction,ids:path});
  try{localStorage.setItem(entryMemoryKey(user,direction),value);localStorage.setItem(entryMemoryKey(user),value);}catch(_){}
}
function restoreEntryPath(direction='last'){
  const user=owner();
  if(!ready()||!user||user!==configOwner())return null;
  try{
    const value=JSON.parse(localStorage.getItem(entryMemoryKey(user,direction))||'null');
    if(!value||(direction!=='last'&&value.direction!==direction))return null;
    const ids=validatedEntryPath(value.direction,value.ids);
    return ids?{direction:value.direction,ids}:null;
  }catch(_){return null;}
}
const accountMemoryKey=(user,direction)=>'mmh_tx_last_account_v2:'+user+':'+direction;
function rememberSavedAccounts(user,values){
  if(!user||user!==owner()||user!==configOwner()||
    !['Income','Expense','Transfer'].includes(values?.type))return;
  const from=values.type==='Income'?'':String(values.fromAccount||'');
  const to=values.type==='Expense'?'':String(values.toAccount||'');
  if((values.type!=='Income'&&!from)||(values.type!=='Expense'&&!to)||
    (values.type==='Transfer'&&from===to))return;
  try{localStorage.setItem(accountMemoryKey(user,values.type),JSON.stringify({from,to}));}catch(_){}
}
function restoreSavedAccounts(direction){
  if(!ready()||!owner()||owner()!==configOwner())return;
  try{
    const saved=JSON.parse(localStorage.getItem(accountMemoryKey(owner(),direction))||'null');
    if(!saved)return;
    const from=$('fromAccount'),to=$('toAccount');
    const allowed=(select,value)=>!!value&&select&&!select.disabled&&
      [...select.options].some(o=>o.value===value&&!o.disabled&&!o.closest('optgroup')?.disabled);
    if(direction==='Transfer'){
      if(!allowed(from,saved.from)||!allowed(to,saved.to)||saved.from===saved.to)return;
    }
    if(direction!=='Income'&&allowed(from,saved.from))from.value=saved.from;
    if(direction!=='Expense'&&allowed(to,saved.to))to.value=saved.to;
    window.mmhSyncTxAddV141?.();
    // Refresh the enhanced picker and native balance guards after changing defaults.
    for(const control of [from,to])if(control&&!control.disabled)
      control.dispatchEvent(new Event('change',{bubbles:true}));
  }catch(_){}
}
function syncDirectionButtons(){
  const panel=$('mmhHierarchyDirection');if(!panel)return;
  for(const node of panel.querySelectorAll('button[data-mmh-direction]')){
    const active=node.dataset.mmhDirection===directionFilter;
    node.setAttribute('aria-pressed',active?'true':'false');
    const d=directions.find(x=>x[0]===node.dataset.mmhDirection);
    if(d){
      const glyph=elt('span','mmh-direction-glyph-v2',d[0]==='Income'?'↙':d[0]==='Expense'?'↗':'⇄');
      glyph.setAttribute('aria-hidden','true');
      node.replaceChildren(glyph,elt('span','mmh-direction-caption-v2',d[2]()));
    }
  }
  const help=panel.querySelector('.mmh-direction-help');
  if(help)help.textContent=tr(
    'Choose a direction, transaction and category.',
    '选择资金方向、交易及分类。',
    'ငွေလမ်းကြောင်း၊ မှတ်တမ်းနှင့် အမျိုးအစား ရွေးပါ။');
}
function ensureDirectionButtons(f,t){
  let panel=$('mmhHierarchyDirection');
  if(!panel){
    panel=elt('section');panel.id='mmhHierarchyDirection';
    panel.setAttribute('aria-label',tr('Balance direction','资金方向','ငွေလမ်းကြောင်း'));
    panel.append(elt('p','mmh-direction-title',tr('Balance direction','资金方向','ငွေလမ်းကြောင်း')));
    const bar=elt('div','mmh-direction-buttons');bar.setAttribute('role','group');
    bar.setAttribute('aria-label',tr('Choose balance direction','选择资金方向','ငွေလမ်းကြောင်း ရွေးပါ'));
    for(const [direction,sign,caption] of directions){
      const button=btn(sign+' '+caption(),()=>{
        if(!ready())return;
        // Clicking again clears the filter; it never creates a Type.
        const next=direction;
        initializeEntry=false;
        directionFilter=next;
        if(next){
          selection=restoreEntryPath(next)?.ids||firstLinkedPath(next)||{type:'',transaction:'',category:''};
        }else if(selection.type){
          const chosen=controller.list('type').find(x=>x.id===selection.type);
          if(!chosen)selection={type:'',transaction:'',category:''};
        }
        // Do not programmatically focus a native SELECT or CTA here:
        // Safari iOS opens the Type picker as though it were tapped.
        // Keep focus on the clicked direction button; users may tap a
        // field or the missing-field action when they choose.
        form();
        restoreSavedAccounts(direction);
      });
      button.dataset.mmhDirection=direction;button.setAttribute('aria-pressed','false');
      bar.append(button);
    }
    panel.append(bar,elt('p','mmh-direction-help'));
    const grid=f.querySelector('.formgrid');
    if(grid&&grid.contains(t))grid.before(panel);
    else t.closest('label')?.before(panel);
  }
  syncDirectionButtons();
}
function form(){
  const t=$('txType'),g=$('txGroup'),c=$('txCategory'),f=$('txForm');
  if(!t||!g||!c||!f||rendering)return;
  rendering=true;
  try{
    // R13: reset on every render, including loading/account changes.
    c.closest('label')?.removeAttribute('data-m004-r13-fixed-transfer');
    ensureDirectionButtons(f,t);
    t.closest('label')?.setAttribute('data-mmh-compact-type','');
    const save=f.querySelector('.actions button:not([type="button"])');
    // Show an honest empty-state before any options exist. Do not infer
    // Income from legacy V141 shortcuts or re-seed archived options.
    let guide=$('mmhHierarchyEntryGuide');
    if(!guide){
      guide=elt('p');guide.id='mmhHierarchyEntryGuide';
      guide.setAttribute('role','status');
      t.closest('label')?.before(guide);
    }
    if(!ready()){
      awaitingMissing={owner:'',direction:'',typeMissing:false,transactionType:'',categoryTransaction:''};
      guide.hidden=false;
      guide.textContent=tr('Loading your saved transaction settings…',
        '正在加载您的记账设置…','သင့်ငွေစာရင်း ရွေးချယ်မှုများ ဖတ်နေပါသည်…');
      for(const s of [t,g,c]){s.replaceChildren();s.disabled=true;}
      if(save)save.disabled=true;
      return;
    }
    const initialEntry=initializeEntry&&!cloudConflict;
    if(initialEntry){
      // Initialize only after the current owner's verified hierarchy is ready.
      const remembered=restoreEntryPath();
      directionFilter=remembered?.direction||'Income';
      selection=remembered?.ids||firstLinkedPath(directionFilter)||{type:'',transaction:'',category:''};
      syncDirectionButtons();
      initializeEntry=false;
    }
    const activeTypes=controller.list('type').filter(x=>!directionFilter||x.ledgerType===directionFilter);
    const awaiting=!cloudConflict&&awaitingMissing.owner===owner()&&
      awaitingMissing.direction===directionFilter?awaitingMissing:null;
    // A newly added Type may complete a previously empty direction, but
    // ordinary refreshes must not change the owner's manual selection.
    if(directionFilter&&!selection.type&&awaiting?.typeMissing&&activeTypes.length)
      selection=firstLinkedPath(directionFilter)||selection;
    const types=activeTypes.map(x=>({id:x.id,value:x.ledgerType,text:x.label}));
    put(t,types,selection.type,'type');selection.type=selected(t);
    const txns=activeTypes.flatMap(type=>controller.list('transaction',type.id).map(x=>({
      id:x.id,value:ledgerKind(x.kindId)?.group||'',text:x.label,
      parentType:type.id}))).filter(x=>x.value);
    if(new Set(txns.map(x=>x.text)).size!==txns.length){
      for(const x of txns)if(txns.some(y=>y!==x&&y.text===x.text))
        x.displayText=x.text+' · '+(activeTypes.find(t=>t.id===x.parentType)?.label||'');
      for(const x of txns)if(x.displayText)x.text=x.displayText;
    }
    if(selection.type&&!selection.transaction&&txns.some(x=>x.parentType===selection.type)&&
      awaiting?.transactionType===selection.type)
      selection=firstLinkedPath(directionFilter,selection.type)||selection;
    if(selection.transaction&&!txns.some(x=>x.id===selection.transaction&&x.parentType===selection.type)){
      selection.transaction='';selection.category='';
    }
    put(g,txns,selection.transaction,'transaction');selection.transaction=selected(g);
    const cats=selection.transaction?controller.list('category',selection.transaction)
      .map(x=>({id:x.id,value:x.label,text:x.label})):[];
    if(selection.transaction&&!selection.category&&cats.length&&
      awaiting?.categoryTransaction===selection.transaction)
      selection.category=cats[0].id;
    put(c,cats,selection.category,'category');selection.category=selected(c);
    // Presentation only: keep the canonical selected option and all save guards.
    const fixedTransfer=directionFilter==='Transfer'&&!cloudConflict&&types.some(x=>x.id===selection.type&&x.value==='Transfer')&&txns.some(x=>x.id===selection.transaction&&x.parentType===selection.type&&x.value==='Transfer')&&cats.length===1&&cats[0].value==='Transfer'&&selection.category===cats[0].id&&c.value==='Transfer';
    if(fixedTransfer)c.closest('label')?.setAttribute('data-m004-r13-fixed-transfer','');
    awaitingMissing={owner:owner(),direction:directionFilter,
      typeMissing:!!directionFilter&&!activeTypes.length,
      transactionType:selection.type&&!txns.some(x=>x.parentType===selection.type)?selection.type:'',
      categoryTransaction:selection.transaction&&!cats.length?selection.transaction:''};
    // The direction itself is always selectable. Only existing unarchived
    // choices may fill fields; guide the owner to add whichever level is absent.
    const missingField=!selection.type?'type':!selection.transaction?'transaction':
      !selection.category?'category':'';
    // A missing *selection* is not necessarily a missing *option*: if the
    // chosen Category was archived and others remain, require a conscious
    // manual choice instead of suggesting another needless Manage entry.
    const needsSetup=missingField==='type'?!types.length:
      missingField==='transaction'?!txns.length:
      missingField==='category'?!cats.length:false;
    guide.replaceChildren();
    guide.hidden=!needsSetup;
    if(needsSetup){
      const chosenType=controller.list('type').find(x=>x.id===selection.type);
      const chosenTx=selection.type?controller.list('transaction',selection.type)
        .find(x=>x.id===selection.transaction):null;
      const prompt=missingField==='type'?tr(
        'Set up this fixed financial direction before adding transactions.',
        '请先初始化这个固定财务方向，再添加记账。',
        'ငွေစာရင်း မထည့်မီ ဤငွေလမ်းကြောင်းကို သတ်မှတ်ပါ။'):
        missingField==='transaction'?tr(
          'No linked Transaction under '+(chosenType?.label||'Type')+'. Add one in Manage.',
          (chosenType?.label||'Type')+' 下没有 Transaction，请到 Manage 添加。',
          'ဤ Type အောက်တွင် Transaction မရှိသေးပါ။ Manage တွင် ထည့်ပါ။'):tr(
          'No linked Category under '+(chosenTx?.label||'Transaction')+'. Add or restore it in Manage.',
          (chosenTx?.label||'Transaction')+' 下没有 Category，请到 Manage 添加或恢复。',
          'ဤ Transaction အောက်တွင် Category မရှိသေးပါ။ Manage တွင် ထည့်ပါ သို့မဟုတ် ပြန်ယူပါ။');
      guide.append(elt('span','',prompt));
      const action=btn(missingField==='type'?tr('Set up direction','初始化方向','ငွေလမ်းကြောင်း သတ်မှတ်ရန်'):tr('Add / Restore '+label(missingField),'添加/恢复 '+label(missingField),label(missingField)+' ထည့်ရန်'),()=>open(missingField),'mmh-hier-entry-action-v117');
      action.disabled=cloudConflict;
      guide.append(action);
    }
    // A user-configured hierarchy has no default Category, including
    // Transfer. Explain the missing prerequisite instead of leaving an
    // apparently broken empty dropdown or silently adding preset data.
    let categoryHint=$('mmhHierarchyCategoryHint');
    const categoryLabel=c.closest('label');
    if(!categoryHint&&categoryLabel){
      categoryHint=elt('span','mmh-hier-muted');
      categoryHint.id='mmhHierarchyCategoryHint';
      categoryHint.setAttribute('role','status');
      categoryLabel.append(categoryHint);
    }
    if(categoryHint){
      const selectedType=types.find(x=>x.id===selection.type);
      categoryHint.hidden=!selection.transaction||cats.length>0;
      categoryHint.textContent=categoryHint.hidden?'':selectedType?.value==='Transfer'?tr(
        'No linked Category yet. In Manage → Category, create “Transfer” under this Transaction.',
        '尚未关联 Category。请到 Manage → Category，在该 Transaction 下添加“Transfer”。',
        'Category မရှိသေးပါ။ Manage → Category တွင် “Transfer” ကို ထည့်ပါ။'):tr(
        'No linked Category yet. Open Manage → Category and add one under this Transaction.',
        '尚未关联 Category。请到 Manage → Category，在该 Transaction 下添加分类。',
        'Category မရှိသေးပါ။ Manage → Category တွင် အသစ်ထည့်ပါ။');
    }
    const typeLabel=t.closest('label');
    let directionHint=$('mmhHierarchyBalanceHint');
    if(!directionHint&&typeLabel){
      directionHint=elt('span','mmh-hier-muted');directionHint.id='mmhHierarchyBalanceHint';
      typeLabel.append(directionHint);
    }
    if(directionHint){
      const selectedType=types.find(x=>x.id===selection.type);
      const node=selectedType?controller.list('type').find(x=>x.id===selectedType.id):null;
      directionHint.textContent=node?directionLabel(node.ledgerType):
        tr('Choose Type to determine the balance change.',
          '请选择 Type 以确定资金增减方向。',
          'ငွေလက်ကျန် ပြောင်းလဲမှုအတွက် Type ကို ရွေးပါ။');
    }
    for(const s of [t,g,c])s.disabled=!s.options.length;
    if(typeof updateAccountLocks==='function'&&types.length){
      updateAccountLocks();
      // Direction changes update the native select without a change event.
      // Refresh the existing visual side/label state after the native locks.
      window.mmhSyncTxAddV141?.();
    }
    if(initialEntry&&selection.type)restoreSavedAccounts(directionFilter);
    // V321 native saving and V344 balance protection own separate locks.
    // Never re-enable their shared button while a transaction is in flight
    // or a funding account lacks enough money, even when Manage is valid.
    if(save)save.disabled=cloudConflict||!valid()||
      save.classList.contains('v321-submit-busy')||
      save.classList.contains('balance-blocked');
  }catch(error){
    console.warn('[MMHVAULT] Hierarchy form unavailable',error);
    for(const s of [t,g,c]){s.replaceChildren();s.disabled=true;}
    const save=f.querySelector('.actions button:not([type="button"])');
    if(save)save.disabled=true;
  }finally{rendering=false;}
}
function valid(){
  if(cloudConflict||!ready()||!selection.type||!selection.transaction||!selection.category)return false;
  const path=safe(()=>controller.path(selection.type,selection.transaction,selection.category));
  return !!path&&$('txType')?.value===path.type&&$('txGroup')?.value===path.group&&
    $('txCategory')?.value===path.category;
}
// Read-only projection of already loaded, owner-verified transaction rows.
function fitRecentEntry(){
  const list=$('mmhRecentEntryV2')?.querySelector('.mmh-recent-list');
  if(!list||!$('transactions')?.classList.contains('active')||!$('txTabAdd')?.classList.contains('active'))return;
  const mobile=window.matchMedia('(max-width:767px)').matches;
  const nav=mobile?$('bottomNav'):null;
  const bottom=nav?Math.min(window.innerHeight,nav.getBoundingClientRect().top):window.innerHeight;
  const header=$('header');
  const top=Math.max(0,header?.getBoundingClientRect().bottom||0);
  const section=$('transactions');
  // Use section-relative geometry so scrolling the document cannot shrink or
  // expand the list. Reserve the actual panel's bottom padding.
  const panel=$('txAddPanel')?.querySelector('.panel');
  const padding=panel?parseFloat(getComputedStyle(panel).paddingBottom)||0:0;
  const used=list.getBoundingClientRect().top-section.getBoundingClientRect().top;
  const available=Math.max(0,Math.floor(bottom-top-used-padding));
  // Measure whole rows at their real responsive width; never show a clipped
  // record, force a minimum list height, or introduce an inner scrollbar.
  const records=Array.from(list.querySelectorAll('.mmh-recent-row'));
  for(const row of records)row.hidden=false;
  let occupied=0,exhausted=false;
  const heights=records.map(row=>row.getBoundingClientRect().height);
  records.forEach((row,i)=>{
    const fits=!exhausted&&heights[i]>0&&occupied+heights[i]<=available;
    row.hidden=!fits;
    if(fits)occupied+=heights[i];else exhausted=true;
  });
}
function renderRecentEntry(){
  const f=$('txForm');if(!f)return;
  let section=$('mmhRecentEntryV2');
  if(!section){
    section=elt('section');section.id='mmhRecentEntryV2';
    const heading=elt('div','mmh-recent-heading');
    const title=elt('strong');title.id='mmhRecentEntryHeadingV2';
    const history=btn('',()=>{$('txTabHistory')?.click();},'mmh-recent-history');
    heading.append(title,history);
    section.setAttribute('aria-labelledby',title.id);
    section.append(heading,elt('div','mmh-recent-list'));f.after(section);
    if(typeof ResizeObserver==='function')new ResizeObserver(fitRecentEntry).observe(f);
    window.addEventListener('resize',fitRecentEntry);
  }
  section.querySelector('strong').textContent=tr('Recent Transactions','最近交易记录','လတ်တလော ငွေစာရင်းများ');
  const history=section.querySelector('.mmh-recent-history');
  history.textContent=tr('View history →','前往记录 →','မှတ်တမ်းများ ကြည့်ရန် →');
  const list=section.querySelector('.mmh-recent-list');
  list.replaceChildren();
  const current=owner(),rows=window.transactions;
  if(!ready()||!current||window.mmhWalletDataOwnerV191!==current||!Array.isArray(rows)||rows.some(row=>row?.user_id!==current)){
    list.append(elt('div','mmh-recent-empty',tr('Loading recent records…','正在加载最近记录…','နောက်ဆုံးမှတ်တမ်းများ ဖတ်နေပါသည်…')));return;
  }
  const recent=rows.filter(t=>['Income','Expense','Transfer'].includes(t.type)&&!(typeof isLinkedInvestmentTx==='function'&&isLinkedInvestmentTx(t)))
    .slice().sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||''))||String(b.id||'').localeCompare(String(a.id||''),undefined,{numeric:true})).slice(0,30);
  if(!recent.length){list.append(elt('div','mmh-recent-empty',tr('No transactions yet','暂无交易记录','ငွေစာရင်း မရှိသေးပါ')));return;}
  const amount=(value,account)=>{
    if(value==null||value===''||!Number.isFinite(Number(value)))return '—';
    const meta=safe(()=>typeof mmhVaultAccountMeta==='function'?mmhVaultAccountMeta(account):null);
    const currency=meta&&!String(meta.id||'').startsWith('legacy_')?String(meta.currency||''):'';
    return Number(value).toLocaleString(undefined,{maximumFractionDigits:6})+(currency?' '+currency:'');
  };
  for(const t of recent){
    const income=t.type==='Income',expense=t.type==='Expense';
    const row=elt('div','mmh-recent-row');row.dataset.direction=t.type;
    const glyph=elt('span','mmh-recent-icon',income?'↙':expense?'↗':'⇄');glyph.setAttribute('aria-hidden','true');
    const savedPath=nativeHistoryLabel({enabled:m004Live.enabled,owner:current,row:t,currentGroup:m004Live.enabled?safe(()=>typeof inferTxGroup==='function'?inferTxGroup(t):null,null):undefined});
    const primary=elt('div','mmh-recent-primary',savedPath.status==='verified'?savedPath.label:String(t.category||t.type));
    const account=income?t.to_account:expense?t.from_account:[t.from_account,t.to_account].filter(Boolean).join(' → ');
    const secondary=elt('div','mmh-recent-secondary');
    secondary.append(elt('span','mmh-recent-account',account||'—'),elt('span','mmh-recent-date',String(t.tx_date||'—')));
    if(savedPath.status==='historical-only')secondary.append(elt('span','mmh-recent-account',tr('Original classification: ','原分类：','မူလအမျိုးအစား: ')+savedPath.label));
    const total=elt('div','mmh-recent-amount',income?'+'+amount(t.to_amount,t.to_account):expense?'−'+amount(t.from_amount,t.from_account):amount(t.from_amount,t.from_account)+' → '+amount(t.to_amount,t.to_account));
    row.append(glyph,primary,secondary,total);list.append(row);
  }
  fitRecentEntry();
}
// Display-only, owner-scoped access to the exact historical path used by History.
function ownerHistoryPathR19(row){try{const current=owner();if(!m004Live.enabled||!current||window.mmhWalletDataOwnerV191!==current||row?.user_id!==current)return null;const saved=nativeHistoryLabel({enabled:true,owner:current,row,currentGroup:safe(()=>typeof inferTxGroup==='function'?inferTxGroup(row):null,null)});return ['verified','historical-only'].includes(saved.status)?saved:null}catch{return null}}

function overviewHistoryIndexR27(rows,current,loaded){
 if(!current||loaded!==current||!Array.isArray(rows)||rows.some(r=>r?.user_id!==current))return null;
 const index=new Map();
 for(const row of rows){const id=typeof row.id==='number'&&Number.isSafeInteger(row.id)&&row.id>0?String(row.id):typeof row.id==='string'&&/^[1-9]\d*$/.test(row.id)?row.id:null;if(id===null)continue;if(index.has(id))return null;index.set(id,row)}
 return index;
}
// Overview uses the very same saved-path validator as transaction History.
// Keep the native label in place and replace only its display when verified.
let overviewHistorySuspendedR27=false;
function refreshOverviewHistoryR27(clear=false){
 const root=$('dashboard');if(!root)return;
 const current=owner(),index=!clear&&!overviewHistorySuspendedR27&&ready()&&m004Live.enabled?overviewHistoryIndexR27(window.transactions,current,window.mmhWalletDataOwnerV191):null;
 for(const card of root.querySelectorAll('[data-mmh-dashboard-tx-v143]')){
  const target=card.querySelector('.pf-tx-copy-v500>b');if(!target)continue;
  const previous=target.querySelector(':scope > [data-m004-overview-r27]');
  const row=index?.get(card.dataset.mmhDashboardTxV143);
  const saved=row?ownerHistoryPathR19(row):null,parts=nativePathPartsR19(row,saved);
  // Keep mismatched historical paths explicitly marked, with current category first.
  const label=parts?(saved.status==='historical-only'?String(row.category||row.type)+' · '+tr('Original: ','原分类：','မူလ: '):'')+parts.join(' - '):'';
  if(previous?.textContent===label&&label)continue;
  if(previous){previous.remove();for(const child of target.children)if(child.hasAttribute('data-m004-overview-base-r27')){child.replaceWith(...child.childNodes);break;}}
  if(!label)continue;
  const base=elt('span');base.setAttribute('data-m004-overview-base-r27','');base.hidden=true;base.style.setProperty('display','none','important');
  base.append(...target.childNodes);target.append(base);
  const display=elt('span','',label);display.setAttribute('data-m004-overview-r27','');display.title=label;
  display.style.cssText='display:block;min-width:0;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
  target.append(display);
 }
}
function installOverviewHistoryR27(){
 const root=$('dashboard');if(!root)return;
 let overviewFrameR166=0;
 const render=()=>{if(document.hidden||!root.classList.contains('active')||overviewFrameR166)return;
  overviewFrameR166=requestAnimationFrame(()=>{overviewFrameR166=0;if(!document.hidden&&root.classList.contains('active'))refreshOverviewHistoryR27()})};
 for(const event of ['mmhvault:rendered','mmhvault:list-rendered','mmhvault:data-change','mmhvault:page-visible','mmhvault:m004-config-state','mmhvault-language-change'])window.addEventListener(event,render);
 window.addEventListener('mmhvault:data-loaded',e=>{overviewHistorySuspendedR27=e.detail?.ok!==true;render()});
 for(const event of ['mmhvault:data-loading','mmhvault:config-owner-changed'])window.addEventListener(event,()=>{overviewHistorySuspendedR27=true;refreshOverviewHistoryR27(true)});
 if(typeof MutationObserver==='function')new MutationObserver(render).observe(root,{childList:true,subtree:true});
 render();
}

function historyPathNodeR19(parts,history=false){
 const span=elt('span','m004-r19-classification');const full=parts.map(String).join(' - ');span.title=(history?'Original classification: ':'')+full;
 if(history)span.append(elt('span','m004-r19-path-separator','Original: '));
 parts.forEach((p,i)=>{if(i)span.append(elt('span','m004-r19-path-separator','-'));const n=elt('span','m004-r19-path-level',String(p));n.dataset.level=String(i===0?0:1+(i-1)%3);span.append(n)});
 return span;
}
function nativePathPartsR19(row,saved){const entry=row?.m004_entry;if(!saved||!Array.isArray(entry?.path))return null;const parts=[entry.canonical?.category,...entry.path.map(n=>n.name)];return parts.every(p=>typeof p==='string')&&parts.join(' / ')===saved.label?parts:null}
window.MMHNativeHistoryPathR8=Object.freeze({label(row){return ownerHistoryPathR19(row)?.label||''},markup(row){const saved=ownerHistoryPathR19(row),parts=nativePathPartsR19(row,saved);return parts?historyPathNodeR19(parts,saved.status==='historical-only').outerHTML:''}});
window.addEventListener('mmhvault:m004-config-state',()=>schedule());
function schedule(){
  if(queued)return;queued=true;
  queueMicrotask(()=>{queued=false;manager();form();nestedNativeHost.sync();m004Live.sync();renderRecentEntry()});
}
function retryConfirmedLink(target){
  if(!target||linkSync!==target||!ready()||target.state!=='needs-link')return;
  try{
    // The financial ledger record was already inserted. Retry ONLY the
    // owner-scoped JSON path link; never call a transactions insert/update.
    controller.recorded(target.recordId,target.ids.type,target.ids.transaction,
      target.ids.category,target.canonical);
    target.state='pending';schedule();void verifyCloudLink(target);
  }catch(error){
    console.warn('[MMHVAULT] Saved ledger Manage link retry blocked',error);
    notify(tr('Could not restore the Manage link. Your transaction remains saved.',
      '关联仍未恢复，但交易已保存，不会重复记账。',
      'ချိတ်ဆက်မှု မအောင်မြင်သေးပါ။ မှတ်တမ်း မပျောက်ပါ။'));
  }
}
async function verifyCloudLink(target){
  // A signout/device switch invalidates any still-pending verification.
  // Never let the old owner's cloud request block the new owner's checks.
  if(!target||target.state!=='pending'||
    (checkingCloud&&cloudCheckOwner===target.owner)||
    owner()!==target.owner||configOwner()!==target.owner)return;
  const generation=++cloudCheckGeneration;
  cloudCheckOwner=target.owner;checkingCloud=true;schedule();
  try{
    const verified=await verifyStoredCloudLink({
      target,currentOwner:owner,configOwner,
      syncNow:()=>window.MMHConfigCloudSyncV122?.syncNow?.(false),
      readConfig:async signedOwner=>{
        const {data,error}=await db.from('personal_configuration').select('config')
          .eq('user_id',signedOwner).maybeSingle();
        if(error)throw error;
        return data?.config;
      }
    });
    if(verified&&linkSync===target&&owner()===target.owner&&configOwner()===target.owner){
      target.state='verified';cloudConflict=false;
    }
  }catch(error){console.warn('[MMHVAULT] Manage link readback unavailable',error)}
  finally{
    // A late result from account A must not clear account B's verification
    // lock or trigger A's deferred retry against B's current configuration.
    if(generation===cloudCheckGeneration){
      checkingCloud=false;cloudCheckOwner='';schedule();
      // A second saved transaction may arrive while the prior cloud check is
      // in-flight. Verify the latest one next, but do not retry failed syncs
      // indefinitely. Failed checks remain Pending for manual retry.
      if(linkSync&&linkSync!==target&&linkSync.state==='pending'&&
        linkSync.owner===owner()&&linkSync.owner===configOwner())
        queueMicrotask(()=>{void verifyCloudLink(linkSync)});
    }
  }
}
// A confirmed INSERT must refresh Accounts/Dashboard/Analyze independently
// of the optional Manage-link cloud verification. Serialize owner-scoped
// reads so quick consecutive inserts never let an older reload overwrite a
// newer snapshot; these tasks NEVER perform another ledger write.
let ledgerRefreshQueue=Promise.resolve(),ledgerRefreshOwner='';
function queueSavedLedgerRefresh(target){
  if(owner()!==target.owner||configOwner()!==target.owner)return;
  // A previous owner's in-flight request may never settle. Never let it
  // block a new signed-in owner's verified financial refresh.
  if(ledgerRefreshOwner!==target.owner){
    ledgerRefreshOwner=target.owner;
    ledgerRefreshQueue=Promise.resolve();
  }
  const task=ledgerRefreshQueue.then(()=>{
    if(ledgerRefreshOwner!==target.owner||
      owner()!==target.owner||configOwner()!==target.owner)return;
    return refreshSavedLedger(target);
  });
  // Keep a rejected task from poisoning subsequent confirmed records.
  ledgerRefreshQueue=task.catch(error=>{
    console.warn('[MMHVAULT] Serialized financial refresh interrupted',error);
  });
}
// Native addTransaction confirms the ledger INSERT but its V321 wrapper
// does not reload Accounts/Dashboard/Analyze. Re-fetch the owner ledger
// regardless of whether the optional Manage sidecar confirms promptly.
// A failed refresh never rolls back or duplicates the financial INSERT.
async function refreshSavedLedger(target){
  if(!target||owner()!==target.owner||configOwner()!==target.owner)return;
  const matches=()=>Array.isArray(window.transactions)&&window.transactions.some(row=>
    row?.user_id===target.owner&&String(row.id)===target.recordId);
  try{
    if(typeof window.loadAll!=='function')
      throw Error('Secure cloud refresh unavailable');
    let result=await window.loadAll({force:true});
    if(owner()!==target.owner||configOwner()!==target.owner)return;
    // A concurrent load may have started just before a second insert; the
    // shared in-flight promise can serve the older snapshot. One more
    // serialized read is safe; NEVER replay the financial write.
    if(result?.ok!==false&&!matches()){
      result=await window.loadAll({force:true});
      if(owner()!==target.owner||configOwner()!==target.owner)return;
    }
    if(result?.ok===false||!matches())
      throw Error('Saved record not yet visible in the current account data');
  }catch(error){
    console.warn('[MMHVAULT] Transaction saved but summary refresh needs retry',error);
    if(owner()===target.owner&&configOwner()===target.owner)
      notify(tr('Transaction saved. Accounts and reports could not refresh yet. Reload the page; do not save it again.',
        '交易已经保存，但账户和报表暂未刷新。请重新加载页面，不要重复记账。',
        'မှတ်တမ်း သိမ်းပြီးပါပြီ။ အကောင့်နှင့် အစီရင်ခံစာကို ပြန်ဖွင့်ကြည့်ပါ။ ထပ်မသိမ်းပါနှင့်။'));
  }
}
function ledgerInserted(userId,id,values){
  // The server-provided ledger ID is authoritative even when a stale or
  // interrupted form capture cannot prove the optional Manage choice link.
  // Do not hide an inserted financial row from Accounts/Analyze because the
  // separate JSON sidecar is pending or invalid.
  if(owner()!==userId||configOwner()!==userId||id==null||String(id)==='')return;
  rememberSavedAccounts(userId,values);
  const recordId=String(id),current=pendingSave;
  pendingSave=null;
  if(!current||current.owner!==userId||!values||
    values.type!==current.path.type||values.group!==current.path.group||
    values.category!==current.path.category){
    queueSavedLedgerRefresh({owner:userId,recordId});
    notify(tr('Transaction saved, but its Manage choices could not be verified. Review this record; do not save it again.',
      '交易已保存，但 Manage 关联未通过确认。请检查这笔记录，不要重复记账。',
      'မှတ်တမ်း သိမ်းပြီးသော်လည်း Manage ချိတ်ဆက်မှု မအတည်ပြုနိုင်ပါ။ ထပ်မသိမ်းပါနှင့်။'));
    return;
  }
  rememberEntryPath(userId,values.type,current.ids);
  const target={owner:userId,recordId,ids:{...current.ids},
    canonical:{type:values.type,group:values.group,category:values.category},state:'needs-link'};
  linkSync=target;
  try{
    controller.recorded(target.recordId,target.ids.type,target.ids.transaction,target.ids.category,values);
    target.state='pending';schedule();
    queueSavedLedgerRefresh(target);
    void verifyCloudLink(target);
  }catch(error){console.warn('[MMHVAULT] Ledger saved but Manage link write did not complete',error);
    schedule();notify(tr('Transaction saved. Its Manage link needs a retry; no duplicate transaction will be created.',
      '交易已保存，项目关联需要重试，不会再次创建交易。',
      'မှတ်တမ်း သိမ်းပြီး၊ ချိတ်ဆက်မှု ပြန်လုပ်ရန် လိုပါသည်။'));
    queueSavedLedgerRefresh(target);
  }
}
// History V2 presentation only. Native filters, calendar, CSV, ledger
// renderer and edit/delete/receipt handlers remain authoritative.
function installHistoryPresentation(){
  const panel=$('txHistoryPanel'),grid=panel?.querySelector('.filter-grid');
  if(!panel||!grid)return;
  const root='html body.mmh-workspace-active #transactions#transactions#transactions#transactions#transactions#transactions#transactions #txHistoryPanel#txHistoryPanel';
  if(!$('mmhHistoryPresentationV2')){
    const css=elt('style');css.id='mmhHistoryPresentationV2';
    css.textContent=`
      ${root}{width:100%!important;max-width:none!important;margin:0!important;padding:0!important}
      ${root}>.panel{width:100%!important;max-width:none!important;margin:0!important;min-height:calc(100dvh - var(--wv-shell-top,64px) - 64px)!important;padding:clamp(14px,1.7vw,24px)!important;box-sizing:border-box!important;border:0!important;border-radius:0!important;background:var(--tv-card)!important;box-shadow:none!important}
      ${root}>.panel>.toolbar{display:flex!important;align-items:center!important;justify-content:space-between!important;gap:12px!important;margin:0 0 16px!important;padding:0!important;background:transparent!important;border:0!important}
      ${root}>.panel>.toolbar h2{font:650 19px/1.3 system-ui,sans-serif!important;margin:0 0 4px!important}
      ${root} #txResultCount{color:var(--tv-muted)!important;font-size:12px!important}
      ${root}>.panel>.toolbar .danger{background:transparent!important;border-color:var(--tv-line)!important;color:var(--tv-negative)!important;font-size:12px!important;font-weight:500!important}
      ${root} .hc-shell{margin:0 0 14px!important;padding:0!important;background:transparent!important;border:0!important}
      ${root} .hc-toolbar{display:flex!important;align-items:center!important;justify-content:space-between!important;flex-wrap:wrap!important;gap:8px!important;margin:0 0 8px!important}
      ${root} .hc-month-controls{display:flex!important;align-items:center!important;gap:6px!important;flex:1 1 300px!important;min-width:0!important}
      ${root} .hc-toolbar :is(button,input,select){height:38px!important;min-height:38px!important;border-radius:7px!important;background:var(--tv-raised)!important;color:var(--tv-text)!important;border:1px solid var(--tv-line)!important;font-size:13px!important;box-shadow:none!important}
      ${root} #hcMonth{width:auto!important;flex:0 1 150px!important;min-width:110px!important}
      ${root} #hcCurrency{width:90px!important;flex:0 0 auto!important}
      ${root} #hcToggle{flex:0 0 auto!important;color:var(--tv-accent)!important}
      ${root} #hcCalendar[hidden]{display:none!important}
      ${root} #hcCalendar:not([hidden]){padding:12px!important;margin:10px 0!important;background:var(--tv-card)!important;border:1px solid var(--tv-line)!important;border-radius:8px!important}
      ${root} .hc-day{min-height:42px!important;border-radius:6px!important;background:var(--tv-raised)!important;border:1px solid transparent!important}
      ${root} .hc-day[aria-pressed=true]{background:var(--tv-selected)!important;border-color:var(--tv-accent)!important;color:var(--tv-text)!important}
      ${root} .hc-totals>div{background:var(--tv-raised)!important;border:1px solid var(--tv-line)!important;border-radius:7px!important}
      ${root} .hc-selection{margin:4px 0 0!important;color:var(--tv-muted)!important;font-size:12px!important}
      ${root} .filter-grid{display:grid!important;grid-template-columns:repeat(4,minmax(0,1fr))!important;align-items:end!important;gap:10px!important;margin:0 0 10px!important;padding:0!important;background:transparent!important;border:0!important}
      ${root} .filter-grid>label:has(#txSearch){grid-column:1/4!important;margin:0!important}
      ${root} .filter-grid>label{min-width:0!important;color:var(--tv-muted)!important;font-size:12px!important}
      ${root} .filter-grid :is(input,select){width:100%!important;min-width:0!important;height:40px!important;min-height:40px!important;background:var(--tv-raised)!important;border-color:var(--tv-line)!important;color:var(--tv-text)!important;border-radius:7px!important}
      ${root} .filter-grid.mmh-history-filters-closed>label:not(:has(#txSearch)){display:none!important}
      ${root} #mmhHistoryFilterV2{grid-column:4;grid-row:1;justify-self:end;width:100%;min-height:40px!important;border:1px solid var(--tv-line)!important;border-radius:7px!important;background:var(--tv-raised)!important;color:var(--tv-text)!important;font:600 13px/1.3 system-ui,sans-serif!important;cursor:pointer}
      ${root} #mmhHistoryFilterV2[aria-expanded=true]{background:var(--tv-selected)!important;color:var(--tv-accent)!important}
      ${root}>.panel>.actions{display:flex!important;justify-content:flex-end!important;gap:8px!important;margin:0 0 12px!important;padding:0!important;border:0!important;background:transparent!important}
      ${root}>.panel>.actions .btn{min-height:34px!important;padding:5px 10px!important;font-size:12px!important}
      ${root} #txList{width:100%!important;max-width:none!important;max-height:none!important;min-height:0!important;border:0!important;border-radius:0!important;margin:0!important;padding:0!important;background:transparent!important}
      ${root} #txList>table{width:100%!important;min-width:860px!important;border-collapse:collapse!important;table-layout:auto!important;font-size:12px!important}
      ${root} #txList>table :is(th,td){padding:10px 9px!important;vertical-align:middle!important;line-height:1.4!important;border-bottom:1px solid var(--tv-line)!important}
      ${root} #txList>table th{font-weight:600!important;text-align:left!important;white-space:nowrap!important;background:var(--tv-raised)!important;color:var(--tv-muted)!important}
      ${root} #txList>table :is(th,td):is(:nth-child(6),:nth-child(8)){text-align:right!important;white-space:nowrap!important;font-variant-numeric:tabular-nums}
      ${root} #txList>table td:nth-child(1){white-space:nowrap!important;font-variant-numeric:tabular-nums}
      ${root} #txList>table tr[data-mmh-history-direction=Income] td:nth-child(8),${root} #txList>table tr[data-mmh-history-direction=Income] td:nth-child(2){color:var(--tv-positive)!important}
      ${root} #txList>table tr[data-mmh-history-direction=Expense] td:nth-child(6),${root} #txList>table tr[data-mmh-history-direction=Expense] td:nth-child(2){color:var(--tv-negative)!important}
      ${root} #txList>table .icon-actions{white-space:nowrap!important}
      ${root} #txList>table .btn{min-height:30px!important;padding:4px 8px!important;font-size:11px!important}
      ${root} #txMobileListV371 .tx-mobile-card-v371{margin:0!important;padding:10px 4px!important;border:0!important;border-bottom:1px solid var(--tv-line)!important;border-radius:0!important;box-shadow:none!important;background:transparent!important;min-height:68px!important}
      ${root} #txMobileListV371 .tx-mobile-top-v371{gap:8px!important;align-items:center!important}
      ${root} #txMobileListV371 .tx-mobile-title-v371{font-size:14px!important;font-weight:650!important;color:var(--tv-text)!important}
      ${root} #txMobileListV371 :is(.tx-mobile-date-v371,.tx-mobile-sub-v371){font-size:11px!important;color:var(--tv-muted)!important}
      ${root} #txMobileListV371 .tx-mobile-amount-v371{font-size:14px!important;font-weight:650!important;font-variant-numeric:tabular-nums}
      ${root} #txMobileListV371 [data-mmh-history-direction=Income] .tx-mobile-amount-v371{color:var(--tv-positive)!important}
      ${root} #txMobileListV371 [data-mmh-history-direction=Expense] .tx-mobile-amount-v371{color:var(--tv-negative)!important}
      @media(max-width:767px){
        ${root}>.panel{padding:12px!important;min-height:0!important}
        ${root}>.panel>.toolbar h2{font-size:17px!important}
        ${root} .hc-month-controls{flex-basis:100%!important}
        ${root} .hc-toolbar{justify-content:flex-start!important}
        ${root} #hcMonth{flex:1 1 auto!important}
        ${root} .filter-grid{grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:8px!important}
        ${root} .filter-grid>label:has(#txSearch){grid-column:1!important}
        ${root} #mmhHistoryFilterV2{grid-column:2!important;width:auto!important;min-width:96px!important}
        ${root} .filter-grid :is(input,select){font-size:16px!important;min-height:44px!important}
        ${root} #mmhHistoryFilterV2{min-height:44px!important}
        ${root} #txList>table{min-width:0!important}
      }
    `;
    document.head.append(css);
    const refStyle=elt('style');refStyle.id='mmhHistoryReferenceV2';
    refStyle.textContent=`
      ${root} #mmhHistoryBackV2{display:inline-flex!important;align-items:center;gap:6px;min-height:38px!important;padding:7px 12px!important;border:1px solid var(--tv-line)!important;border-radius:7px!important;background:var(--tv-raised)!important;color:var(--tv-text)!important;font:600 13px/1.4 system-ui,sans-serif!important;cursor:pointer}
      ${root} .mmh-history-titlebar{display:flex;align-items:center;gap:12px;min-width:0}
      ${root} #mmhHistorySummaryV2{margin:0 0 16px}
      ${root} #mmhHistorySummaryV2 .hc-totals{display:grid!important;grid-template-columns:repeat(3,minmax(0,1fr))!important;gap:10px!important;margin:0!important;padding:0!important;border:0!important}
      ${root} #mmhHistorySummaryV2 .hc-totals>div{padding:14px!important;min-width:0!important;border:1px solid var(--tv-line)!important;border-radius:8px!important;background:var(--tv-card)!important}
      ${root} #mmhHistorySummaryV2 .hc-totals b{display:block!important;margin-top:6px!important;font-size:clamp(16px,1.8vw,25px)!important;overflow-wrap:anywhere;line-height:1.3!important}
      ${root} #hcIncome{color:var(--tv-positive)!important}
      ${root} #hcExpense{color:var(--tv-negative)!important}
      ${root} #hcRemaining{color:var(--tv-text)!important}
      ${root} #mmhHistorySummaryV2 #hcCaption{font-size:11px!important;color:var(--tv-muted)!important;margin:6px 0 0!important}
      ${root} .filter-grid{grid-template-columns:minmax(0,2fr) minmax(0,1fr) minmax(0,1fr) minmax(100px,.65fr)!important}
      ${root} .filter-grid>label:has(#txSearch){grid-column:1!important}
      ${root} .filter-grid>label:has(#txFilterType){grid-column:2!important;grid-row:1!important}
      ${root} .filter-grid>label:has(#txFilterAccount){grid-column:3!important;grid-row:1!important}
      ${root} .filter-grid.mmh-history-filters-closed>label:has(:is(#txFilterType,#txFilterAccount)){display:flex!important;flex-direction:column!important}
      ${root} .filter-grid>label:has(#txFilterGroup){grid-column:1!important}
      ${root} .filter-grid>label:has(#txFilterCategory){grid-column:2/4!important}
      ${root} #mmhHistoryRecordsV2{width:100%;min-width:0;border:1px solid var(--tv-line);border-radius:8px;background:var(--tv-card);overflow:hidden}
      ${root} #mmhHistoryRecordsV2 .mh-row{display:grid;grid-template-columns:minmax(90px,.85fr) minmax(0,2.4fr) minmax(0,1.1fr) minmax(0,.7fr) minmax(0,1.45fr) 16px;gap:12px;align-items:center;padding:12px 14px;border-bottom:1px solid var(--tv-line);min-width:0}
      ${root} #mmhHistoryRecordsV2 .mh-header{font-size:12px;color:var(--tv-muted);background:var(--tv-raised);font-weight:500}
      ${root} #mmhHistoryRecordsV2 button.mh-row{width:100%!important;text-align:left!important;background:transparent!important;border:0!important;border-bottom:1px solid var(--tv-line)!important;border-radius:0!important;color:var(--tv-text)!important;min-height:56px!important;font:500 13px/1.4 system-ui,sans-serif!important;cursor:pointer;box-shadow:none!important}
      ${root} #mmhHistoryRecordsV2 button.mh-row:hover{background:var(--tv-raised)!important}
      ${root} #mmhHistoryRecordsV2 .mh-cell{min-width:0;overflow-wrap:anywhere}
      ${root} #mmhHistoryRecordsV2 .mh-description{font-weight:650;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;overflow-wrap:normal}
      ${root} #mmhHistoryRecordsV2 button.mh-row{box-sizing:border-box!important;height:64px!important;min-height:64px!important;max-height:64px!important;overflow:hidden}
      ${root} #mmhHistoryRecordsV2 .mh-account{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      ${root} #mmhHistoryRecordsV2 .mh-amount{max-height:2.8em;overflow:hidden}
      ${root} #mmhHistoryRecordsV2 .mh-description small{display:block;font-size:11px;font-weight:400;color:var(--tv-muted);margin-top:3px}
      ${root} #mmhHistoryRecordsV2 .mh-date,${root} #mmhHistoryRecordsV2 .mh-account{color:var(--tv-muted)}
      ${root} #mmhHistoryRecordsV2 .mh-amount{text-align:right;font-weight:650;font-variant-numeric:tabular-nums}
      ${root} #mmhHistoryRecordsV2 [data-direction=Income] :is(.mh-type,.mh-amount){color:var(--tv-positive)}
      ${root} #mmhHistoryRecordsV2 [data-direction=Expense] :is(.mh-type,.mh-amount){color:var(--tv-negative)}
      ${root} #mmhHistoryRecordsV2 [data-direction=Transfer] .mh-type{color:var(--tv-accent)}
      ${root} #mmhHistoryRecordsV2 .mh-footer{display:flex;align-items:center;justify-content:flex-end;gap:10px;padding:10px 14px;font-size:12px;color:var(--tv-muted)}
      ${root} #mmhHistoryRecordsV2 .mh-footer button{min-height:34px!important;padding:5px 12px!important;background:var(--tv-raised)!important;border:1px solid var(--tv-line)!important;border-radius:6px!important;color:var(--tv-text)!important;cursor:pointer}
      ${root} #mmhHistoryRecordsV2 .mh-footer button:disabled{opacity:.4;cursor:default}
      ${root} #mmhHistoryRecordsV2 .mh-footer{flex-wrap:wrap;gap:8px}
      ${root} #mmhHistoryRecordsV2 .mh-page-total-r1{margin-right:auto;white-space:nowrap;font-variant-numeric:tabular-nums}
      ${root} #mmhHistoryRecordsV2 .mh-page-nav-r1{display:flex;align-items:center;gap:8px;white-space:nowrap}
      ${root} #mmhHistoryRecordsV2 .mh-page-picker-r2{position:relative;min-width:0}
      ${root} #mmhHistoryRecordsV2 .mh-page-size-r1{display:inline-flex!important;align-items:center;justify-content:space-between;gap:9px;width:auto!important;min-width:104px;max-width:100%;font:inherit!important;white-space:nowrap;box-shadow:none!important}
      ${root} #mmhHistoryRecordsV2 .mh-page-size-r1[aria-expanded=true]{background:var(--tv-selected)!important;color:var(--tv-accent)!important}
      ${root} #mmhHistoryRecordsV2 .mh-page-menu-r2{box-sizing:border-box;display:grid;gap:3px;padding:5px;border:1px solid var(--tv-line);border-radius:9px;background:var(--tv-raised);color:var(--tv-text);width:148px;max-width:calc(100vw - 24px);max-height:min(310px,60vh);overflow:auto;overscroll-behavior:contain;box-shadow:0 10px 28px #0003;margin:5px 0}
      ${root} #mmhHistoryRecordsV2 .mh-page-menu-r2[hidden]{display:none!important}
      ${root} #mmhHistoryRecordsV2 .mh-page-menu-r2[popover]:not(:popover-open){display:none!important}
      ${root} #mmhHistoryRecordsV2 .mh-page-menu-r2:popover-open{position:fixed!important;inset:auto;margin:0!important;z-index:2147483000}
      ${root} #mmhHistoryRecordsV2 .mh-page-menu-r2 button{display:flex!important;align-items:center;justify-content:space-between;gap:8px;width:100%!important;min-height:35px!important;padding:7px 9px!important;border:1px solid transparent!important;border-radius:6px!important;background:transparent!important;color:var(--tv-text)!important;font:inherit!important;text-align:left!important;box-shadow:none!important}
      ${root} #mmhHistoryRecordsV2 .mh-page-menu-r2 button:is(:hover,:focus-visible,[aria-pressed=true]){background:var(--tv-card)!important;border-color:var(--tv-line)!important;color:var(--tv-accent)!important}
      ${root} #mmhHistoryRecordsV2 .mh-page-menu-r2 button[aria-pressed=true]::after{content:'✓';color:var(--tv-accent)}
      @media(max-width:600px){${root} #mmhHistoryRecordsV2 .mh-page-menu-r2 button,${root} #mmhHistoryRecordsV2 .mh-page-size-r1{min-height:44px!important}}
      @media(max-width:480px){${root} #mmhHistoryRecordsV2 .mh-footer{justify-content:space-between;padding:9px 10px}${root} #mmhHistoryRecordsV2 .mh-page-nav-r1{flex:1 0 100%;justify-content:flex-end}}
      ${root} #txList.mmh-history-projection-ready{display:none!important}
      ${root} #mmhHistoryRecordsV2[hidden]{display:none!important}
      @media(max-width:767px){
        ${root} .mmh-history-titlebar{gap:8px;flex-wrap:wrap}
        ${root} #mmhHistorySummaryV2 .hc-totals{gap:6px!important}
        ${root} #mmhHistorySummaryV2 .hc-totals>div{padding:8px 6px!important}
        ${root} #mmhHistorySummaryV2 .hc-totals b{font-size:13px!important}
        ${root} .filter-grid{grid-template-columns:repeat(2,minmax(0,1fr))!important}
        ${root} .filter-grid>label:has(#txSearch){grid-column:1!important;grid-row:1!important}
        ${root} #mmhHistoryFilterV2{grid-column:2!important;grid-row:1!important}
        ${root} .filter-grid>label:has(#txFilterType){grid-column:1!important;grid-row:2!important}
        ${root} .filter-grid>label:has(#txFilterAccount){grid-column:2!important;grid-row:2!important}
        ${root} .filter-grid>label:has(#txFilterGroup){grid-column:1!important}
        ${root} .filter-grid>label:has(#txFilterCategory){grid-column:2!important}
        ${root} #mmhHistoryRecordsV2 .mh-header{display:none!important}
        ${root} #mmhHistoryRecordsV2 button.mh-row{grid-template-columns:minmax(0,1fr) minmax(0,40%) 12px;gap:4px 8px;padding:11px 10px}
        ${root} #mmhHistoryRecordsV2 .mh-description{grid-column:1;grid-row:1}
        ${root} #mmhHistoryRecordsV2 .mh-date{grid-column:1;grid-row:2;font-size:11px}
        ${root} #mmhHistoryRecordsV2 button.mh-row{height:88px!important;min-height:88px!important;max-height:88px!important;grid-template-rows:repeat(3,minmax(0,1fr))}
        ${root} #mmhHistoryRecordsV2 .mh-account{display:block;grid-column:1;grid-row:3;font-size:11px}
        ${root} #mmhHistoryRecordsV2 .mh-type{display:block;grid-column:2;grid-row:3;text-align:right;font-size:11px}
        ${root} #mmhHistoryRecordsV2 .mh-amount{grid-column:2;grid-row:1/3}
        ${root} #mmhHistoryRecordsV2 .mh-chevron{grid-column:3;grid-row:1/3}
      }
    `;
    document.head.append(refStyle);
    const compact=elt('style');compact.id='mmhHistoryCompactV2';
    const page='html body.mmh-workspace-active #transactions#transactions#transactions#transactions#transactions#transactions#transactions#transactions';
    compact.textContent=`
      ${page}:has(#txTabHistory.active)>.mmh-tx-entry-tools-v2{display:none!important}
      ${page}.active:has(#txTabHistory.active){background:var(--tv-card)!important;min-height:calc(100dvh - var(--wv-shell-top,64px))!important}
      html body.mmh-workspace-active:has(#transactions#transactions#transactions.active #txTabHistory.active) main.wrap.wrap.wrap{background:var(--wv-bg,#19212e)!important;background-image:none!important}
      ${root}>.panel{min-height:calc(100dvh - var(--wv-shell-top,64px))!important;padding:clamp(12px,1.5vw,20px)!important}
      ${root}>.panel>.toolbar{margin:0 0 14px!important;padding:0!important;background:transparent!important;background-image:none!important;box-shadow:none!important;min-height:0!important;border:0!important}
      ${root} .mmh-history-titlebar{display:flex!important;align-items:center!important;gap:8px!important}
      ${root} .mmh-history-titlebar>div{display:none!important}
      ${root} .mmh-history-tools{display:flex;gap:6px;align-items:center}
      ${root} .mmh-history-tools button{display:grid!important;place-items:center;min-height:34px!important;height:34px!important;min-width:34px!important;width:34px!important;padding:0!important;border:1px solid var(--tv-line)!important;border-radius:7px!important;color:var(--tv-text)!important;background:var(--tv-raised)!important;font-size:17px!important;cursor:pointer}
      ${root} #mmhHistoryBackV2{min-height:34px!important;font-size:12px!important;padding:5px 10px!important}
      ${root} #mmhHistorySummaryV2{margin:0 0 12px!important}
      ${root} #mmhHistorySummaryV2 .hc-totals>div{padding:10px 12px!important}
      ${root} #mmhHistorySummaryV2 .hc-totals b{font-size:clamp(15px,1.5vw,23px)!important}
      ${root} #mmhHistorySummaryV2 #hcCaption{font-size:11px!important;margin:5px 0 0!important}
      ${root} #hcCaption[hidden],${root} .hc-selection{display:none!important}
      ${root} .hc-shell{position:relative!important;margin:0 0 10px!important;min-width:0}
      ${root} .hc-toolbar{display:flex!important;align-items:center!important;justify-content:flex-end!important;gap:8px!important;margin:0!important}
      ${root} .hc-selection{margin:0 auto 0 0!important;display:flex!important;align-items:center!important;flex-wrap:wrap!important;gap:6px!important}
      ${root} .hc-selection button[hidden]{display:none!important}
      ${root} .hc-selection button{min-height:32px!important;font-size:11px!important;padding:4px 7px!important;color:var(--tv-accent)!important;background:var(--tv-raised)!important;border:1px solid var(--tv-line)!important;border-radius:6px!important}
      ${root} #hcCurrency{min-width:74px!important;width:auto!important;max-width:100px!important}
      ${root} #hcCalendar:not([hidden]){position:absolute!important;right:0;top:calc(100% + 6px);width:min(100%,420px)!important;max-width:420px!important;box-sizing:border-box!important;z-index:25!important;margin:0!important;padding:12px!important;background:var(--tv-card)!important;box-shadow:0 10px 30px #0003!important}
      ${root} #hcCalendar .hc-month-controls{display:flex!important;flex-wrap:nowrap!important;gap:5px!important;margin:0 0 10px!important;min-width:0!important}
      ${root} #hcCalendar .hc-month-controls :is(button,input){min-height:34px!important;background:var(--tv-raised)!important;border:1px solid var(--tv-line)!important;border-radius:6px!important;color:var(--tv-text)!important;font-size:12px!important}
      ${root} #hcCalendar .hc-month-controls #hcMonth{min-width:0!important;flex:1 1 auto!important}
      ${root} #hcCalendar .hc-grid{gap:4px!important}
      ${root} #hcCalendar .hc-day{min-height:38px!important;padding:4px 2px!important;font-size:12px!important}
      ${root} #hcCalendar .hc-day small{font-size:9px!important}
      ${root} .filter-grid{grid-template-columns:repeat(4,minmax(0,1fr))!important;gap:8px!important;margin:0 0 10px!important}
      ${root} .filter-grid>label:has(#txSearch){grid-column:1/4!important;grid-row:1!important}
      ${root} #mmhHistoryFilterV2{grid-column:4!important;grid-row:1!important}
      ${root} .filter-grid.mmh-history-filters-closed>label:not(:has(#txSearch)){display:none!important}
      ${root} .filter-grid:not(.mmh-history-filters-closed)>label:has(#txFilterType){grid-column:1!important;grid-row:2!important}
      ${root} .filter-grid:not(.mmh-history-filters-closed)>label:has(#txFilterAccount){grid-column:2!important;grid-row:2!important}
      ${root} .filter-grid:not(.mmh-history-filters-closed)>label:has(#txFilterGroup){grid-column:3!important;grid-row:2!important}
      ${root} .filter-grid:not(.mmh-history-filters-closed)>label:has(#txFilterCategory){grid-column:4!important;grid-row:2!important}
      ${root} .filter-grid>label{font-size:12px!important;letter-spacing:0!important;text-transform:none!important}
      ${root} .filter-grid.mmh-history-filters-closed #mmhHistoryClearAllV2{display:none!important}
      ${root} #mmhHistoryClearAllV2{grid-column:1/-1;justify-self:end;min-height:32px!important;font-size:11px!important;color:var(--tv-negative)!important;background:transparent!important;border:1px solid var(--tv-line)!important;border-radius:6px!important;padding:4px 8px!important}
      ${root}>.panel>.actions{margin:0 0 10px!important}
      @media(max-width:767px){
        ${page}.active:has(#txTabHistory.active){min-height:calc(100dvh - var(--wv-shell-top,64px) - 76px - env(safe-area-inset-bottom,0px))!important}
        ${root}>.panel{min-height:0!important;padding:10px 12px!important}
        ${root} #mmhHistorySummaryV2 .hc-totals>div{padding:8px 5px!important}
        ${root} #mmhHistorySummaryV2 .hc-totals b{font-size:13px!important}
        ${root} .hc-toolbar{gap:6px!important;justify-content:space-between!important}
        ${root} #hcCalendar:not([hidden]){position:relative!important;top:auto!important;right:auto!important;margin:6px auto 0!important;box-shadow:none!important}
        ${root} .filter-grid{grid-template-columns:repeat(2,minmax(0,1fr))!important}
        ${root} .filter-grid>label:has(#txSearch){grid-column:1!important}
        ${root} #mmhHistoryFilterV2{grid-column:2!important;min-width:84px!important}
        ${root} .filter-grid:not(.mmh-history-filters-closed)>label:has(#txFilterType){grid-column:1!important;grid-row:2!important}
        ${root} .filter-grid:not(.mmh-history-filters-closed)>label:has(#txFilterAccount){grid-column:2!important;grid-row:2!important}
        ${root} .filter-grid:not(.mmh-history-filters-closed)>label:has(#txFilterGroup){grid-column:1!important;grid-row:3!important}
        ${root} .filter-grid:not(.mmh-history-filters-closed)>label:has(#txFilterCategory){grid-column:2!important;grid-row:3!important}
      }
    `;
    document.head.append(compact);
  }
  const title=panel.querySelector('.toolbar>div:first-child');
  if(title&&!$('mmhHistoryBackV2')){
    const back=btn('',()=>{$('txTabAdd')?.click();});back.id='mmhHistoryBackV2';
    const wrap=elt('div','mmh-history-titlebar');title.before(wrap);wrap.append(back,title);
  }
  const back=$('mmhHistoryBackV2');if(back)back.textContent=tr('‹ Add Transaction','‹ 返回记账','‹ ငွေစာရင်း ထည့်ရန်');
  const toolbar=panel.querySelector('.toolbar');
  if(toolbar&&!toolbar.querySelector('.mmh-history-tools')){
    const tools=elt('div','mmh-history-tools');
    const make=(label,icon,run)=>{const b=btn(icon,run);b.setAttribute('aria-label',label);b.title=label;return b;};
    const help=make('Help / Tutorial','?',()=>{const original=$('mmhTxOnboardingHelpV1');original?.click();});
    help.id='mmhHistoryHelpV2';
    const manage=make('Manage','☷',()=>document.querySelector('#transactions .mmh-glass-tx-nav-manage-v1')?.click());manage.id='mmhHistoryManageV2';
    tools.append(help,manage);toolbar.append(tools);
    const clear=toolbar.querySelector('button.danger');if(clear){clear.id='mmhHistoryClearAllV2';grid.append(clear);}
  }
  const help=$('mmhHistoryHelpV2'),manage=$('mmhHistoryManageV2');
  if(help){help.title=tr('Help / Tutorial','新手指南','အသုံးပြုနည်း');help.setAttribute('aria-label',help.title);}
  if(manage){manage.title=tr('Manage','编辑','စီမံရန်');manage.setAttribute('aria-label',manage.title);}
  const totals=panel.querySelector('.hc-totals'),caption=$('hcCaption'),shell=panel.querySelector('.hc-shell');
  if(totals&&shell&&!$('mmhHistorySummaryV2')){
    const summary=elt('div');summary.id='mmhHistorySummaryV2';shell.before(summary);summary.append(totals);if(caption)summary.append(caption);
  }
  const calendarHost=$('hcCalendar'),calendarToolbar=panel.querySelector('.hc-toolbar'),monthControls=panel.querySelector('.hc-month-controls'),selection=panel.querySelector('.hc-selection');
  if(calendarHost&&calendarToolbar&&monthControls&&selection&&!calendarHost.dataset.mmhCompactV2){
    calendarHost.dataset.mmhCompactV2='1';calendarHost.prepend(monthControls);calendarToolbar.prepend(selection);
    const toggle=$('hcToggle');
    document.addEventListener('pointerdown',e=>{if(!calendarHost.hidden&&!calendarHost.contains(e.target)&&!toggle?.contains(e.target)&&!selection.contains(e.target))toggle?.click();},{passive:true});
    document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!calendarHost.hidden){toggle?.click();toggle?.focus();}});
  }
  let filter=$('mmhHistoryFilterV2');
  if(!filter){
    filter=btn('',()=>{
      const open=grid.classList.toggle('mmh-history-filters-closed')===false;
      filter.setAttribute('aria-expanded',String(open));syncHistoryFilterLabel();
    });
    filter.id='mmhHistoryFilterV2';grid.id=grid.id||'mmhHistoryFilterGridV2';
    filter.setAttribute('aria-controls',grid.id);filter.setAttribute('aria-expanded','false');
    grid.classList.add('mmh-history-filters-closed');grid.append(filter);
    grid.addEventListener('change',syncHistoryFilterLabel);
    panel.addEventListener('click',()=>queueMicrotask(syncHistoryFilterLabel));
  }
  // Calendar month navigation changes the summary, not the record range.
  // Explicit day selection remains an optional filter; collapse the grid once.
  const toggle=$('hcToggle'),calendar=$('hcCalendar');
  if(toggle&&calendar&&!toggle.dataset.mmhV2Initial){
    toggle.dataset.mmhV2Initial='1';
    if(!calendar.hidden)toggle.click();
  }
  syncHistoryFilterLabel();
  installHistoryControls(panel,grid,root);
}
function installHistoryControls(panel,grid,root){
  const currency=$('hcCurrency'),calendar=$('hcCalendar'),calendarButton=$('hcToggle'),filterButton=$('mmhHistoryFilterV2');
  if(!currency||!calendar||!calendarButton||!filterButton)return;
  if(!grid.dataset.mmhControlsV3){
    const search=$('txSearch'),searchLabel=search?.closest('label'),actions=panel.querySelector('.panel>.actions'),clear=actions?.querySelector('button[onclick*="clearTxFilters"]'),exportBtn=actions?.querySelector('button[onclick*="exportTransactionsCSV"]'),remove=$('mmhHistoryClearAllV2');
    const fields=['txFilterType','txFilterAccount','txFilterGroup','txFilterCategory'].map(id=>$(id)).filter(Boolean);
    if(!searchLabel||!clear||!exportBtn||!remove||fields.length!==4)return;
    grid.dataset.mmhControlsV3='1';
    const style=elt('style');style.id='mmhHistoryControlsV3';
    style.textContent=[
      root+' .filter-grid{display:flex!important;align-items:center!important;flex-wrap:wrap!important;gap:8px!important;position:relative!important;margin:0 0 10px!important}',
      root+' .mh-controls-row{display:flex;align-items:center;gap:8px;flex:1 1 100%;min-width:0}',
      root+' .mh-controls-row>label{flex:1 1 140px;min-width:80px!important;margin:0!important;display:block!important}',
      root+' .filter-grid .mh-controls-row>label>input{width:100%!important;min-height:38px!important;height:38px!important;margin:0!important}',
      root+' .filter-grid .mh-controls-row>button,'+root+' #mhCurrencyButtonV3{display:inline-flex!important;justify-content:center;align-items:center;gap:5px;flex:0 0 auto!important;width:auto!important;min-width:0!important;min-height:38px!important;height:38px!important;padding:5px 10px!important;margin:0!important;border:1px solid var(--tv-line)!important;border-radius:7px!important;background:var(--tv-raised)!important;color:var(--tv-text)!important;font:500 12px/1.3 system-ui,sans-serif!important;white-space:nowrap;box-shadow:none!important}',
      root+' .filter-grid.mmh-history-filters-closed .mh-controls-row>#mmhHistoryClearAllV2,'+root+' .filter-grid .mh-controls-row>#mmhHistoryClearAllV2{display:inline-flex!important;color:var(--tv-negative)!important;padding:5px 10px!important}',
      root+' .mh-controls-row>button[aria-expanded=true]{background:var(--tv-selected)!important;color:var(--tv-accent)!important}',
      root+' .panel>.actions:empty{display:none!important}',
      root+' #hcCurrency[hidden],'+root+' .mh-native-filter[hidden]{display:none!important}',
      root+' .mh-popover[hidden]{display:none!important}',
      root+' .mh-popover:not([hidden]):not(.mmh-shared-currency-v3){box-sizing:border-box!important;padding:12px!important;border:1px solid var(--tv-line)!important;border-radius:9px!important;background:var(--tv-raised)!important;color:var(--tv-text)!important;box-shadow:0 12px 36px #0004!important;max-height:min(65vh,420px);overflow:auto!important;overscroll-behavior:contain;margin:0!important}',
      root+' .mh-popover:popover-open{position:fixed!important;inset:auto;max-width:calc(100vw - 24px)!important;z-index:2147483000!important}',
      root+' #hcCalendar.mh-popover:not([hidden]){position:relative!important;top:auto;right:auto;width:min(100%,360px)!important;max-width:360px!important;margin:6px 0 0 auto!important;background:var(--tv-card)!important}',
      root+' #hcCalendar.mh-popover:popover-open{position:fixed!important;right:auto!important;width:min(360px,calc(100vw - 24px))!important;margin:0!important}',
      root+' #mhHistoryFilterMenuV3{width:min(100%,270px);max-width:270px;flex:0 0 100%;margin-left:auto!important}',
      root+' #mhHistoryCurrencyMenuV3{margin-left:auto!important}',
      root+' .mh-popover:popover-open:is(#mhHistoryFilterMenuV3,#mhHistoryCurrencyMenuV3){margin:0!important}',
      root+' .mh-filter-field{display:grid;gap:5px;margin:0 0 10px;min-width:0}',
      root+' .mh-filter-field:last-child{margin:0}',
      root+' .mh-filter-field>span{color:var(--tv-muted);font:600 12px/1.3 system-ui,sans-serif}',
      root+' .mh-filter-field summary{list-style:none;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 10px;min-height:36px;box-sizing:border-box;border:1px solid var(--tv-line);border-radius:7px;background:var(--tv-card);color:var(--tv-text);font:500 12px/1.4 system-ui,sans-serif;cursor:pointer;overflow-wrap:anywhere}',
      root+' .mh-filter-field summary::-webkit-details-marker{display:none}',
      root+' .mh-filter-field summary::after{content:"⌄";flex:none;color:var(--tv-muted)}',
      root+' .mh-filter-field details[open] summary::after{content:"⌃"}',
      root+' .mh-choice-list{display:grid;gap:3px;padding:4px 0;max-height:190px;overflow:auto;overscroll-behavior:contain}',
            root+' .mh-choice-list button{display:flex!important;align-items:center;justify-content:space-between;gap:8px;width:100%!important;min-height:36px!important;height:auto!important;padding:7px 9px!important;text-align:left;border:1px solid transparent!important;border-radius:6px!important;background:transparent!important;color:var(--tv-text)!important;font:500 12px/1.4 system-ui,sans-serif!important;white-space:normal!important;overflow-wrap:anywhere;box-shadow:none!important;cursor:pointer}',
      root+' .mh-choice-list button:hover,'+root+' .mh-choice-list button[aria-pressed=true]{background:var(--tv-card)!important;border-color:var(--tv-line)!important}',
      root+' .mh-choice-list button[aria-pressed=true]::after{content:"✓";flex:none;color:var(--tv-accent)}',
            '@media(max-width:600px){'+root+' .mh-controls-row{flex-wrap:wrap;gap:6px}'+root+' .mh-controls-row>label{flex:1 1 100%}'+root+' .mh-controls-row>button{flex:1 1 auto!important;padding:5px 6px!important;font-size:11px!important}}'
    ].join('\n');document.head.append(style);
    const row=elt('div','mh-controls-row');grid.prepend(row);
    // Keep native handlers and controls; only move their presentation.
    for(const node of [...searchLabel.childNodes])if(node.nodeType===3)node.remove();
    search.setAttribute('aria-label',tr('Search transactions','搜索交易','ငွေစာရင်း ရှာရန်'));
    row.append(searchLabel,filterButton,clear,exportBtn,remove);actions.style.setProperty('display','none','important');
    remove.id='mmhHistoryClearAllV2';
    remove.setAttribute('data-mmh-delete-all','true');
    const filterMenu=elt('div','mh-popover');filterMenu.id='mhHistoryFilterMenuV3';filterMenu.hidden=true;grid.append(filterMenu);
    filterButton.setAttribute('aria-controls',filterMenu.id);
    const names=[['Type','类型','အမျိုးအစား'],['Account','账户','အကောင့်'],['Transaction','交易','ငွေလွှဲမှု'],['Category','分类','အုပ်စု']];
    fields.forEach((select,i)=>{
      const label=select.closest('label'),field=elt('div','mh-filter-field'),heading=elt('span'),details=elt('details'),summary=elt('summary'),list=elt('div','mh-choice-list');
      field.dataset.select=select.id;heading.dataset.index=String(i);heading.id=select.id+'HistoryLabelV3';summary.id=select.id+'HistoryTriggerV3';summary.setAttribute('aria-labelledby',heading.id+' '+summary.id);
      details.append(summary,list);field.append(heading,select,details);label?.remove();filterMenu.append(field);
      select.classList.add('mh-native-filter');select.hidden=true;select.tabIndex=-1;
      details.addEventListener('toggle',()=>{if(details.open)for(const other of filterMenu.querySelectorAll('details'))if(other!==details)other.open=false;});
      details.addEventListener('keydown',e=>{if(e.key==='Escape'&&details.open){e.preventDefault();e.stopPropagation();details.open=false;summary.focus();}});
    });
    const currencyButton=btn('',()=>toggleCurrency());currencyButton.id='mhCurrencyButtonV3';currencyButton.setAttribute('aria-expanded','false');currency.before(currencyButton);currency.hidden=true;currency.tabIndex=-1;
    const currencyMenu=elt('div','mh-popover ap-currency-choices-v2 mmh-shared-currency-v3');currencyMenu.id='mhHistoryCurrencyMenuV3';currencyMenu.hidden=true;currencyMenu.setAttribute('role','group');const input=elt('input');input.id='mhCurrencySearchV3';input.type='search';input.autocomplete='off';input.spellcheck=false;const currencyLabel=elt('label','ap-currency-search-label-v2');currencyLabel.htmlFor=input.id;const currencyList=elt('div','ap-currency-list-v2');currencyMenu.append(currencyLabel,input,currencyList);currency.closest('.hc-shell').append(currencyMenu);currencyButton.setAttribute('aria-controls',currencyMenu.id);
    calendar.classList.add('mh-popover');
    const pairs=[[calendar,calendarButton],[filterMenu,filterButton],[currencyMenu,currencyButton]];
    const topLayer=typeof calendar.showPopover==='function';
    if(topLayer)for(const [menu] of pairs)menu.setAttribute('popover','manual');
    function position(menu,button){
      if(!topLayer||!menu.matches(':popover-open'))return;
      const rect=button.getBoundingClientRect(),w=menu.offsetWidth,h=menu.offsetHeight;
      const left=Math.max(12,Math.min(innerWidth-w-12,rect.right-w));
      const below=innerHeight-rect.bottom-12,above=rect.top-12;
      const top=below>=h||below>=above?rect.bottom+6:Math.max(12,rect.top-h-6);
      menu.style.setProperty('left',left+'px','important');menu.style.setProperty('top',Math.max(12,Math.min(top,innerHeight-h-12))+'px','important');
    }
    function display(menu,button,open){
      if(menu!==calendar&&menu.hidden===open)menu.hidden=!open;
      if(topLayer){
        if(open&&!menu.matches(':popover-open')&&menu.isConnected&&button.getClientRects().length){try{menu.showPopover()}catch(_){}}
        if(!open&&menu.matches(':popover-open'))menu.hidePopover();
        if(open)position(menu,button);
      }
    }
    function close(menu,button){
      if(menu===calendar){if(!calendar.hidden)calendarButton.click();}
      else if(menu===filterMenu){if(filterButton.getAttribute('aria-expanded')==='true')filterButton.click();}
      else if(!currencyMenu.hidden){currencyButton.setAttribute('aria-expanded','false');display(currencyMenu,currencyButton,false);}
    }
    function closeOthers(menu){for(const [other,button] of pairs)if(other!==menu)close(other,button);}
    function toggleCurrency(){
      const open=currencyMenu.hidden;if(open){closeOthers(currencyMenu);input.value='';renderCurrency();}
      currencyButton.setAttribute('aria-expanded',String(open));display(currencyMenu,currencyButton,open);if(open)currencyList.scrollTop=0;
    }
    const flag=code=>window.MMHCurrencyPickerV3?.flag(code)||'';
    const currencyLabelText=()=>tr('Summary currency','统计币种','စာရင်းချုပ် ငွေကြေး');
    function renderCurrency(){
      window.MMHCurrencyPickerV3?.render({select:currency,search:input,list:currencyList,group:currencyMenu,label:currencyLabelText(),includeNative:false});
    }
    currencyMenu.addEventListener('click',e=>{
      const item=e.target.closest('button[data-ap-currency]');if(!item)return;
      const value=item.dataset.apCurrency;if(![...currency.options].some(o=>o.value===value&&!o.disabled))return;
      if(currency.value!==value){currency.value=value;currency.dispatchEvent(new Event('change',{bubbles:true}));}
      close(currencyMenu,currencyButton);currencyButton.focus({preventScroll:true});refresh();
    });
    function refresh(){
      const active=panel.getClientRects().length>0;
      const filterOpen=active&&filterButton.getAttribute('aria-expanded')==='true';
      const calendarOpen=active&&!calendar.hidden;
      if(!active){for(const [menu,button] of pairs)close(menu,button);}
      else if(filterOpen){closeOthers(filterMenu);display(filterMenu,filterButton,true);}
      else if(calendarOpen){closeOthers(calendar);display(calendar,calendarButton,true);}
      if(!filterOpen)display(filterMenu,filterButton,false);
      if(!calendarOpen)display(calendar,calendarButton,false);
      const text=flag(currency.value)+currency.value+' ⌄';if(currencyButton.textContent!==text)currencyButton.textContent=text;
      currencyButton.setAttribute('aria-label',tr('Summary currency','统计币种','စာရင်းချုပ် ငွေကြေး')+': '+currency.value);
      if(!currencyMenu.hidden&&currencyMenu.getAttribute('aria-label')!==currencyLabelText())renderCurrency();
      const labels=[tr('Clear filters','清除筛选','စစ်ထုတ်မှု ရှင်းရန်'),tr('Export CSV','导出 CSV','CSV ထုတ်ရန်'),tr('Delete all','删除全部','အားလုံး ဖျက်ရန်')];
      [clear,exportBtn,remove].forEach((b,i)=>{if(b.textContent!==labels[i])b.textContent=labels[i];b.title=labels[i];b.setAttribute('aria-label',labels[i]);});
      for(const field of filterMenu.querySelectorAll('.mh-filter-field')){
        const select=$(field.dataset.select),heading=field.querySelector('span'),summary=field.querySelector('summary'),list=field.querySelector('.mh-choice-list');if(!select)continue;
        const label=names[Number(heading.dataset.index)];const headingText=tr(...label);if(heading.textContent!==headingText)heading.textContent=headingText;
        const opts=[...select.options],labelOf=o=>o.value?(select.id==='txFilterType'&&fixedDirections.includes(o.value)?fixedDirectionName(o.value):o.textContent):tr('All','全部','အားလုံး');
        const chosen=opts.find(o=>o.selected),chosenText=chosen?labelOf(chosen):tr('All','全部','အားလုံး');summary.setAttribute('data-mmh-tx-user-copy','');if(summary.textContent!==chosenText)summary.textContent=chosenText;
        const signature=JSON.stringify(opts.map(o=>[o.value,labelOf(o),o.selected,o.disabled]));
        if(list.dataset.signature!==signature){
          list.dataset.signature=signature;list.replaceChildren(...opts.map(o=>{
            const b=btn(labelOf(o),()=>{select.value=o.value;field.querySelector('details').open=false;summary.focus();select.dispatchEvent(new Event('change',{bubbles:true}));refresh();});b.disabled=o.disabled;b.setAttribute('aria-pressed',String(o.selected));b.setAttribute('data-mmh-tx-user-copy','');return b;
          }));
        }
      }
    }
    grid._mhRefreshHistoryV3=refresh;
    filterButton.addEventListener('click',()=>{if(filterButton.getAttribute('aria-expanded')==='true')closeOthers(filterMenu);refresh()});
    calendarButton.addEventListener('click',()=>{if(!calendar.hidden)closeOthers(calendar);refresh()});
    grid.addEventListener('change',refresh);currency.addEventListener('change',refresh);
    panel.addEventListener('click',()=>queueMicrotask(refresh));
    document.addEventListener('pointerdown',e=>{const picker=$('mmhHistoryPageSizeR1')?.parentElement;if(picker&&!picker.contains(e.target))picker._mhClosePageMenuR2?.();for(const [menu,button] of pairs)if(!menu.hidden&&!menu.contains(e.target)&&!button.contains(e.target)&&!(menu===calendar&&$('hcSelected')?.parentElement?.contains(e.target)))close(menu,button);},{passive:true});
    document.addEventListener('keydown',e=>{if(e.key!=='Escape'||e.defaultPrevented)return;for(const [menu,button] of pairs)if(!menu.hidden){close(menu,button);button.focus();break;}});
    const reposition=()=>{$('mmhHistoryPageSizeR1')?.parentElement?._mhPositionPageMenuR2?.();for(const [menu,button] of pairs)position(menu,button);};
    window.addEventListener('resize',reposition,{passive:true});window.addEventListener('scroll',reposition,{passive:true,capture:true});
    if(typeof MutationObserver==='function'){
      new MutationObserver(()=>refresh()).observe(calendar,{attributes:true,attributeFilter:['hidden']});
      new MutationObserver(()=>refresh()).observe(filterButton,{attributes:true,attributeFilter:['aria-expanded']});
      for(const select of fields)new MutationObserver(()=>refresh()).observe(select,{childList:true});
      new MutationObserver(()=>refresh()).observe(panel,{attributes:true,attributeFilter:['style','hidden']});
    }
    window.addEventListener('mmhvault:config-owner-changed',()=>{for(const [menu,button] of pairs)close(menu,button);});
    window.addEventListener('mmhvault-language-change',()=>{refresh();if(!currencyMenu.hidden)renderCurrency()});
  }
  grid._mhRefreshHistoryV3?.();
}
function syncHistoryFilterLabel(){
  const button=$('mmhHistoryFilterV2');if(!button)return;
  const count=['txFilterType','txFilterGroup','txFilterCategory','txFilterAccount'].filter(id=>!!$(id)?.value).length;
  const open=button.getAttribute('aria-expanded')==='true';
  const text=tr('Filters','筛选','စစ်ထုတ်ရန်')+(count?' · '+count:'')+(open?' ⌃':' ⌄');
  if(button.textContent!==text)button.textContent=text;
}
const historyPageSizesR1=Object.freeze([8,20,40,100,200,500,1000]);
let historyPageV2=0,historyKeyV2='',historyPageSizeR1=8,historyPageOwnerR1='',historyProjectionFailedR166=false;
const historyWorkspaceActiveR166=()=>!document.hidden&&!!$('transactions')?.classList.contains('active');
const historyTabActiveR166=()=>historyWorkspaceActiveR166()&&!!$('txTabHistory')?.classList.contains('active');
// Only replace the legacy projection when the original owner/readiness checks
// and the existing detached detail bridge are available. Older app versions
// and unverified states still use their original renderer.
window.mmhHistoryProjectionReadyR166=()=>{
  try{
    const uid=owner(),records=window.transactions;
    return !historyProjectionFailedR166&&historyWorkspaceActiveR166()&&ready()&&!!uid&&Array.isArray(records)&&
      window.mmhWalletDataOwnerV191===uid&&records.every(t=>t?.user_id===uid)&&
      ['ready','dirty'].includes(window.mmhvaultDataStateV334?.status)&&
      !document.documentElement.hasAttribute('data-mmh108-shield')&&
      typeof v28FilteredTx==='function'&&typeof window.mmhOpenLoanLedgerDetailR3==='function'&&typeof window.mmhBuildLoanLedgerCardR3==='function'&&
      !!$('txHistoryPanel')&&!!$('txList');
  }catch(_){return false;}
};
function renderHistoryReference(){
  const list=$('txList');if(!list)return;
  $('mmhHistoryPageSizeR1')?.parentElement?._mhClosePageMenuR2?.();
  let view=$('mmhHistoryRecordsV2');
  if(!view){view=elt('div');view.id='mmhHistoryRecordsV2';list.after(view);}
  const records=window.transactions,current=owner();
  if(!ready()||!current||!Array.isArray(records)||window.mmhWalletDataOwnerV191!==current||records.some(t=>t?.user_id!==current)||typeof v28FilteredTx!=='function'){
    view.hidden=true;view.replaceChildren();list.classList.remove('mmh-history-projection-ready');return;
  }
  const filteredRows=safe(()=>v28FilteredTx(),null);
  if(!Array.isArray(filteredRows)||filteredRows.some(t=>t?.user_id!==current)){view.hidden=true;view.replaceChildren();list.classList.remove('mmh-history-projection-ready');return;}
  const rows=filteredRows.slice().sort((a,b)=>String(b.tx_date||'').localeCompare(String(a.tx_date||''))||String(b.created_at||'').localeCompare(String(a.created_at||''))||String(b.id||'').localeCompare(String(a.id||''),undefined,{numeric:true}));
  const count=$('txResultCount'),countText=rows.length+' of '+records.length+' records';if(count&&count.textContent!==countText)count.textContent=countText;
  const detailEpochR166=Number(window.__mmhSessionEpochV1239||0);
  const key=[current,...rows.map(t=>t.id)].join('|');if(key!==historyKeyV2){historyPageV2=0;historyKeyV2=key;}
  if(historyPageOwnerR1!==current){historyPageOwnerR1=current;historyPageSizeR1=8;historyPageV2=0;}
  const pageSize=historyPageSizesR1.includes(historyPageSizeR1)?historyPageSizeR1:8,pages=Math.max(1,Math.ceil(rows.length/pageSize));historyPageV2=Math.min(historyPageV2,pages-1);
  const amount=(value,account)=>{
    if(value==null||value===''||!Number.isFinite(Number(value)))return '—';
    const meta=safe(()=>mmhVaultAccountMeta(account));
    const currency=meta&&!String(meta.id||'').startsWith('legacy_')?String(meta.currency||''):'';
    return (currency?currency+' ':'')+Number(value).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:6});
  };
  const head=elt('div','mh-row mh-header');
  for(const title of [tr('Date','日期','ရက်စွဲ'),tr('Description','描述','ဖော်ပြချက်'),tr('Account','账户','အကောင့်'),tr('Type','类型','အမျိုးအစား'),tr('Amount','金额','ပမာဏ'),''])head.append(elt('span','mh-cell',title));
  head.children[4].classList.add('mh-amount');view.replaceChildren(head);
  for(const t of rows.slice(historyPageV2*pageSize,(historyPageV2+1)*pageSize)){
    const income=t.type==='Income',expense=t.type==='Expense';
    const account=income?t.to_account:expense?t.from_account:[t.from_account,t.to_account].filter(Boolean).join(' → ');
    const type=income?tr('Income','收入','ဝင်ငွေ'):expense?tr('Expense','支出','အသုံးစရိတ်'):t.type==='Transfer'?tr('Transfer','转账','ငွေလွှဲ'):String(t.type||'—');
    const button=btn('',()=>{
      if(!historyTabActiveR166()||!ready()||owner()!==current||window.mmhWalletDataOwnerV191!==current||Number(window.__mmhSessionEpochV1239||0)!==detailEpochR166)return;
      // Reuse the reviewed owner/epoch-bound detached card builder instead of
      // depending on every hidden native row being mounted.
      if(window.mmhOpenLoanLedgerDetailR3?.(t.id,current,detailEpochR166)===true)return;
      if(!window.transactions?.some(row=>row.user_id===current&&String(row.id)===String(t.id)))return;
      const nativeCard=$('txMobileListV371')?.querySelector('[data-tx-id="'+CSS.escape(String(t.id))+'"]');
      if(nativeCard){nativeCard.click();return;}
      const nativeEdit=list.querySelector('[data-action="edit-tx"][data-id="'+CSS.escape(String(t.id))+'"]');nativeEdit?.click();
    },'mh-row');
    button.dataset.direction=t.type;
    const savedPath=nativeHistoryLabel({enabled:m004Live.enabled,owner:current,row:t,currentGroup:m004Live.enabled?safe(()=>typeof inferTxGroup==='function'?inferTxGroup(t):null,null):undefined});
    const nestedLabel=savedPath.status==='legacy'||savedPath.status==='closed'?nestedM004.historyLabel(t):null;
    const desc=elt('span','mh-cell mh-description');
    const verified=nativePathPartsR19(t,savedPath);
    if(verified&&savedPath.status==='verified')desc.append(historyPathNodeR19(verified));
    else if(verified&&savedPath.status==='historical-only'){desc.append(elt('span','',String(t.category||type)+' · '),historyPathNodeR19(verified,true));}
    else if(nestedLabel?.status==='verified')desc.append(historyPathNodeR19(nestedLabel.label.split(' / ')));
    else desc.append(historyPathNodeR19([String(t.category||type)]));
    desc.title=desc.textContent;
    const value=income?'+'+amount(t.to_amount,t.to_account):expense?'−'+amount(t.from_amount,t.from_account):amount(t.from_amount,t.from_account)+' → '+amount(t.to_amount,t.to_account);
    const accountCell=elt('span','mh-cell mh-account',account||'—'),amountCell=elt('span','mh-cell mh-amount',value);accountCell.title=account||'—';amountCell.title=value;
    button.append(elt('span','mh-cell mh-date',String(t.tx_date||'—')),desc,accountCell,elt('span','mh-cell mh-type',type),amountCell,elt('span','mh-chevron','›'));view.append(button);
  }
  if(!rows.length){const empty=elt('div','mh-footer',tr('No matching transactions','没有符合条件的记录','ကိုက်ညီသော မှတ်တမ်း မရှိပါ'));view.append(empty);}
  const footer=elt('div','mh-footer');
  const previous=btn(tr('Previous','上一页','ယခင်'),()=>{if(historyPageV2>0){historyPageV2--;renderHistoryReference();}});
  const next=btn(tr('Next','下一页','နောက်သို့'),()=>{if(historyPageV2+1<pages){historyPageV2++;renderHistoryReference();}});
  previous.disabled=historyPageV2===0;next.disabled=historyPageV2+1>=pages;
  const total=elt('span','mh-page-total-r1',tr('Total','共','စုစုပေါင်း')+' '+rows.length+' '+tr('records','条','မှတ်တမ်း'));
  const picker=elt('div','mh-page-picker-r2'),menu=elt('div','mh-page-menu-r2');
  const label=tr('Records per page','每页记录数','တစ်မျက်နှာလျှင် မှတ်တမ်းအရေအတွက်'),labelOf=n=>n+' '+tr('/ page','条/页','/ မျက်နှာ');
  menu.id='mmhHistoryPageMenuR2';menu.hidden=true;menu.setAttribute('role','group');menu.setAttribute('aria-label',label);
  let topLayer=typeof menu.showPopover==='function';if(topLayer)menu.setAttribute('popover','manual');
  const size=btn('',()=>{if(!menu.hidden){close();return;}open();},'mh-page-size-r1');
  size.id='mmhHistoryPageSizeR1';size.setAttribute('aria-label',label+': '+labelOf(pageSize));size.setAttribute('aria-expanded','false');size.setAttribute('aria-controls',menu.id);size.append(elt('span','',labelOf(pageSize)),elt('span','','⌄'));size.lastChild.setAttribute('aria-hidden','true');
  function close(restore=false){if(topLayer&&menu.matches(':popover-open'))menu.hidePopover();menu.hidden=true;size.setAttribute('aria-expanded','false');if(restore&&size.isConnected)size.focus({preventScroll:true});}
  function position(){if(!topLayer||!menu.matches(':popover-open'))return;const r=size.getBoundingClientRect(),w=menu.offsetWidth,h=menu.offsetHeight,above=r.top-12,below=innerHeight-r.bottom-12;menu.style.left=Math.max(12,Math.min(r.right-w,innerWidth-w-12))+'px';menu.style.top=Math.max(12,Math.min(above>=h||above>=below?r.top-h-6:r.bottom+6,innerHeight-h-12))+'px';}
  function open(){if(owner()!==current||window.mmhWalletDataOwnerV191!==current)return;menu.hidden=false;size.setAttribute('aria-expanded','true');if(topLayer){try{menu.showPopover();position()}catch(_){topLayer=false;menu.removeAttribute('popover')}}menu.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});}
  menu.addEventListener('toggle',e=>{if(e.newState==='closed'&&topLayer&&!menu.matches(':popover-open')){menu.hidden=true;size.setAttribute('aria-expanded','false')}});
  picker.addEventListener('keydown',e=>{if(e.key==='Escape'&&!menu.hidden){e.preventDefault();e.stopPropagation();close(true);}else if(!menu.hidden&&['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();const choices=[...menu.querySelectorAll('button')],i=choices.indexOf(document.activeElement),next=e.key==='Home'?0:e.key==='End'?choices.length-1:e.key==='ArrowDown'?Math.min(i+1,choices.length-1):Math.max(i-1,0);choices[next]?.focus({preventScroll:true});}});
  picker.addEventListener('focusout',e=>{if(e.relatedTarget&&!picker.contains(e.relatedTarget))close();});
  for(const n of historyPageSizesR1){const option=btn(labelOf(n),()=>{if(owner()!==current||window.mmhWalletDataOwnerV191!==current||!historyPageSizesR1.includes(n))return;close();historyPageSizeR1=n;historyPageV2=0;renderHistoryReference();$('mmhHistoryPageSizeR1')?.focus({preventScroll:true});});option.setAttribute('aria-pressed',String(n===pageSize));menu.append(option);}
  picker._mhClosePageMenuR2=close;picker._mhPositionPageMenuR2=position;picker.append(size,menu);
  const nav=elt('div','mh-page-nav-r1');const pageLabel=elt('span','',String(historyPageV2+1)+' / '+pages);pageLabel.setAttribute('aria-live','polite');nav.append(previous,pageLabel,next);
  footer.append(total,picker,nav);view.append(footer);
  view.hidden=false;list.classList.add('mmh-history-projection-ready');
}
let historyFrameR166=0;
function scheduleHistoryPresentationR166(event){
  if(!historyTabActiveR166()||historyFrameR166)return;
  if(event?.type==='mmhvault:list-rendered'&&event.detail?.page&&event.detail.page!=='transactions')return;
  if(event?.type==='mmhvault:rendered'&&event.detail?.page&&event.detail.page!=='transactions')return;
  const run=()=>{
    historyFrameR166=0;if(!historyTabActiveR166())return;
    if(window.mmhNavPaintPendingR165?.()||window.mmhCanonicalRenderQueuedR166?.()){historyFrameR166=requestAnimationFrame(run);return}
    if(historyProjectionFailedR166)return;
    try{decorateHistoryPresentation()}catch(error){
      // A presentation failure never removes access to the existing fallback.
      historyProjectionFailedR166=true;
      const view=$('mmhHistoryRecordsV2');if(view){view.hidden=true;view.replaceChildren()}
      $('txList')?.classList.remove('mmh-history-projection-ready');
      console.warn('[MMHVAULT] history projection fallback',error);
      window.renderTransactions?.();
    }
  };
  historyFrameR166=requestAnimationFrame(run);
}
function decorateHistoryPresentation(){
  if(!historyTabActiveR166())return;
  installHistoryPresentation();
  const records=window.transactions;
  renderHistoryReference();
  if(!ready()||!Array.isArray(records)||window.mmhWalletDataOwnerV191!==owner()||records.some(row=>row?.user_id!==owner()))return;
  const lookup=new Map(records.map(row=>[String(row.id),row.type]));
  $('txList')?.querySelectorAll('tr[data-mmh-tx-id],.tx-mobile-card-v371[data-tx-id]').forEach(node=>{
    const direction=lookup.get(node.dataset.mmhTxId||node.dataset.txId);
    if(direction&&node.dataset.mmhHistoryDirection!==direction)node.dataset.mmhHistoryDirection=direction;
  });
}
function boot(){
  const f=$('txForm');
  style();
  if(f&&!$('mmhCompactEntryV2')){
    const compact=elt('style');compact.id='mmhCompactEntryV2';
    const root='html body.mmh-workspace-active #transactions#transactions#transactions#transactions#transactions#transactions';
    const form=root+' #txForm#txForm';
    const manageScope=root+'#transactions#transactions#transactions:has(#txManagePanel:not([hidden])) #mmhHierarchyManage#mmhHierarchyManage';
    compact.textContent=`
      ${form} .formgrid>label[data-mmh-compact-type]{display:none!important}
      ${form} #mmhHierarchyBalanceHint,${form} #mmhHierarchyDirection .mmh-direction-help{display:none!important}
      ${form} .formgrid>label:has(#txNote){grid-column:auto!important;order:9!important}
      ${form} .formgrid>label:has(#fromAmount),${form} .formgrid>label:has(#toAmount){grid-column:auto!important}
      ${form} #txNote,${form} #fromAmount,${form} #toAmount{min-height:44px!important;height:44px!important}
      ${root}:has(#txTabAdd.active)>.mmh-tx-entry-tools-v2{padding:3px 12px!important;min-height:0!important}
      ${root}:has(#txTabAdd.active) #txAddPanel>.panel{min-height:0!important;padding-top:10px!important}
      ${form} #mmhHierarchyDirection{margin-top:0!important;margin-bottom:10px!important}
      ${form}:has(#mmhHierarchyDirection [data-mmh-direction=Transfer][aria-pressed=true]) .formgrid>label:has(#txGroup){order:2!important}
      ${form}:has(#mmhHierarchyDirection [data-mmh-direction=Transfer][aria-pressed=true]) .formgrid>label:has(#fromAccount){order:3!important}
      ${form}:has(#mmhHierarchyDirection [data-mmh-direction=Transfer][aria-pressed=true]) .formgrid>label:has(#toAccount){order:4!important}
      ${form}:has(#mmhHierarchyDirection [data-mmh-direction=Transfer][aria-pressed=true]) .formgrid>label:has(#fromAmount){order:5!important}
      ${form}:has(#mmhHierarchyDirection [data-mmh-direction=Transfer][aria-pressed=true]) .formgrid>label:has(#toAmount){order:6!important}
      ${form}:has(#mmhHierarchyDirection [data-mmh-direction=Transfer][aria-pressed=true]) .formgrid>label:has(#txCategory){order:7!important}
      /* V2 entry canvas: the existing workspace owns scrolling and navigation. */
      ${root}:has(#txTabAdd.active){--tx-entry-height:calc(100dvh - var(--wv-shell-top,var(--wv-top,64px))); }
      html body.mmh-workspace-active:has(#transactions#transactions#transactions.active #txTabAdd.active){--tx-entry-surface:#1c2531;--tx-menu-surface:#273242;--tx-menu-line:#344052;--tx-menu-text:#edf0f6;--tx-menu-selected:#2b3850;--tx-menu-accent:#9bb7fb}
      html body.light.mmh-workspace-active:has(#transactions#transactions#transactions.active #txTabAdd.active){--tx-entry-surface:#fff;--tx-menu-surface:#eef2f8;--tx-menu-line:#d8dfe9;--tx-menu-text:#202a3a;--tx-menu-selected:#e4ecfb;--tx-menu-accent:#365fae}
      html body.mmh-workspace-active:has(#transactions#transactions#transactions.active #txTabAdd.active) main.wrap.wrap.wrap{background:var(--tx-entry-surface)!important;background-image:none!important;padding-bottom:0!important}
      html body.mmh-workspace-active:has(#transactions#transactions#transactions.active #txTabAdd.active) :is(.mmh-p24-account-menu,.mmh-p25-picker-menu){background:var(--tx-menu-surface)!important;background-image:none!important;border-color:var(--tx-menu-line)!important;color:var(--tx-menu-text)!important}
      html body.mmh-workspace-active:has(#transactions#transactions#transactions.active #txTabAdd.active) :is(.mmh-p24-account-menu,.mmh-p25-picker-menu)>button{color:var(--tx-menu-text)!important}
      html body.mmh-workspace-active:has(#transactions#transactions#transactions.active #txTabAdd.active) :is(.mmh-p24-account-menu,.mmh-p25-picker-menu)>button:is([aria-selected=true],:hover,:focus-visible){background:var(--tx-menu-selected)!important;color:var(--tx-menu-accent)!important}
      /* Compact entry controls; recent records occupy the available canvas. */
      html body.mmh-workspace-active:has(#transactions#transactions#transactions#transactions.active #txTabAdd.active){background:var(--tx-entry-surface)!important;background-image:none!important}
      html body.mmh-workspace-active:has(#transactions#transactions#transactions#transactions.active #txTabAdd.active) main.wrap.wrap.wrap{background:var(--tx-entry-surface)!important;background-image:none!important;min-height:100dvh!important;padding-bottom:0!important}
      @media(min-width:768px){
        html body.mmh-workspace-active:has(#transactions#transactions#transactions#transactions.active #txTabAdd.active){padding-bottom:0!important}
      }
      ${root}#transactions#transactions.active:has(#txTabAdd.active){display:flex!important;flex-direction:column!important;min-height:var(--tx-entry-height)!important;height:auto!important;max-height:none!important;overflow:visible!important;background:var(--tv-card)!important}
      ${root}#transactions#transactions:has(#txTabAdd.active) #txAddPanel{display:flex!important;flex-direction:column!important;flex:1 1 auto!important;min-height:0!important;width:100%!important}
      ${root}#transactions#transactions:has(#txTabAdd.active) #txAddPanel>.panel{display:flex!important;flex-direction:column!important;flex:1 1 auto!important;min-height:0!important;max-height:none!important;padding:clamp(14px,1.6vw,24px)!important}
      ${form}:has(#mmhHierarchyDirection){display:block!important;flex:0 0 auto!important;width:100%!important;max-width:none!important;min-width:0!important;margin:0!important}
      ${form} .formgrid{align-content:start!important;align-items:start!important;grid-auto-rows:auto!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:12px 18px!important}
      ${form} .formgrid>#mmhM004LiveEntry{order:6!important;min-width:0;grid-column:auto!important;align-self:start;display:grid;gap:6px}
      ${form} .formgrid>#mmhM004LiveEntry[hidden],#mmhM004LiveEntry [hidden]{display:none!important}
      ${form} .formgrid>label:has(#fromAmount){order:7!important}
      ${form} .formgrid>label:has(#toAmount){order:8!important}
      ${form}:has(#mmhHierarchyDirection [data-mmh-direction=Transfer][aria-pressed=true]) .formgrid>label:has(#txCategory){order:5!important}
      ${form}:has(#mmhHierarchyDirection [data-mmh-direction=Transfer][aria-pressed=true]) .formgrid>label:has(#fromAmount){order:7!important}
      ${form}:has(#mmhHierarchyDirection [data-mmh-direction=Transfer][aria-pressed=true]) .formgrid>label:has(#toAmount){order:8!important}
      #mmhM004LiveManage{margin-top:14px!important;padding:16px!important;display:grid;gap:12px;min-width:0;border:1px solid var(--tv-line,#344052);border-radius:10px;background:var(--tv-card,#1c2531);color:var(--tv-text,inherit)}
      /* Scoped Manage V2 surfaces: leave the rest of Settings untouched. */
      #mmhManagerCategoriesPanelV445.mmh-hierarchy-active{--m004-manage-surface:#1c2531;--m004-manage-raised:#273242;--m004-manage-line:#344052;--m004-manage-text:#edf0f6;--m004-manage-muted:#aab7ca;--m004-manage-accent:#9bb7fb;--tv-card:var(--m004-manage-surface);--tv-raised:var(--m004-manage-raised);--tv-line:var(--m004-manage-line);--tv-text:var(--m004-manage-text);--tv-muted:var(--m004-manage-muted);--tv-accent:var(--m004-manage-accent)}
      body.light #mmhManagerCategoriesPanelV445.mmh-hierarchy-active{--m004-manage-surface:#fff;--m004-manage-raised:#eef2f8;--m004-manage-line:#d8dfe9;--m004-manage-text:#202a3a;--m004-manage-muted:#5f7084;--m004-manage-accent:#365fae}
      #mmhHierarchyManage{background:var(--m004-manage-surface)!important;border-color:var(--m004-manage-line)!important;color:var(--m004-manage-text)!important;border-radius:10px!important;padding:clamp(12px,2vw,20px)!important;min-width:0!important}
      #mmhHierarchyManage .mmh-hier-cards{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:12px}
      #mmhHierarchyManage :is(.mmh-hier-card,.mmh-hier-fixed-v2){background:var(--m004-manage-raised)!important;border:1px solid var(--m004-manage-line)!important;color:var(--m004-manage-text)!important;border-radius:9px!important;min-width:0;overflow-wrap:anywhere}
      #mmhHierarchyManage :is(.mmh-hier-muted,.mmh-hier-examples){color:var(--m004-manage-muted)!important;font-size:12px;line-height:1.5}
      #mmhHierarchyManage .mmh-hier-btn{background:var(--m004-manage-surface)!important;color:var(--m004-manage-accent)!important;border:1px solid var(--m004-manage-line)!important;border-radius:7px!important;min-height:40px!important;white-space:normal}
      @media(max-width:480px){#mmhHierarchyManage .mmh-hier-cards{grid-template-columns:1fr}#mmhM004LiveManage .m004-r3-tree{max-height: min(320px,42dvh)}#mmhM004LiveManage .m004-v2-field :is(input,select){font-size:16px!important}}
      #mmhM004LiveManage .m004-v2-heading{display:flex;align-items:center;justify-content:space-between;gap:8px}
      #mmhM004LiveManage .m004-v2-heading h4{margin:0;font-size:14px;font-weight:650}
      #mmhM004LiveManage .m004-v2-heading span{font-size:11px;color:var(--tv-muted,inherit)}
      :is(#mmhM004LiveManage,#mmhM004LiveEntry) .m004-v2-field{display:flex;flex-direction:column;gap:6px;min-width:0;font-size:12px;color:var(--tv-text,inherit)}
      #mmhM004LiveEntry .m004-v2-fields{display:grid;gap:10px;min-width:0}
      :is(#mmhM004LiveManage,#mmhM004LiveEntry) :is(select,input:not([type=checkbox]),.m004-v2-placeholder){box-sizing:border-box;width:100%!important;min-width:0;height:46px!important;border:1px solid var(--tv-line,#344052)!important;border-radius:7px!important;padding:0 12px!important;background:var(--tv-raised,#273242)!important;color:var(--tv-text,inherit)!important;font:500 14px/1.4 system-ui,sans-serif!important;box-shadow:none!important}
      #mmhM004LiveEntry .m004-v2-placeholder{display:flex;align-items:center;color:var(--tv-muted,inherit)!important}
      :is(#mmhM004LiveManage,#mmhM004LiveEntry) .m004-v2-status{margin:0;font-size:12px;line-height:1.5;color:var(--tv-muted,inherit)}
      :is(#mmhM004LiveManage,#mmhM004LiveEntry) .m004-v2-action{min-height:36px!important;width:fit-content;max-width:100%;white-space:normal;border-radius:7px!important;padding:7px 12px!important;font:600 12px/1.4 system-ui,sans-serif!important}
      #mmhM004LiveManage .m004-v2-primary{background:var(--tv-accent,#9bb7fb)!important;color:#14213a!important;border-color:transparent!important}
      #mmhM004LiveManage .m004-r3-types{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
      #mmhM004LiveManage .m004-r3-types button{width:100%;min-width:0}
      #mmhM004LiveManage .m004-r3-tree{display:grid;gap:6px;min-width:0;max-height:320px;overflow:auto;overscroll-behavior:contain;padding:6px 2px}
      #mmhM004LiveManage .m004-r3-node{display:flex;align-items:center;gap:6px;min-width:0}
      #mmhM004LiveManage .m004-r3-node-name{flex:1;text-align:start;overflow-wrap:anywhere;width:100%}
      #mmhM004LiveManage button[aria-pressed=true]{border-color:var(--tv-accent,#9bb7fb)!important;color:var(--tv-accent,#9bb7fb)!important}
      #mmhM004LiveManage .m004-r3-types button[aria-pressed=true]{background:var(--tv-accent,#9bb7fb)!important;color:#14213a!important}
      ${form} .formgrid :is(#txDate,#fromAmount,#toAmount,#txNote,button.mmh-p24-account-trigger,button.mmh-p25-picker-trigger,select:not(.mmh-p24-native):not(.mmh-p25-picker-source)){width:100%!important;height:46px!important;min-height:46px!important;max-height:46px!important;flex:none!important;font-size:14px!important}

      /* R4: flatten presentation wrappers, never move the original native entry anchors. */
      ${form} .formgrid>#mmhM004LiveEntry:not([hidden]),${form} #mmhM004LiveEntry .m004-v2-fields:not([hidden]){display:contents!important}
      ${form} #mmhM004LiveEntry .m004-r4-select-field{position:relative;min-width:0;width:100%;grid-column:auto!important;order:6!important;align-self:start}
      ${form} #mmhM004LiveEntry .m004-r4-select-field .m004-v2-field{margin:0;min-width:0;width:100%;gap:6px}
      ${form} #mmhM004LiveEntry .m004-r4-select-field .m004-v2-field>span{padding-inline-end:0!important}
      ${form} #mmhM004LiveEntry .m004-r4-select-hint{position:absolute;inset-inline-start:12px;bottom:0;height:46px;display:flex;align-items:center;max-width:calc(100% - 42px);overflow:hidden;white-space:nowrap;text-overflow:ellipsis;pointer-events:none;color:var(--tv-muted,inherit);font-size:14px}
      ${form} #mmhM004LiveEntry>div:not(.m004-v2-fields):not([hidden]):not(:empty){grid-column:1/-1!important;order:6!important;min-width:0}
      ${form} #mmhM004LiveEntry>div:empty{display:none!important}
      ${form} #mmhM004LiveEntry .m004-v2-fields>.m004-v2-status{grid-column:1/-1!important;order:6!important}
      ${form} .formgrid>label:has(#txNote),${form} .formgrid>label:has(#fromAmount),${form} .formgrid>label:has(#toAmount){min-width:0!important;width:100%!important;max-width:100%!important;box-sizing:border-box!important;grid-column:auto!important}
      ${form} .formgrid :is(#txNote,#fromAmount,#toAmount){box-sizing:border-box!important;width:100%!important;min-width:0!important;max-width:100%!important;height:46px!important;min-height:46px!important;max-height:46px!important}
      @media(max-width:767px){${form} #mmhM004LiveEntry .m004-r4-select-hint{font-size:16px}}
      /* Shared Manage shell: keep legacy authorization and nested write port separate. */
      #mmhManagerCategoriesPanelV445[data-m004-r4-tab]:not([data-m004-r4-tab=subcategory])>#mmhM004LiveManage{display:none!important}
      #mmhHierarchyManage .m004-r4-manage-tabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin:12px 0}
      #mmhHierarchyManage .m004-r4-manage-tabs>button{width:100%;min-width:0;font-size:12px;padding:6px 4px}
      #mmhHierarchyManage .m004-r4-manage-tabs>button[aria-pressed=true],#mmhHierarchyManage .m004-r4-primary{background:var(--m004-manage-accent)!important;color:#14213a!important;border-color:transparent!important}
      :is(#mmhHierarchyManage,#mmhM004LiveManage) .m004-r4-addbox,#mmhHierarchyManage .m004-r4-list{display:grid;gap:10px;min-width:0;padding:12px;border:1px solid var(--tv-line,#344052);border-radius:9px;background:var(--tv-card,#1c2531);margin:8px 0}
      :is(#mmhHierarchyManage,#mmhM004LiveManage) .m004-r4-addbox h4,#mmhHierarchyManage .m004-r4-list h4{margin:0;font-size:14px}
      #mmhHierarchyManage .m004-r4-row{display:flex;align-items:center;justify-content:space-between;gap:10px;border-top:1px solid var(--tv-line,#344052);padding:8px 0;min-width:0}
      #mmhHierarchyManage .m004-r4-row-info{display:grid;gap:3px;min-width:0;overflow-wrap:anywhere}
      :is(#mmhHierarchyManage,#mmhM004LiveManage) .m004-r4-actions{display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:flex-end}
      :is(#mmhHierarchyManage,#mmhM004LiveManage) .m004-r4-actions button{font-size:12px!important;padding:6px 9px!important;min-height:36px!important;border-radius:7px!important}
      #mmhHierarchyManage .m004-r4-actions .mmh-hier-danger{color:var(--tv-negative,#efa6aa)!important}
      @media(max-width:420px){#mmhHierarchyManage .m004-r4-row{align-items:start;flex-direction:column}#mmhHierarchyManage .m004-r4-actions{justify-content:flex-start}}

      /* R4 R2: one inline editor, compact filter and branch control. */
      #mmhHierarchyManage .m004-r4-inline-form{grid-template-columns:repeat(2,minmax(0,1fr));align-items:end;padding-top:0;gap:10px}
      #mmhHierarchyManage .m004-r4-inline-form>label{min-width:0;color:var(--m004-manage-text)}
      #mmhHierarchyManage .m004-r4-inline-form :is(input:not([type=checkbox]),select),#mmhHierarchyManage .m004-r4-search{width:100%;min-width:0;box-sizing:border-box;min-height:46px;height:46px;border:1px solid var(--m004-manage-line)!important;border-radius:7px;background:var(--m004-manage-raised)!important;color:var(--m004-manage-text)!important;padding:0 12px;font:500 14px/1.4 system-ui,sans-serif}
      #mmhHierarchyManage .m004-r4-inline-form>.mmh-hier-help,#mmhHierarchyManage .m004-r4-inline-form>.mmh-hier-toggle,#mmhHierarchyManage .m004-r4-inline-form>.mmh-hier-footer{grid-column:1/-1}
      #mmhHierarchyManage .m004-r4-inline-form>.mmh-hier-help{color:var(--m004-manage-muted)}
      #mmhHierarchyManage .m004-r4-inline-form [hidden],#mmhHierarchyManage .m004-r4-list [hidden]{display:none!important}
      #mmhHierarchyManage .m004-r4-list-head{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
      #mmhHierarchyManage .m004-r4-list-head>h4{flex:1 0 100%}
      #mmhHierarchyManage .m004-r4-filter{display:flex;flex-wrap:wrap;gap:6px}
      #mmhHierarchyManage .m004-r4-filter button{min-height:34px!important;font-size:12px;padding:6px 10px!important}
      #mmhHierarchyManage .m004-r4-filter button[aria-pressed=true]{background:var(--m004-manage-accent)!important;color:#14213a!important}
      #mmhHierarchyManage .m004-r4-search{flex:1 1 180px}
      #mmhM004LiveManage .m004-r4-tree-toggle{flex:0 0 34px;width:34px;padding:0!important}
      @media(max-width:767px){#mmhHierarchyManage .m004-r4-inline-form :is(input:not([type=checkbox]),select),#mmhHierarchyManage .m004-r4-search{font-size:16px}}
      @media(max-width:340px){#mmhHierarchyManage .m004-r4-inline-form{grid-template-columns:1fr}}

      #mmhHierarchyManage .m004-r4-list-entry{min-width:0}
      #mmhHierarchyManage .m004-r4-row-info:has(.m004-r4-expander){grid-template-columns:34px minmax(0,1fr);align-items:center}
      #mmhHierarchyManage .m004-r4-row-info .m004-r4-expander{grid-column:1;grid-row:1/4;width:34px;min-width:34px;padding:0!important}
      #mmhHierarchyManage .m004-r4-row-info:has(.m004-r4-expander)>:not(.m004-r4-expander){grid-column:2}
      #mmhHierarchyManage .m004-r4-inline-tree{padding:0 0 8px 24px;border-inline-start:1px solid var(--m004-manage-line);margin-inline-start:16px;min-width:0}
      #mmhHierarchyManage .m004-r4-child-row{display:flex;justify-content:space-between;align-items:center;gap:8px;min-width:0;border-top:1px solid var(--m004-manage-line);padding:6px 0}
      #mmhHierarchyManage .m004-r4-child-row>span{min-width:0;overflow-wrap:anywhere;font-size:13px}
      #mmhHierarchyManage .m004-r4-child-row>button{flex-shrink:0;font-size:12px!important;padding:5px 8px!important}
      #mmhHierarchyManage .m004-r4-icon{min-width:36px;padding:0!important}
      #mmhHierarchyManage .m004-r4-count{font-size:11px}
      @media(max-width:420px){#mmhHierarchyManage .m004-r4-inline-tree{padding-inline-start:10px;margin-inline-start:10px}}

      /* R4 R4: reuse the V2 transaction picker and scope the icon buttons to Manage. */
      ${form} #mmhM004LiveEntry .m004-r4-select-field:has(.mmh-p25-picker-trigger) .m004-r4-select-hint{display:none!important}
      ${form} #mmhM004LiveEntry .m004-r4-select-field select.mmh-p25-picker-source{position:absolute!important;inset:0 auto auto 0!important;inline-size:1px!important;width:1px!important;height:1px!important;min-width:0!important;min-height:0!important;max-height:1px!important;opacity:0!important;pointer-events:none!important;padding:0!important;border:0!important}
      ${form} #mmhM004LiveEntry .m004-r4-select-field .mmh-p25-picker-shell{display:block!important;position:relative!important;width:100%!important;min-width:0!important}
      ${form} #mmhM004LiveEntry .m004-r4-select-field .mmh-p25-picker-trigger{display:flex!important;justify-content:space-between!important;align-items:center!important;gap:8px!important;height:46px!important;width:100%!important;min-width:0!important;box-sizing:border-box!important}
      ${form} #mmhM004LiveEntry .m004-r4-select-field .mmh-p25-picker-value{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      :is(#mmhHierarchyManage,#mmhM004LiveManage) .m004-r4-icon-action{display:inline-grid!important;place-items:center;flex:0 0 36px;min-width:36px!important;width:36px!important;min-height:36px!important;padding:0!important;font-size:0!important;line-height:0!important}
      :is(#mmhHierarchyManage,#mmhM004LiveManage) .m004-r4-icon-action::before{content:"";display:block;width:18px;height:18px;background:currentColor;mask:var(--m004-action-icon) center/contain no-repeat;-webkit-mask:var(--m004-action-icon) center/contain no-repeat}
      :is(#mmhHierarchyManage,#mmhM004LiveManage) [data-m004-action=edit]{--m004-action-icon:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22m15%205%204%204M4%2020l4.2-1%2012-12a2.1%202.1%200%200%200-3-3l-12%2012L4%2020Z%22%2F%3E%3C%2Fsvg%3E")}
      :is(#mmhHierarchyManage,#mmhM004LiveManage) [data-m004-action=archive]{--m004-action-icon:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Crect%20x%3D%223%22%20y%3D%224%22%20width%3D%2218%22%20height%3D%225%22%20rx%3D%221%22%2F%3E%3Cpath%20d%3D%22M5%209v11h14V9M10%2013h4%22%2F%3E%3C%2Fsvg%3E")}
      :is(#mmhHierarchyManage,#mmhM004LiveManage) [data-m004-action=restore]{--m004-action-icon:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Crect%20x%3D%223%22%20y%3D%224%22%20width%3D%2218%22%20height%3D%225%22%20rx%3D%221%22%2F%3E%3Cpath%20d%3D%22M5%209v11h14V9M12%2017v-5m-3%203%203-3%203%203%22%2F%3E%3C%2Fsvg%3E")}
      :is(#mmhHierarchyManage,#mmhM004LiveManage) [data-m004-action=delete]{--m004-action-icon:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M3%206h18M9%206V3h6v3M5%206l1%2015h12l1-15M10%2010v7m4-7v7%22%2F%3E%3C%2Fsvg%3E")}
      #mmhHierarchyManage [data-m004-action=delete]{color:var(--tv-negative,#efa6aa)!important}
      #mmhM004LiveManage .m004-r3-node{gap:4px}
      #mmhM004LiveManage .m004-r3-node-name{min-width:0}
      #mmhM004LiveManage .m004-r3-node>.m004-v2-action:not(.m004-r3-node-name){flex-shrink:0}
      /* R5: override legacy V2 specificity only for the classification tabs and actions. */
      ${manageScope} .m004-r4-manage-tabs>button{box-sizing:border-box!important;min-height:40px!important;font-weight:650!important;white-space:normal!important}
      ${manageScope} .m004-r4-manage-tabs>button[data-m004-tab=transaction]{--m004-tab-fill:#9bb7fb;--m004-tab-ink:#14213a}
      ${manageScope} .m004-r4-manage-tabs>button[data-m004-tab=category]{--m004-tab-fill:#8ed9cd;--m004-tab-ink:#102e2b}
      ${manageScope} .m004-r4-manage-tabs>button[data-m004-tab=subcategory]{--m004-tab-fill:#c5b4f5;--m004-tab-ink:#30234c}
      body.light ${manageScope.replace('html body.mmh-workspace-active','')} .m004-r4-manage-tabs>button[data-m004-tab=transaction]{--m004-tab-fill:#365fae;--m004-tab-ink:#fff}
      body.light ${manageScope.replace('html body.mmh-workspace-active','')} .m004-r4-manage-tabs>button[data-m004-tab=category]{--m004-tab-fill:#246b62;--m004-tab-ink:#fff}
      body.light ${manageScope.replace('html body.mmh-workspace-active','')} .m004-r4-manage-tabs>button[data-m004-tab=subcategory]{--m004-tab-fill:#68519e;--m004-tab-ink:#fff}
      ${manageScope} .m004-r4-manage-tabs>button[aria-pressed=true]{background:var(--m004-tab-fill)!important;background-image:none!important;color:var(--m004-tab-ink)!important;border-color:var(--m004-tab-fill)!important;font-weight:750!important}
      ${manageScope} .m004-r4-filter>button[aria-pressed=true]{background:var(--m004-manage-accent)!important;color:var(--m004-manage-surface)!important;font-weight:700!important}
      ${manageScope} .m004-r4-actions>button.m004-r4-icon-action{display:inline-grid!important;place-items:center!important;box-sizing:border-box!important;padding:0!important;font-size:0!important;line-height:0!important;min-width:36px!important;width:36px!important;min-height:36px!important;height:36px!important;overflow:hidden!important}
      @media(pointer:coarse){${manageScope} .m004-r4-actions>button.m004-r4-icon-action{flex-basis:44px;min-width:44px!important;width:44px!important;min-height:44px!important;height:44px!important}}
      /* R5: a picker shell is also a span; never reserve clear-button space on it. */
      ${form} #mmhM004LiveEntry .m004-r4-select-field{box-sizing:border-box!important;min-width:0!important;width:100%!important;max-width:100%!important;margin:0!important;padding:0!important;justify-self:stretch!important}
      ${form} #mmhM004LiveEntry .m004-r4-select-field .m004-v2-field{box-sizing:border-box!important;min-width:0!important;width:100%!important;max-width:100%!important;padding:0!important;margin:0!important;gap:6px!important;color:var(--tv-text)!important;font-size:13px!important}
      ${form} #mmhM004LiveEntry .m004-r4-select-field .m004-v2-field>.mmh-p25-picker-shell{box-sizing:border-box!important;width:100%!important;max-width:100%!important;min-width:0!important;padding:0!important;margin:0!important}
      ${form} #mmhM004LiveEntry .m004-r4-select-field .mmh-p25-picker-trigger{box-sizing:border-box!important;width:100%!important;max-width:100%!important;min-width:0!important;margin:0!important;padding:9px 12px!important;min-height:46px!important;height:46px!important;max-height:46px!important}
      @media(max-width:767px){${form} #mmhM004LiveEntry .m004-r4-select-field .mmh-p25-picker-trigger{font-size:16px!important}}
      /* R4 mobile: keep deep branch controls within narrow touch viewports. */
      @media(max-width:480px){#mmhM004LiveManage .m004-r3-node{flex-wrap:wrap}#mmhM004LiveManage .m004-r3-node-name{flex:1 1 100px;width:auto;min-width:0;max-width:100%;box-sizing:border-box}#mmhM004LiveManage .m004-r3-node>.m004-v2-action{box-sizing:border-box}}
      #mmhHierarchyManage .m004-r4-child-row .m004-r4-actions{flex:0 0 auto}

      /* R7: Manage-only V2 surfaces and record hierarchy. */
      ${manageScope} .m004-r4-inline-form :is(input:not([type=checkbox]),select:not(.mmh-p25-picker-source)),${root}#transactions#transactions#transactions #mmhM004LiveManage#mmhM004LiveManage :is(input:not([type=checkbox]),select:not(.mmh-p25-picker-source)){background:var(--m004-manage-raised)!important;background-image:none!important;border:1px solid var(--m004-manage-line)!important;color:var(--m004-manage-text)!important;border-radius:8px!important;box-shadow:none!important;min-height:46px!important;height:46px!important}
      ${root}#transactions#transactions#transactions :is(#mmhHierarchyManage#mmhHierarchyManage,#mmhM004LiveManage#mmhM004LiveManage) .mmh-p25-picker-source{position:absolute!important;inset:0 auto auto 0!important;inline-size:1px!important;width:1px!important;height:1px!important;min-width:0!important;min-height:0!important;max-height:1px!important;opacity:0!important;pointer-events:none!important;padding:0!important;border:0!important}
      ${root}#transactions#transactions#transactions :is(#mmhHierarchyManage#mmhHierarchyManage,#mmhM004LiveManage#mmhM004LiveManage) .mmh-p25-picker-shell{display:block!important;position:relative!important;width:100%!important;min-width:0!important;margin:0!important;padding:0!important}
      ${root}#transactions#transactions#transactions :is(#mmhHierarchyManage#mmhHierarchyManage,#mmhM004LiveManage#mmhM004LiveManage) .mmh-p25-picker-trigger{display:flex!important;justify-content:space-between!important;align-items:center!important;gap:8px!important;box-sizing:border-box!important;width:100%!important;min-width:0!important;height:46px!important;min-height:46px!important;border-radius:8px!important;border:1px solid var(--m004-manage-line)!important;background:var(--m004-manage-raised)!important;background-image:none!important;color:var(--m004-manage-text)!important;box-shadow:none!important;padding:0 12px!important;font:500 14px/1.4 system-ui,sans-serif!important;text-align:start!important}
      ${root}#transactions#transactions#transactions :is(#mmhHierarchyManage,#mmhM004LiveManage) .mmh-p25-picker-value{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      ${manageScope} .m004-r4-inline-form{align-items:start!important;gap:10px 12px!important}
      ${manageScope} .m004-r4-inline-form>.mmh-hier-help{margin:0!important;font-size:12px!important;line-height:1.45!important}
      ${manageScope} .m004-r4-inline-form>.mmh-hier-toggle{min-height:34px!important;margin:0!important;gap:8px!important}
      ${manageScope} .m004-r4-inline-form>.mmh-hier-footer{margin:4px 0 0!important;padding:0!important}
      ${root}#transactions#transactions#transactions #mmhM004LiveManage#mmhM004LiveManage{background:var(--m004-manage-surface)!important;background-image:none!important;box-shadow:none!important;border-color:var(--m004-manage-line)!important}
      ${root}#transactions#transactions#transactions #mmhM004LiveManage#mmhM004LiveManage .m004-r4-addbox{grid-template-columns:repeat(2,minmax(0,1fr));align-items:start;gap:10px 12px}
      ${root}#transactions#transactions#transactions #mmhM004LiveManage#mmhM004LiveManage .m004-r4-addbox>:is(h4,.m004-r3-types,.m004-v2-status,.m004-r4-actions,.m004-v2-primary){grid-column:1/-1}
      ${root}#transactions#transactions#transactions #mmhM004LiveManage#mmhM004LiveManage .m004-r4-addbox>label:has(.m004-r3-new-name){grid-column:1/-1}
      ${root}#transactions#transactions#transactions #mmhM004LiveManage#mmhM004LiveManage :is(.m004-v2-action,.m004-r3-types>button){background:var(--m004-manage-raised)!important;background-image:none!important;border:1px solid var(--m004-manage-line)!important;color:var(--m004-manage-text)!important;box-shadow:none!important;border-radius:7px!important}
      ${root}#transactions#transactions#transactions #mmhM004LiveManage#mmhM004LiveManage :is(.m004-v2-primary,.m004-r3-types>button[aria-pressed=true]){background:var(--m004-manage-accent)!important;color:var(--m004-manage-surface)!important;border-color:transparent!important}
      ${root}#transactions#transactions#transactions #mmhM004LiveManage#mmhM004LiveManage .m004-r7-record-list{display:grid!important;gap:0!important;max-height:none!important;overflow:visible!important;min-width:0!important;padding:12px!important;border:1px solid var(--m004-manage-line)!important;border-radius:9px;background:var(--m004-manage-surface)!important}
      #mmhM004LiveManage .m004-r7-record-head{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0;margin-bottom:8px}
      #mmhM004LiveManage .m004-r7-record-title{min-width:0;display:grid;gap:4px;overflow-wrap:anywhere}
      #mmhM004LiveManage .m004-r7-record-title h4{margin:0;font-size:14px}
      #mmhM004LiveManage .m004-r7-record-title span,#mmhM004LiveManage .m004-r7-empty{font-size:12px;color:var(--m004-manage-muted);margin:0}
      ${root}#transactions#transactions#transactions #mmhM004LiveManage#mmhM004LiveManage .m004-r3-node{display:grid!important;grid-template-columns:32px minmax(0,1fr) auto;align-items:center;gap:8px!important;min-width:0!important;border-top:1px solid var(--m004-manage-line);padding:8px 0 8px calc(var(--m004-depth,0)*12px)!important;box-sizing:border-box}
      ${root}#transactions#transactions#transactions #mmhM004LiveManage#mmhM004LiveManage .m004-r3-node-name{background:transparent!important;background-image:none!important;border:1px solid transparent!important;box-shadow:none!important;min-width:0!important;width:100%!important;text-align:start!important;padding:5px 6px!important;overflow-wrap:anywhere!important;white-space:normal!important;font-weight:650!important;font-size:14px!important}
      ${root}#transactions#transactions#transactions #mmhM004LiveManage#mmhM004LiveManage .m004-r3-node-name[aria-pressed=true]{background:var(--m004-manage-raised)!important;border-color:var(--m004-manage-accent)!important;color:var(--m004-manage-accent)!important}
      #mmhM004LiveManage .m004-r3-node[data-archived=true] .m004-r3-node-name{opacity:.75}
      #mmhM004LiveManage .m004-r7-tree-spacer{width:32px}
      #mmhM004LiveManage .m004-r7-row-actions{flex-wrap:nowrap;gap:5px;min-width:0}
      ${root}#transactions#transactions#transactions #mmhM004LiveManage#mmhM004LiveManage :is(.m004-r7-row-actions>button,.m004-r4-tree-toggle){width:36px!important;min-width:36px!important;height:36px!important;min-height:36px!important;padding:0!important;box-sizing:border-box!important}
      @media(max-width:620px){${root}#transactions#transactions#transactions #mmhM004LiveManage#mmhM004LiveManage .m004-r4-addbox{grid-template-columns:minmax(0,1fr)}${root}#transactions#transactions#transactions #mmhM004LiveManage#mmhM004LiveManage .m004-r3-node{padding-inline-start:calc(var(--m004-depth,0)*6px)!important;gap:5px!important}}
      @media(max-width:420px){${root}#transactions#transactions#transactions #mmhM004LiveManage#mmhM004LiveManage .m004-r3-node{grid-template-columns:36px minmax(0,1fr)}#mmhM004LiveManage .m004-r7-row-actions{grid-column:2;justify-content:flex-end}#mmhM004LiveManage .m004-r7-record-head{flex-wrap:wrap}}
      @media(pointer:coarse){${root}#transactions#transactions#transactions #mmhM004LiveManage#mmhM004LiveManage :is(.m004-r7-row-actions>button,.m004-r4-tree-toggle){width:44px!important;min-width:44px!important;height:44px!important;min-height:44px!important}${root}#transactions#transactions#transactions #mmhM004LiveManage#mmhM004LiveManage .m004-r3-node{grid-template-columns:44px minmax(0,1fr) auto}@media(max-width:420px){${root}#transactions#transactions#transactions #mmhM004LiveManage#mmhM004LiveManage .m004-r3-node{grid-template-columns:44px minmax(0,1fr)}}}

      /* M004 R10: keep every middle input in one grid column; only an unpaired final Note spans both columns. */
      ${form} .formgrid>label:has(:is(#txDate,#fromAccount,#toAccount,#txGroup,#txCategory,#fromAmount,#toAmount)),${form} #mmhM004LiveEntry .m004-r4-select-field{grid-column:auto!important}
      ${form}:has(#mmhM004LiveEntry:not([hidden]) .m004-v2-fields:not([hidden]) > .m004-r4-select-field.m004-r4-odd-last) .formgrid>label:has(#txNote){grid-column:1/-1!important}
      /* M004 R17: the final Transfer Note spans the two columns; paired controls stay unchanged. */
       ${form}:has(#mmhHierarchyDirection [data-mmh-direction=Transfer][aria-pressed=true]) .formgrid>label:has(#txNote){grid-column:1/-1!important}
       /* M004 R12: share the existing V2 logo/ring; never replace account privacy or workspace loading. */
      #mmhM004LiveManage .m004-r12-loading,body>.m004-r12-legacy-loading{position:fixed;inset:0;z-index:9997;display:grid;place-items:center;background:transparent;pointer-events:auto}
      body>.m004-r12-legacy-loading{z-index:2147482501}
      body>.m004-r12-legacy-loading>.mmh-local-loading-v2115{width:92px;height:92px}
      #mmhM004LiveManage .m004-r12-loading>.mmh-local-loading-v2115{width:92px;height:92px}
      body:has(#mmhP947AccountGuard:not([hidden])) .m004-r12-loading,body:has(#dataLoadOverlayV384.show) .m004-r12-loading{display:none!important}
      #mmhHierarchyManage .m004-r12-toolbar{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:14px 0}
      #mmhHierarchyManage .m004-r12-toolbar h4{margin:0;font-size:15px}
      #mmhHierarchyManage .m004-r12-toolbar .m004-r4-actions{margin-inline-start:auto;flex-wrap:nowrap}
      @media(pointer:coarse){#mmhHierarchyManage .m004-r12-toolbar button{min-height:44px!important}}
      /* M004 R11: compact native dialog top layer, scoped to Manage. */
      #mmhM004LiveManage .m004-r11-toolbar{margin-inline-start:auto;align-items:center;flex-wrap:nowrap}
      #mmhM004LiveManage .m004-r11-filters{margin:0!important}
      #mmhM004LiveManage .m004-r11-dialog{box-sizing:border-box;width:min(480px,calc(100vw - 28px));max-width:calc(100vw - 28px);max-height:calc(100dvh - 32px);padding:0;border:1px solid var(--m004-manage-line,#344052);border-radius:14px;color:var(--m004-manage-text,#edf0f6);background:var(--m004-manage-surface,#1c2531);box-shadow:0 16px 50px #0005;overflow:auto;overscroll-behavior:contain}
      #mmhM004LiveManage .m004-r11-dialog::backdrop{background:rgba(7,13,23,.62)}
      #mmhM004LiveManage .m004-r11-panel{display:grid;gap:16px;padding:20px;min-width:0}
      #mmhM004LiveManage .m004-r11-modal-head{display:flex;align-items:center;justify-content:space-between;gap:12px}
      #mmhM004LiveManage .m004-r11-modal-head h4{margin:0;font-size:18px;line-height:1.4}
      #mmhM004LiveManage .m004-r11-panel p{margin:0;font-size:13px;line-height:1.55;overflow-wrap:anywhere;color:var(--m004-manage-muted,#aab7ca)}
      #mmhM004LiveManage .m004-r11-panel .m004-r4-actions{gap:8px;flex-wrap:wrap}
      #mmhM004LiveManage .m004-r11-archive-row{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;border-top:1px solid var(--m004-manage-line);padding:12px 0;min-width:0}
      #mmhM004LiveManage .m004-r11-archive-row>div:first-child{flex:1 1 160px;min-width:0;overflow-wrap:anywhere}
      ${root}#transactions#transactions#transactions :is(#mmhHierarchyManage#mmhHierarchyManage,#mmhM004LiveManage#mmhM004LiveManage) button[data-m004-action=delete]{color:#ef656b!important}
      html body.light.mmh-workspace-active #transactions#transactions#transactions#transactions#transactions#transactions#transactions#transactions#transactions :is(#mmhHierarchyManage#mmhHierarchyManage,#mmhM004LiveManage#mmhM004LiveManage) button[data-m004-action=delete]{color:#bd243a!important}
      ${root}#transactions#transactions#transactions #mmhM004LiveManage#mmhM004LiveManage .m004-r11-panel button.m004-r11-danger{background:#b92c43!important;color:#fff!important;border-color:#b92c43!important}
      @media(pointer:coarse){#mmhM004LiveManage .m004-r11-panel .m004-v2-action,#mmhM004LiveManage .m004-r11-toolbar .m004-v2-action{min-height:44px!important}}
      @media(max-width:480px){#mmhM004LiveManage .m004-r11-panel{padding:16px}#mmhM004LiveManage .m004-r11-panel input{font-size:16px!important}}
      /* Compact status and actions; keep all R9 eligibility and confirmation guards. */
      #mmhM004LiveManage .m004-v2-heading{flex-wrap:wrap;align-items:baseline;gap:6px 12px;margin-bottom:8px}
      #mmhM004LiveManage .m004-v2-heading .m004-v2-status{flex:0 1 auto;min-width:0;max-width:100%;overflow-wrap:anywhere}
      #mmhM004LiveManage .m004-v2-status[data-busy=true]::before{content:"";display:inline-block;width:7px;height:7px;border-radius:50%;margin-inline-end:6px;background:var(--m004-manage-accent)}
      #mmhM004LiveManage .m004-r10-loading{padding:20px 12px;color:var(--m004-manage-muted);font-size:13px;border:1px solid var(--m004-manage-line);border-radius:8px}
      #mmhM004LiveManage .m004-r7-record-head{flex-wrap:wrap;gap:6px}
      #mmhM004LiveManage .m004-r7-record-title{flex:1 1 150px}
      #mmhM004LiveManage .m004-r10-list-tools{display:flex;align-items:center}
      ${root}#transactions#transactions#transactions #mmhM004LiveManage#mmhM004LiveManage .m004-r10-check{font-size:12px!important;min-height:36px!important;padding:6px 10px!important}
      #mmhM004LiveManage .m004-r7-record-list>.m004-v2-status{padding:4px 0 8px}
      ${root}#transactions#transactions#transactions #mmhM004LiveManage#mmhM004LiveManage .m004-r7-row-actions>button.m004-r4-icon-action{font-size:0!important;line-height:0!important;display:inline-grid!important;place-items:center!important;overflow:hidden!important}
      #mmhM004LiveManage .m004-r10-confirm{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;padding:10px;border:1px solid var(--m004-manage-line);border-radius:8px;margin:0 0 8px;min-width:0}
      #mmhM004LiveManage .m004-r10-confirm>p{font-size:13px;line-height:1.5;margin:0;flex:1 1 190px;overflow-wrap:anywhere}
      ${root}#transactions#transactions#transactions #mmhM004LiveManage#mmhM004LiveManage .m004-r10-confirm button[data-m004-action=delete],${root}#transactions#transactions#transactions #mmhM004LiveManage#mmhM004LiveManage .m004-r7-row-actions button[data-m004-action=delete]{color:var(--m004-r10-danger,#ef656b)!important}
      body.light #mmhM004LiveManage{--m004-r10-danger:#bd243a}
      @media(pointer:coarse){#mmhM004LiveManage .m004-r10-confirm .m004-v2-action{min-height:44px!important} ${root}#transactions#transactions#transactions #mmhM004LiveManage#mmhM004LiveManage .m004-r10-check{min-height:44px!important}}
      @media(max-width:420px){#mmhM004LiveManage .m004-r10-confirm .m004-r4-actions{width:100%;justify-content:flex-end}}
      @media(max-width:767px){${root}#transactions#transactions#transactions :is(#mmhHierarchyManage#mmhHierarchyManage,#mmhM004LiveManage#mmhM004LiveManage) .mmh-p25-picker-trigger{font-size:16px!important}}
      html body:has(#transactions.active) .m004-r7-manage-menu>button .mmh-p25-option-label{white-space:normal!important;overflow-wrap:anywhere!important;text-align:start!important}
      .mmh-hier-overlay .mmh-hier-dialog{background:#1c2531!important;color:#edf0f6!important;border:1px solid #344052!important;border-radius:12px!important;box-shadow:0 12px 36px #0005!important}
      .mmh-hier-overlay .mmh-hier-dialog>header{background:#273242!important;background-image:none!important;color:inherit!important;border:1px solid #344052!important;border-radius:8px!important;box-shadow:none!important}
      .mmh-hier-overlay .mmh-hier-dialog :is(.mmh-hier-btn,input[type=text],select){background:#273242!important;color:#edf0f6!important;border:1px solid #344052!important;border-radius:7px!important;box-shadow:none!important}
      .mmh-hier-overlay .mmh-hier-dialog .mmh-hier-danger{color:#ef656b!important}
      /* R14: keep the native editor mounted in its original owner-scoped host.
         Only the native modal (top layer) and in-flight logo may be visible. */
      #mmhManagerCategoriesPanelV445[data-m004-r4-tab=category]>#mmhM004LiveManage[data-m004-r14-active]{display:block!important;position:fixed!important;inset:0 auto auto 0!important;width:1px!important;height:1px!important;min-width:0!important;min-height:0!important;margin:0!important;padding:0!important;border:0!important;overflow:visible!important;pointer-events:none!important}
      #mmhManagerCategoriesPanelV445[data-m004-r4-tab=category]>#mmhM004LiveManage[data-m004-r14-active]>:not(dialog):not(.m004-r12-loading){display:none!important}
      #mmhM004LiveManage[data-m004-r14-active]>dialog[open]{pointer-events:auto!important;position:fixed!important;inset:0!important;margin:auto!important;max-height:calc(100dvh - 32px)!important}
      #mmhM004LiveManage[data-m004-r14-active]>.m004-r12-loading{pointer-events:auto!important}
      .mmh-hier-dialog .m004-r14-head,#mmhM004LiveManage .m004-r14-head{display:grid!important;grid-template-columns:auto minmax(0,1fr) auto!important;align-items:center;gap:12px!important}
      .m004-r14-head h3,.m004-r14-head h4{text-align:center;margin:0!important}
      .m004-r14-steps{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:12px 0 18px}
      .m004-r14-steps>span{padding:10px 4px;border-bottom:2px solid #61718b66;text-align:center;font-size:12px;color:inherit;opacity:.7}
      .m004-r14-steps>span[data-current=true]{border-color:#9bb7fb;opacity:1;font-weight:700}
      .mmh-hier-dialog .m004-r14-confirming>.m004-r14-details,.mmh-hier-dialog .m004-r14-summary[hidden]{display:none!important}
      .m004-r14-summary,.m004-r14-path{padding:12px;border:1px solid var(--m004-manage-line,#344052);border-radius:9px;overflow-wrap:anywhere}
      .m004-r14-summary{display:grid;gap:8px}
      #mmhM004LiveManage .m004-r14-dialog [hidden]{display:none!important}
      #mmhM004LiveManage .m004-r14-nested-details{display:grid;gap:14px;min-width:0}
      #mmhM004LiveManage .m004-r14-dialog .m004-v2-primary{background:var(--m004-manage-accent,#9bb7fb)!important;color:#14213a!important;border-color:transparent!important}
      .m004-r14-summary :is(h4,p){margin:0}
      .m004-r14-secondary{padding-top:8px;border-top:1px solid var(--m004-manage-line,#344052)}
      #mmhM004LiveManage .m004-r14-footer{padding-top:12px;border-top:1px solid var(--m004-manage-line,#344052)}
      /* R15: defeat the older high-specificity tree display rules inside the modal-only host. */
      /* Same viewport centre for the legacy first step and native top-layer detail/confirm. */
      html body .mmh-hier-overlay.mmh-hier-overlay:has(>.mmh-hier-dialog[data-m004-r15-wizard]){inset:0!important;padding:0!important}
      #mmhM004LiveManage#mmhM004LiveManage dialog.m004-r14-dialog[data-m004-r15-wizard][open]{position:fixed!important;inset:0!important;margin:auto!important}

      ${root}#transactions#transactions#transactions #mmhManagerCategoriesPanelV445[data-m004-r4-tab=category]>#mmhM004LiveManage#mmhM004LiveManage[data-m004-r14-active]{display:block!important;position:fixed!important;inset:0 auto auto 0!important;width:1px!important;height:1px!important;min-width:0!important;min-height:0!important;max-width:1px!important;max-height:1px!important;padding:0!important;margin:0!important;border:0!important;background:transparent!important;box-shadow:none!important;overflow:visible!important;pointer-events:none!important}
      ${root}#transactions#transactions#transactions #mmhManagerCategoriesPanelV445[data-m004-r4-tab=category]>#mmhM004LiveManage#mmhM004LiveManage[data-m004-r14-active]>:not(dialog):not(.m004-r12-loading){display:none!important}
      ${root}#transactions#transactions#transactions #mmhManagerCategoriesPanelV445[data-m004-r4-tab=category]>#mmhM004LiveManage#mmhM004LiveManage:not([data-m004-r14-active]){display:none!important}
      html body .mmh-hier-overlay.mmh-hier-overlay .mmh-hier-dialog.mmh-hier-dialog[data-m004-r15-wizard],#mmhM004LiveManage#mmhM004LiveManage dialog.m004-r14-dialog[data-m004-r15-wizard]{box-sizing:border-box!important;width:min(640px,calc(100vw - 32px))!important;max-width:calc(100vw - 32px)!important;height:min(650px,calc(100dvh - 32px))!important;max-height:calc(100dvh - 32px)!important;min-height:0!important;border:1px solid #7299f3!important;border-radius:20px!important;overflow:auto!important;overscroll-behavior:contain}
      html body .mmh-hier-overlay.mmh-hier-overlay .mmh-hier-dialog.mmh-hier-dialog[data-m004-r15-wizard]{display:flex!important;flex-direction:column;gap:12px;padding:22px!important}
      #mmhM004LiveManage#mmhM004LiveManage dialog.m004-r14-dialog[data-m004-r15-wizard]>.m004-r11-panel{box-sizing:border-box;display:flex;flex-direction:column;gap:12px;min-height:100%;padding:22px}
      html body .mmh-hier-overlay.mmh-hier-overlay .mmh-hier-dialog.mmh-hier-dialog[data-m004-r15-wizard]>header,#mmhM004LiveManage dialog.m004-r14-dialog[data-m004-r15-wizard] .m004-r14-head{position:static!important;background:transparent!important;border:0!important;margin:0!important;padding:0!important;min-height:40px!important;flex:none}
      html body .mmh-hier-overlay.mmh-hier-overlay .mmh-hier-dialog.mmh-hier-dialog[data-m004-r15-wizard]>header h3,#mmhM004LiveManage dialog.m004-r14-dialog[data-m004-r15-wizard] .m004-r14-head h4{font:700 21px/1.25 system-ui,sans-serif!important}
      .m004-r15-subtitle{text-align:center;font-size:13px;line-height:1.45;color:var(--uv-muted,#aab7ca);margin:0 0 4px!important}
      .m004-r14-steps{counter-reset:m004step;position:relative;gap:0;margin:6px 0 12px;flex:none}
      .m004-r14-steps>span{counter-increment:m004step;position:relative;display:flex;flex-direction:column;align-items:center;gap:8px;border:0!important;opacity:1;padding:4px 2px 0;font-size:12px}
      .m004-r14-steps>span::before{content:counter(m004step);z-index:1;display:grid;place-items:center;width:30px;height:30px;border-radius:50%;border:1px solid #61718b;background:var(--uv-card,#1c2531);font-weight:700}
      .m004-r14-steps>span:not(:last-child)::after{content:"";position:absolute;top:19px;left:50%;width:100%;height:2px;background:#61718b66}
      .m004-r14-steps>span[data-current=true]::before,.m004-r14-steps>span:has(~span[data-current=true])::before{background:#6d98fa;color:#101c32;border-color:#9bb7fb}
      .m004-r14-steps>span:has(~span[data-current=true])::before{content:"✓"}
      .m004-r14-steps>span:has(~span[data-current=true])::after{background:#6d98fa}
      .m004-r14-steps>span[data-current=true]{color:var(--uv-accent,#9bb7fb);font-weight:700}
      .m004-r15-section-title{padding:14px 15px!important;border:1px solid var(--uv-line,#344052);border-radius:12px;background:var(--uv-raised,#273242);margin:0!important}
      html body .mmh-hier-overlay.mmh-hier-overlay .mmh-hier-dialog.mmh-hier-dialog[data-m004-r15-wizard] .mmh-hier-form{display:flex!important;flex-direction:column;gap:14px;flex:1;min-height:0}
      html body .mmh-hier-overlay.mmh-hier-overlay .mmh-hier-dialog.mmh-hier-dialog[data-m004-r15-wizard] .mmh-hier-form>label{font-size:13px!important;gap:8px}
      html body .mmh-hier-overlay.mmh-hier-overlay .mmh-hier-dialog.mmh-hier-dialog[data-m004-r15-wizard] .mmh-hier-footer,#mmhM004LiveManage dialog.m004-r14-dialog[data-m004-r15-wizard] .m004-r14-footer{margin-top:auto!important;position:static!important;flex:none;padding-top:14px!important;border-top:1px solid var(--uv-line,#344052)!important}
      html body .mmh-hier-overlay.mmh-hier-overlay .mmh-hier-dialog.mmh-hier-dialog .mmh-hier-footer .m004-r4-primary,${root}#transactions#transactions#transactions #mmhM004LiveManage#mmhM004LiveManage dialog .m004-v2-primary{background:#779ff9!important;color:#13213a!important;border:1px solid #91b3ff!important;border-radius:9px!important;min-height:42px!important;padding:9px 18px!important;font-weight:700!important}
      html body .mmh-hier-overlay.mmh-hier-overlay .mmh-hier-dialog.mmh-hier-dialog .mmh-hier-footer .m004-r4-primary:disabled,#mmhM004LiveManage dialog .m004-v2-primary:disabled{opacity:.48!important}
      .m004-r15-notice,.m004-r14-path,.m004-r14-summary{border:1px solid var(--uv-line,#344052);background:var(--uv-raised,#273242);border-radius:12px;padding:16px!important;line-height:1.65!important;overflow-wrap:anywhere}
      .m004-r15-notice::before{content:"ⓘ";display:inline-block;color:var(--uv-accent,#9bb7fb);font-weight:700;margin-inline-end:8px}
      .m004-r15-warning{border-color:#b85b68!important}.m004-r15-warning::before{color:#ef656b;content:"!"}
      #mmhM004LiveManage .m004-r12-loading,body>.m004-r12-legacy-loading,body>.m004-r17-loading{position:fixed!important;inset:0!important;width:auto!important;height:auto!important;margin:0!important;padding:0!important;display:grid;place-items:center;z-index:2147482501;background:var(--mmh-v2-load-bg,#111720)!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important;pointer-events:auto}
      body.light :is(.m004-r12-loading,.m004-r17-loading){background:var(--mmh-v2-load-bg,#f4f7fb)!important}
       body>.m004-r17-loading>.mmh-local-loading-v2115{width:92px;height:92px}
       body:has(#mmhP947AccountGuard:not([hidden]))>.m004-r17-loading,body:has(#dataLoadOverlayV384.show)>.m004-r17-loading{display:none!important}
      @media(max-width:480px){html body .mmh-hier-overlay.mmh-hier-overlay .mmh-hier-dialog.mmh-hier-dialog[data-m004-r15-wizard],#mmhM004LiveManage#mmhM004LiveManage dialog.m004-r14-dialog[data-m004-r15-wizard]{width:calc(100vw - 20px)!important;max-width:calc(100vw - 20px)!important;height:min(650px,calc(100dvh - 20px))!important;max-height:calc(100dvh - 20px)!important;border-radius:16px!important}html body .mmh-hier-overlay.mmh-hier-overlay .mmh-hier-dialog.mmh-hier-dialog[data-m004-r15-wizard],#mmhM004LiveManage#mmhM004LiveManage dialog.m004-r14-dialog[data-m004-r15-wizard]>.m004-r11-panel{padding:14px!important}.m004-r14-steps>span{font-size:11px}}

      /* R16: wizard only — balanced selection and semantic color, without changing save paths. */
      html body .mmh-hier-overlay.mmh-hier-overlay .mmh-hier-dialog.mmh-hier-dialog[data-m004-r15-wizard] .m004-r16-choose{justify-content:safe center!important;gap:18px!important}
      html body .mmh-hier-overlay .mmh-hier-dialog[data-m004-r15-wizard] .m004-r16-choose>label:not([hidden]){padding:0!important;border:0!important;border-radius:0;background:transparent!important}
       html body .mmh-hier-overlay.mmh-hier-overlay .mmh-hier-dialog.mmh-hier-dialog[data-m004-r15-wizard] .m004-r16-choose:has(.m004-r17-parent:not([hidden])){justify-content:start!important;gap:14px!important}
      [data-m004-r15-wizard]{--r16-blue:#9bb7fb;--r16-green:#7cd5ad;--r16-purple:#c8b4fa;--r16-red:#f4a1aa;--r16-neutral:var(--uv-text,#edf0f6)}
      body.light [data-m004-r15-wizard]{--r16-blue:#315eae;--r16-green:#166c48;--r16-purple:#6845a9;--r16-red:#a33b49;--r16-neutral:var(--uv-text,#202c3b)}
      [data-m004-r15-wizard] [data-m004-item=transaction],[data-m004-r15-wizard] [data-m004-tone=transaction],[data-m004-r15-wizard] [data-m004-tone=Transfer],[data-m004-r15-wizard] [data-m004-direction=Transfer]{--r16-tone:var(--r16-blue)}
      [data-m004-r15-wizard] [data-m004-item=category],[data-m004-r15-wizard] [data-m004-tone=category],[data-m004-r15-wizard] [data-m004-tone=Income],[data-m004-r15-wizard] [data-m004-direction=Income]{--r16-tone:var(--r16-green)}
      [data-m004-r15-wizard] [data-m004-item=subcategory],[data-m004-r15-wizard] [data-m004-tone=subcategory]{--r16-tone:var(--r16-purple)}
      [data-m004-r15-wizard] [data-m004-tone=Expense],[data-m004-r15-wizard] [data-m004-direction=Expense]{--r16-tone:var(--r16-red)}
      [data-m004-r15-wizard] .m004-r15-section-title,[data-m004-r15-wizard] .m004-r14-path{border-inline-start:3px solid var(--r16-tone,var(--r16-purple))!important;color:var(--r16-tone,var(--r16-purple))!important;background:color-mix(in srgb,var(--r16-tone,var(--r16-purple)) 8%,var(--uv-card,#1c2531))!important}
      [data-m004-r15-wizard] .m004-r16-name>span:first-child{color:var(--r16-blue)!important}
      [data-m004-r15-wizard] .m004-r16-linked>span:first-child{color:var(--r16-green)!important}
      [data-m004-r15-wizard] .mmh-hier-help[data-m004-direction]{color:var(--r16-tone,var(--uv-muted))!important}
      [data-m004-r15-wizard] .m004-r14-summary{display:grid;gap:0;align-content:start}
      [data-m004-r15-wizard] .m004-r14-summary[hidden]{display:none!important}
      [data-m004-r15-wizard] .m004-r14-summary>h4{padding:0 0 10px;color:var(--r16-blue)!important}
      [data-m004-r15-wizard] .m004-r16-summary-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.6fr);align-items:start;gap:8px;padding:10px 0;border-top:1px solid var(--uv-line,#344052)}
      [data-m004-r15-wizard] .m004-r16-caption{font-size:12px;color:var(--uv-muted,#aab7ca)}
      [data-m004-r15-wizard] .m004-r16-value{min-width:0;justify-self:end;text-align:end;font-size:13px;overflow-wrap:anywhere;color:var(--r16-tone,var(--r16-neutral))!important}
      [data-m004-r15-wizard] .m004-r16-value[data-m004-tone]{padding:3px 8px;border-radius:8px;background:color-mix(in srgb,var(--r16-tone,var(--r16-neutral)) 12%,transparent)}
      @media(max-height:560px){html body .mmh-hier-overlay.mmh-hier-overlay .mmh-hier-dialog.mmh-hier-dialog[data-m004-r15-wizard] .m004-r16-choose{justify-content:start!important}}
      /* R13: responsive modal and hierarchy accents; no ledger or eligibility changes. */
      /* R13: owner-linked transaction branches group existing category rows. */
      ${manageScope} .m004-r13-transaction-branch{min-width:0;border:1px solid var(--m004-manage-line);border-radius:8px;padding:0 10px;margin:0;background:var(--m004-manage-surface)}
      ${manageScope} .m004-r13-transaction-row{border-top:0!important}
      ${manageScope} .m004-r13-transaction-row .m004-r4-row-info>strong{color:var(--m004-r13-depth0)!important}
      ${manageScope} .m004-r13-category-branches{min-width:0;margin-inline-start:12px;padding-inline-start:10px;border-inline-start:1px solid var(--m004-manage-line)}
      ${manageScope} .m004-r13-category-entry>.m004-r4-row .m004-r4-row-info>strong{color:var(--m004-r13-depth1)!important}
      ${manageScope} .m004-r13-category-entry .m004-r4-inline-tree{margin-inline-start:8px;padding-inline-start:12px}
      @media(max-width:480px){${manageScope} .m004-r13-transaction-branch{padding:0 6px}${manageScope} .m004-r13-category-branches{margin-inline-start:3px;padding-inline-start:5px}}
      /* R13: compact type filters and search share one toolbar; narrow layouts wrap safely. */
      ${manageScope} .m004-r13-filter-bar{display:flex!important;flex:1 0 100%;flex-wrap:wrap;align-items:center;gap:8px;width:100%;min-width:0;box-sizing:border-box}
      ${manageScope} .m004-r13-filter-bar>.m004-r4-filter{display:flex!important;flex:0 0 auto;flex-wrap:nowrap!important;align-items:center;gap:6px;max-width:100%;min-width:0}
      ${manageScope} .m004-r13-filter-bar>.m004-r4-filter>button{box-sizing:border-box!important;flex:0 0 auto;width:auto!important;min-width:0!important;min-height:40px!important;height:40px!important;padding:6px 11px!important;white-space:nowrap!important;font-size:13px!important;font-weight:650!important}
      ${manageScope} .m004-r13-filter-bar>.m004-r4-search{flex:1 1 180px;width:auto!important;min-width:0!important;max-width:100%;box-sizing:border-box!important;margin:0!important;height:46px!important;min-height:46px!important}
      ${manageScope} .m004-r13-filter-bar>.m004-r4-search::placeholder{color:var(--m004-manage-muted);opacity:1}
      @media(max-width:480px){${manageScope} .m004-r13-filter-bar>.m004-r4-filter{flex:1 1 100%;width:100%}${manageScope} .m004-r13-filter-bar>.m004-r4-filter>button{flex:1 1 0;padding:5px 2px!important;font-size:11px!important;min-height:44px!important;height:44px!important}${manageScope} .m004-r13-filter-bar>.m004-r4-search{flex:1 1 100%;width:100%!important;font-size:16px!important}}
      @media(pointer:coarse){${manageScope} .m004-r13-filter-bar>.m004-r4-filter>button{min-height:44px!important;height:44px!important}}
      ${form} .formgrid>label[data-m004-r13-fixed-transfer]{display:none!important}
      .mmh-hier-overlay .mmh-hier-dialog{box-sizing:border-box!important;width:min(640px,calc(100vw - 32px))!important;max-width:calc(100vw - 32px)!important;max-height:calc(100dvh - 32px)!important;overflow:auto!important;overscroll-behavior:contain}
      #mmhM004LiveManage .m004-r11-dialog{width:min(640px,calc(100vw - 32px))!important;max-height:calc(100dvh - 32px)!important}
      @media(max-width:480px){.mmh-hier-overlay .mmh-hier-dialog,#mmhM004LiveManage .m004-r11-dialog{width:calc(100vw - 20px)!important;max-width:calc(100vw - 20px)!important;max-height:calc(100dvh - 20px)!important}.mmh-hier-overlay .mmh-hier-dialog input,.mmh-hier-overlay .mmh-hier-dialog select{font-size:16px!important}}
      #mmhManagerCategoriesPanelV445{--m004-r13-depth0:#9bb7fb;--m004-r13-depth1:#8ed9cd;--m004-r13-depth2:#c5b4f5;--m004-r13-depth3:#efc68b;--m004-r13-delete:#ef656b}
      body.light #mmhManagerCategoriesPanelV445{--m004-r13-depth0:#365fae;--m004-r13-depth1:#246b62;--m004-r13-depth2:#68519e;--m004-r13-depth3:#986020;--m004-r13-delete:#bd243a}
      #mmhHierarchyManage .m004-r4-child-row[data-m004-r13-depth="0"],#mmhM004LiveManage .m004-r3-node[data-m004-r13-depth="0"]{--m004-r13-ink:var(--m004-r13-depth0)}
      #mmhHierarchyManage .m004-r4-child-row[data-m004-r13-depth="1"],#mmhM004LiveManage .m004-r3-node[data-m004-r13-depth="1"]{--m004-r13-ink:var(--m004-r13-depth1)}
      #mmhHierarchyManage .m004-r4-child-row[data-m004-r13-depth="2"],#mmhM004LiveManage .m004-r3-node[data-m004-r13-depth="2"]{--m004-r13-ink:var(--m004-r13-depth2)}
      #mmhHierarchyManage .m004-r4-child-row[data-m004-r13-depth="3"],#mmhM004LiveManage .m004-r3-node[data-m004-r13-depth="3"]{--m004-r13-ink:var(--m004-r13-depth3)}
      ${manageScope} .m004-r4-child-row[data-m004-r13-depth]>span:first-child{color:var(--m004-r13-ink)!important;border-inline-start:2px solid var(--m004-r13-ink);padding-inline-start:8px;overflow-wrap:anywhere}
      ${root}#transactions#transactions#transactions #mmhM004LiveManage#mmhM004LiveManage .m004-r3-node[data-m004-r13-depth] .m004-r3-node-name{color:var(--m004-r13-ink)!important;border-inline-start:2px solid var(--m004-r13-ink)!important}
      ${manageScope} .m004-r4-actions>button[data-m004-action=delete]::before,#mmhM004LiveManage .m004-r7-row-actions>button[data-m004-action=delete]::before{background:var(--m004-r13-delete,#ef656b)!important}
      body.light .mmh-hier-overlay .mmh-hier-dialog{background:#fff!important;color:#202a3a!important;border-color:#d8dfe9!important}
      body.light .mmh-hier-overlay .mmh-hier-dialog>header,body.light .mmh-hier-overlay .mmh-hier-dialog :is(.mmh-hier-btn,input[type=text],select){background:#eef2f8!important;color:#202a3a!important;border-color:#d8dfe9!important}
      body.light .mmh-hier-overlay .mmh-hier-dialog .mmh-hier-danger{color:#bd243a!important}
      body.light .mmh-hier-overlay .mmh-hier-dialog :is(.mmh-hier-muted,.mmh-hier-help,label){color:#5f7084!important}
      @media(pointer:coarse){:is(#mmhHierarchyManage,#mmhM004LiveManage) .m004-r4-icon-action{flex-basis:44px;min-width:44px!important;width:44px!important;min-height:44px!important}}
      ${form} #receiptDropzoneV3300{min-height:54px!important}
      ${form} .actions{margin-top:12px!important}
      ${root} #mmhRecentEntryV2{display:flex!important;flex-direction:column;min-width:0;flex:1 1 auto;margin-top:32px!important;padding-top:16px!important;border-top:1px solid var(--tv-line);color:var(--tv-text)}
      ${root} #mmhRecentEntryV2 .mmh-recent-heading{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 8px}
      ${root} #mmhRecentEntryV2 .mmh-recent-heading strong{font-size:14px;font-weight:650}
      ${root} #mmhRecentEntryV2 .mmh-recent-list{min-height:0!important;height:auto!important;max-height:none!important;overflow:hidden!important;overflow:clip!important;flex:0 0 auto!important}
      ${root} #mmhRecentEntryV2 .mmh-recent-row{display:grid;grid-template-columns:30px minmax(0,1.1fr) minmax(0,1.25fr) minmax(100px,.55fr) minmax(0,1fr);align-items:center;gap:12px;padding:9px 8px;border-bottom:1px solid var(--tv-line);min-width:0;min-height:46px;box-sizing:border-box}
      ${root} #mmhRecentEntryV2 .mmh-recent-row[hidden]{display:none!important}
      ${root} #mmhRecentEntryV2 .mmh-recent-row:last-child{border-bottom:0}
      ${root} #mmhRecentEntryV2 .mmh-recent-history{display:inline-flex!important;align-items:center;justify-content:center;min-height:32px!important;padding:5px 10px!important;border:1px solid var(--tv-line)!important;border-radius:6px!important;background:var(--tv-raised)!important;color:var(--tv-accent)!important;font:600 12px/1.4 system-ui,sans-serif!important;cursor:pointer;white-space:nowrap}
      ${root} #mmhRecentEntryV2 .mmh-recent-history:hover{background:var(--tv-selected)!important}
      ${root} #mmhRecentEntryV2 .mmh-recent-icon{display:grid;place-items:center;width:28px;height:28px;background:var(--tv-raised);border-radius:6px;font-size:16px;color:var(--tv-accent)}
      ${root} #mmhRecentEntryV2 .mmh-recent-row[data-direction=Income] :is(.mmh-recent-icon,.mmh-recent-amount){color:var(--tv-positive)}
      ${root} #mmhRecentEntryV2 .mmh-recent-row[data-direction=Expense] :is(.mmh-recent-icon,.mmh-recent-amount){color:var(--tv-negative)}
      ${root} #mmhRecentEntryV2 .mmh-recent-primary{font-size:13px;font-weight:600;overflow-wrap:anywhere;min-width:0}
      ${root} #mmhRecentEntryV2 .mmh-recent-secondary{display:contents;font-size:12px;color:var(--tv-muted);overflow-wrap:anywhere;min-width:0}
      ${root} #mmhRecentEntryV2 .mmh-recent-account{grid-column:3;min-width:0;overflow-wrap:anywhere;text-align:left}
      ${root} #mmhRecentEntryV2 .mmh-recent-date{grid-column:4;font-variant-numeric:tabular-nums;white-space:nowrap;text-align:left}
      ${root} #mmhRecentEntryV2 .mmh-recent-amount{grid-column:5}
      ${root} #mmhRecentEntryV2 .mmh-recent-amount{text-align:right;font-size:13px;font-weight:650;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
      ${root} #mmhRecentEntryV2 .mmh-recent-empty{padding:12px 0;font-size:12px;color:var(--tv-muted)}
      @media(max-width:767px){
        ${root}:has(#txTabAdd.active){--tx-entry-height:calc(100dvh - var(--wv-shell-top,var(--wv-top,64px)) - 76px - env(safe-area-inset-bottom,0px))}
        ${root}#transactions#transactions:has(#txTabAdd.active) #txAddPanel>.panel{padding:10px 14px 14px!important}
        ${form} #mmhHierarchyDirection .mmh-direction-buttons>button{flex:1 1 0!important}
        ${form} .formgrid{gap:10px!important}
        ${form} .formgrid :is(#txDate,#fromAmount,#toAmount,#txNote,button.mmh-p24-account-trigger,button.mmh-p25-picker-trigger,select:not(.mmh-p24-native):not(.mmh-p25-picker-source)){font-size:16px!important}
        ${form} .actions{display:grid!important;grid-template-columns:2fr 3fr!important;gap:8px!important}
        ${form} .actions>button{min-height:44px!important;width:100%!important}
        ${root} #mmhRecentEntryV2{margin-top:24px!important;padding-top:12px!important}
        ${root} #mmhRecentEntryV2 .mmh-recent-history{min-height:40px!important}
        ${root} #mmhRecentEntryV2 .mmh-recent-row{grid-template-columns:28px minmax(0,1fr) minmax(0,40%);column-gap:8px;row-gap:3px;padding:9px 2px}
        ${root} #mmhRecentEntryV2 .mmh-recent-secondary{display:flex;flex-wrap:wrap;gap:2px 6px;grid-column:2;grid-row:2;align-items:center}
        ${root} #mmhRecentEntryV2 .mmh-recent-account{min-width:0}
        ${root} #mmhRecentEntryV2 .mmh-recent-date{font-size:11px}
        ${root} #mmhRecentEntryV2 .mmh-recent-amount{grid-column:3;grid-row:1/3;max-width:42vw}
        ${root} #mmhRecentEntryV2 .mmh-recent-icon{grid-row:1/3}
      }
      @media(max-width:480px){${form} .formgrid{grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:10px!important}${form} .formgrid>label{grid-column:auto!important}}
      @media(max-width:340px){${form} .formgrid{grid-template-columns:minmax(0,1fr)!important}}
    `;
    document.head.append(compact);
  }
  if(f){
    // Native label activation opens a SELECT even when the user taps its
    // caption or an adjacent hint. Require a direct tap on the control
    // itself. This applies equally to mobile, tablet and desktop browsers.
    for(const id of ['txType','txGroup','txCategory']){
      const control=$(id),caption=control?.closest('label');
      if(!caption||caption.dataset.mmhSelectTapBound==='1')continue;
      caption.dataset.mmhSelectTapBound='1';
      caption.addEventListener('click',event=>{
        if(event.target===control||
          (event.target instanceof Element&&event.target.closest('select')===control))return;
        event.preventDefault();
      });
    }
    f.addEventListener('change',e=>{
      if(rendering||![ $('txType'),$('txGroup'),$('txCategory') ].includes(e.target))return;
      e.stopImmediatePropagation();
      if(e.target===$('txType')){
        const id=selected(e.target);
        const picked=controller.list('type').find(x=>x.id===id);
        if(picked)directionFilter=picked.ledgerType;
        selection=firstLinkedPath(picked?.ledgerType||'',id)||
          {type:id,transaction:'',category:''};
      }
      else if(e.target===$('txGroup')){
        const id=selected(e.target);
        const parent=controller.list('type').find(type=>
          (!directionFilter||type.ledgerType===directionFilter)&&
          controller.list('transaction',type.id).some(tx=>tx.id===id));
        if(parent){
          directionFilter=parent.ledgerType;
          selection=firstLinkedPath(directionFilter,parent.id,id)||
            {type:parent.id,transaction:id,category:''};
        }else selection={type:'',transaction:'',category:''};
      }
      else selection.category=selected(e.target);
      form();nestedNativeHost.sync();m004Live.sync();
    },true);
    f.addEventListener('submit',e=>{
      // Never let the native ledger path silently discard a nested selection.
      if(nestedM004.blocksNativeSubmit()||nestedNativeHost.blocksNativeSubmit()){
        e.preventDefault();e.stopImmediatePropagation();
        notify(tr('Nested saving is not available yet.','多层分类保存尚未开放。','အဆင့်ဆင့် အုပ်စုခွဲ သိမ်းရန် မရသေးပါ။'));return;
      }
      // The native V321 wrapper rejects a second submit while busy. Its
      // capture listener must agree: otherwise a rejected second click can
      // overwrite the first confirmed INSERT's pending Manage path.
      const submit=f.querySelector('button[type="submit"]');
      if(submit?.classList.contains('v321-submit-busy')||
         submit?.classList.contains('balance-blocked')){
        e.preventDefault();e.stopImmediatePropagation();return;
      }
      if(!valid()){
        e.preventDefault();e.stopImmediatePropagation();
        if(cloudConflict){notify(tr('Manage changes are paused until sync conflict is resolved.',
          '管理设置同步冲突尚未解决，已暂停新增交易。',
          'စီမံမှု ချိတ်ဆက်မှု ပဋိပက္ခ ဖြေရှင်းရန် လိုပါသည်။'));return;}
        notify(tr('Configure Type, Transaction and Category in Manage first.',
          '请先在管理页面完成类型、交易、分类的关联设置。',
          'စီမံရန် စာမျက်နှာတွင် အမျိုးအစား၊ ငွေစာရင်းနှင့် အုပ်စုခွဲကို ချိတ်ဆက်ပါ။'));return;
      }
      if(!m004Live.capture(e)){
        e.preventDefault();e.stopImmediatePropagation();
        notify(tr('Review subcategories or the previous save before submitting.','请先确认子分类或上次保存结果。','အုပ်စုခွဲနှင့် ယခင်မှတ်တမ်းကို ပြန်စစ်ပါ။'));return;
      }
      const path=controller.path(selection.type,selection.transaction,selection.category);
      pendingSave={owner:owner(),path,ids:{...selection}};
    },true);
    // Legacy render functions may replace native options after page navigation.
    if(typeof MutationObserver==='function'){
      const observer=new MutationObserver(()=>{if(!rendering)schedule()});
      for(const id of ['txType','txGroup','txCategory']){
        const node=$(id);if(node)observer.observe(node,{childList:true});
      }
    }
  }
  const refresh=e=>{
    const current=owner();
    if(e?.type==='mmhvault:data-loaded'){
      historyReady=!!e.detail?.ok&&current===configOwner()&&
        window.mmhWalletDataOwnerV191===current&&
        (window.transactions||[]).every(row=>row?.user_id===current);
      loadedOwner=historyReady?current:'';
    }else if(e?.type==='mmhvault:config-owner-changed'){
      historyReady=false;loadedOwner='';selection={type:'',transaction:'',category:''};directionFilter='Income';initializeEntry=true;
      awaitingMissing={owner:'',direction:'',typeMissing:false,transactionType:'',categoryTransaction:''};
      pendingSave=null;linkSync=null;cloudConflict=false;
      checkingCloud=false;cloudCheckOwner='';cloudCheckGeneration++;
      ledgerRefreshOwner='';ledgerRefreshQueue=Promise.resolve();close();
    }else if(current!==loadedOwner){
      historyReady=false;loadedOwner='';selection={type:'',transaction:'',category:''};directionFilter='Income';initializeEntry=true;
      awaitingMissing={owner:'',direction:'',typeMissing:false,transactionType:'',categoryTransaction:''};
      pendingSave=null;linkSync=null;cloudConflict=false;
      checkingCloud=false;cloudCheckOwner='';cloudCheckGeneration++;
      ledgerRefreshOwner='';ledgerRefreshQueue=Promise.resolve();close();
    }
    if(e?.type==='mmhvault:config-cloud-synced'&&e.detail?.userId===current)
      cloudConflict=false;
    schedule();
  };
  window.addEventListener('mmhvault:config-link-sync-blocked',e=>{
    if(e?.detail?.userId!==owner()||owner()!==configOwner())return;
    cloudConflict=true;close();schedule();
  });
  for(const name of ['mmhvault:data-loaded','mmhvault:config-owner-changed',
    'mmhvault:config-cloud-synced','mmhvault:category-config-changed','mmhvault-language-change'])
    window.addEventListener(name,refresh);
  if(window.__mmhLastCloudLoadAtV1235&&owner()===configOwner()&&
    window.mmhWalletDataOwnerV191===owner()&&
    Array.isArray(window.transactions)&&
    window.transactions.every(row=>row?.user_id===owner())){
    historyReady=true;loadedOwner=owner();
  }
  // Calendar initialization belongs to the original application. Recheck on
  // its first insertion and when the native History tab is activated.
  installHistoryPresentation();
  installOverviewHistoryR27();
  if(typeof MutationObserver==='function'){
    const historyPanel=$('txHistoryPanel')?.querySelector('.panel');
    const historyTab=$('txTabHistory');
    if(historyPanel)new MutationObserver(installHistoryPresentation).observe(historyPanel,{childList:true});
    if(historyTab)new MutationObserver(()=>scheduleHistoryPresentationR166()).observe(historyTab,{attributes:true,attributeFilter:['class']});
  }
  for(const event of ['mmhvault:rendered','mmhvault:list-rendered','mmhvault:data-loaded','mmhvault:page-visible','mmhvault-language-change','mmhvault:config-owner-changed'])
    window.addEventListener(event,scheduleHistoryPresentationR166);
  window.addEventListener('mmhvault:config-owner-changed',()=>{nestedNativeHost.dispose();nestedM004.reset();m004Live.reset()});
  window.addEventListener('mmhvault:config-owner-changed',()=>{const view=$('mmhHistoryRecordsV2');if(view){view.hidden=true;view.replaceChildren();}historyKeyV2='';historyPageV2=0;historyPageSizeR1=8;historyPageOwnerR1='';historyProjectionFailedR166=false;});
  // Update after existing ledger rendering; never fetch or mutate transactions here.
  for(const event of ['mmhvault:data-change','mmhvault:rendered','mmhvault:list-rendered'])
    window.addEventListener(event,renderRecentEntry);
  if(m004FinancialEnabled){
    const refreshBudget=()=>{
      if(b28Candidate()){scheduleBudgetB28();return}
      refreshChildBudgetM004();
      const page=$('budget');if(!page?.classList.contains('active'))return;
      const st=window.MMHBudgetV110?.state;
      if(childBudgetMount?.integrated?.())page.dataset.b16Mode='ready';
      else if(st&&!st.loading&&!!owner()&&st.loadedOwner===owner()&&st.loadedMonth===st.month&&ready()&&!cloudConflict&&!m004Live.budgetPending()&&(st.currencyDraft||!st.row))page.dataset.b16Mode='parent';
      else if(childBudgetSlot?.isConnected||m004Live.budgetPending())page.dataset.b16Mode='blocked';
      else if(page.dataset.b16Mode==='ready'||page.dataset.b16Mode==='parent')page.dataset.b16Mode='waiting';
      // The bounded wait can only move to a blocked state, never to the legacy layout.
    };
    for(const name of ['mmhvault:m004-config-state','mmhvault:page-visible','mmhvault:config-owner-changed','mmhvault:data-loading','mmhvault:data-loaded','mmhvault:data-change','mmhvault:budget-changed','mmhvault-language-change','mmhvault:exchange-reference-updated','mmhvault:account-reference-fx-updated','mmhvault:b28-budget-context'])window.addEventListener(name,refreshBudget);
    const list=$('budgetCategoryListV110'),page=$('budget');
    if(typeof MutationObserver==='function'){const observer=new MutationObserver(refreshBudget);for(const target of [list,$('budgetPersonalListM003')])if(target)observer.observe(target,{childList:true});}
    if(typeof MutationObserver==='function'&&page)new MutationObserver(refreshBudget).observe(page,{attributes:true,attributeFilter:['class']});
    refreshBudget();
  }
  schedule();
}
// Future plan: classification metadata only. No ledger amounts, Budget or persistence port.
function readFuturePlanCategories(requestOwner){
 try{
  const current=()=>!!requestOwner&&requestOwner===owner()&&requestOwner===configOwner()&&ready()&&!cloudConflict;
  if(!current())return null;
  const graph=controller.read(),overview=m004Live.manageOverview?.();
  if(!graph||!overview?.editable||!Array.isArray(overview.roots))return null;
  const rootMap=new Map(overview.roots.map(r=>[JSON.stringify([r.ids.type,r.ids.transaction,r.ids.category]),r]));
  const rows=[];
  const add=(direction,ids,labels)=>rows.push({direction,key:JSON.stringify(ids),label:labels.join(' — '),labels:[...labels]});
  for(const type of graph.types.filter(t=>!t.archived&&['Income','Expense'].includes(t.ledgerType))){
   for(const tx of graph.transactions.filter(t=>!t.archived&&t.parentId===type.id)){
    for(const cat of graph.categories.filter(c=>!c.archived&&c.parentId===tx.id)){
     const ids=[type.id,tx.id,cat.id],labels=[tx.label,cat.label],root=rootMap.get(JSON.stringify(ids));
     if(!root)continue; // Fail closed if native hierarchy is not verified for this category.
     const children=new Map();
     for(const node of root.nodes||[]){if(node.archived)continue;const list=children.get(node.parent)||[];list.push(node);children.set(node.parent,list)}
     function walk(parent,path,names,depth){
      if(depth>63)return;
      const next=children.get(parent)||[];
      if(!next.length){add(type.ledgerType,path,names);return}
      for(const n of next){if(path.includes(n.id))continue;walk(n.id,[...path,n.id],[...names,n.name],depth+1)}
     }
     walk(null,ids,labels,0);
    }
   }
  }
  const fresh=m004Live.manageOverview?.();
  return current()&&fresh?.editable&&fresh.ticket===overview.ticket?rows:null;
 }catch{return null}
}
window.MMHV11HierarchyLive={version:'0.16-fixed-type-manager-entry-memory-v2113',refresh:schedule,readFuturePlanCategories,onLedgerInserted:ledgerInserted,saveM004Entry:(event,id,row,group)=>m004Live.save(event,id,row,group),readM004Analysis:(snapshot,bounds,canonical)=>m004Live.analysis(snapshot,bounds,canonical),readM004FinancialRollup:(snapshot,bounds,canonical)=>m004Live.financialRollup(snapshot,bounds,canonical),readM004HistoryPath:ownerHistoryPathR19,readM004Budget:input=>m004Live.budget(input),readM004Future:input=>m004Live.future(input),readM004Daily:savedDailyM004,readM004SavedFuture:input=>m004Live.savedFuture(input),/* Compatibility: existing Budget and Forecast consumers use this flag. */m004NativeEnabled:m004FinancialEnabled,m004TransactionsEnabled:m004Live.enabled,m004FinancialEnabled,m004BudgetPending:()=>m004Live.budgetBusy()||m004Live.budgetPending(),saveM004ParentBudget:async draft=>{if(b28Candidate())return {status:'closed'};const c=activeBudgetContextM004();if(!c)return {status:'unavailable'};return m004Live.budgetSave({...c,kind:'parent-rebase',request:{draft,expectedRevision:c.input.budget?.m004_child_budget?.revision}})}};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});
else boot();
})();

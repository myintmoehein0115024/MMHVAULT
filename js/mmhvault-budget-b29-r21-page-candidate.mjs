/* B29 R21 closed page adapter. Mount only through the verified host build gate.
 * The top display picker never calls the persistence transport.
 * No fallback to B28 writes when B29 capability or data is unavailable.
 */
import {createIndependentCurrencyDraftB29,mountIndependentCurrencyB29} from './mmhvault-budget-b29-r6-currency-ui-candidate.mjs?v=r170-group-manager';
import {projectLeafBudgetB24} from './mmhvault-budget-b24-leaf-rollup-candidate.mjs?v=b28-r11';
import {createBudgetDraftCacheR169,createBudgetGroupPreferencesR169} from './mmhvault-budget-r169-local.mjs?v=r169-budget-draft';
export function mountBudgetPageB29({host,controller,transport,current,scope,displayPicker,codes,displayRates,readSavedRates,reload,translate=en=>en,locale='en',retainedView=null,initialDisplay=null,onDisplayChange=()=>{}}={}){
 if(!host?.ownerDocument||!controller||!transport||!displayPicker||typeof current!=='function')return null;
 const doc=host.ownerDocument,t=translate;
 let disposed=false,working=false,draft=null,preview=null,phase='loading',epoch=0,retained=retainedView,approvedDisplay=scope()?.currency,lastRatesKey=null,lateRateRetries=0,draftBinding=null;
 const cache=createBudgetDraftCacheR169(()=>doc.defaultView.sessionStorage),groupPreferences=createBudgetGroupPreferencesR169(scope()?.owner,()=>doc.defaultView.localStorage);
 if(Array.isArray(codes)&&codes.includes(initialDisplay))approvedDisplay=initialDisplay;
 const notifyDisplay=(explicit=false)=>{try{onDisplayChange(approvedDisplay,explicit)}catch{}};
 if(Array.isArray(codes)&&codes.includes(approvedDisplay))displayPicker.value=approvedDisplay;
 const live=()=>!disposed&&current()===true;
 // R57: read the current display FX snapshot, never the persistence FX port.
 const ratesNow=()=>typeof displayRates==='function'?displayRates():displayRates;
 const rateKey=r=>JSON.stringify(r??null);
 const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const add=(p,tag,cls,text)=>{const e=doc.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;p.append(e);return e};
 host.replaceChildren();
 const status=add(host,'p','b28-status mmh-local-loading-v2115 b28-loading-r83',t('Loading Budget…','正在加载预算…','ဘတ်ဂျက် ဖွင့်နေသည်…'));status.setAttribute('role','status');
 const area=add(host,'fieldset','b28-draft');area.disabled=true;add(area,'legend','b28-sr',t('Budget amounts','预算金额','ဘတ်ဂျက် ပမာဏ'));
 const slot=add(area,'div','b28-preview-area');
 if(retained)host.insertBefore(retained,area);
 const actions=add(host,'div','b28-actions');
 const save=add(actions,'button','btn primary',t('Save Budget','保存预算','ဘတ်ဂျက် သိမ်းရန်'));
 const recover=add(actions,'button','btn',t('Check saved result','查询保存结果','သိမ်းဆည်းမှု စစ်ဆေးရန်'));
 const retry=add(actions,'button','btn',t('Reload Budget','重新加载预算','ဘတ်ဂျက် ပြန်ဖွင့်ရန်'));
 const dialog=add(host,'dialog','b28-confirm-dialog');
 dialog.setAttribute('aria-label',t('Confirm budget save','确认保存预算','ဘတ်ဂျက် သိမ်းရန် အတည်ပြုပါ'));
 dialog.classList.add('mmh-notice-r30');
 const header=add(dialog,'header','mmh-r30-head');
 const back=add(header,'button','mmh-r30-back',t('‹ Back','‹ 返回','‹ နောက်သို့'));
 add(header,'h3','',t('Confirm budget save','确认保存预算','ဘတ်ဂျက် သိမ်းရန် အတည်ပြုပါ'));
 const dismiss=add(header,'button','mmh-r30-close','×');
 dismiss.setAttribute('aria-label',t('Close','关闭','ပိတ်ရန်'));
 back.type=dismiss.type='button';
 back.addEventListener('click',cancelSave);dismiss.addEventListener('click',cancelSave);
 add(dialog,'p','mmh-r30-message',t('Save the original amounts and currencies for this month?','确认保存本月各分类的原始金额和币种？','မူလ ပမာဏနှင့် ငွေကြေး သိမ်းမလား။'));
 const buttons=add(dialog,'div','b28-actions');
 const cancel=add(buttons,'button','btn',t('Cancel','取消','မလုပ်တော့ပါ'));
 const confirm=add(buttons,'button','btn primary',t('Confirm and save','确认保存','အတည်ပြုပြီး သိမ်းရန်'));
 for(const b of [save,recover,retry,cancel,confirm])b.type='button';
 function show(next,text){
  if(!live())return;phase=next;
  const loading=next==='loading'||next==='saving';
  status.classList.toggle('mmh-local-loading-v2115',loading);status.classList.toggle('b28-loading-r83',loading);
  status.hidden=next==='ready'&&!text;status.textContent=text||'';
  host.setAttribute('aria-busy',String(loading));area.disabled=next!=='ready'||working;
  displayPicker.disabled=next!=='ready'||working;save.hidden=next!=='ready';save.disabled=working;
  recover.hidden=next!=='pending';recover.disabled=working;retry.hidden=!['blocked','saved','pending'].includes(next);retry.disabled=working||next==='pending';
  if(!loading&&retained){retained.remove();retained=null}
 }
 function pending(marker=null){show('pending',t('Previous save is unconfirmed. Check the saved result; do not resubmit.','上一次保存尚未确认，请查询保存结果，不要重复保存。','သိမ်းဆည်းမှု ရလဒ် စစ်ဆေးပါ။')+(marker?.month?' · '+marker.month+' · '+marker.currency:''))}
 function blocked(){show('blocked',t('Budget or exchange rates unavailable. No write allowed.','预算或汇率暂不可用，已禁止写入。','ဘတ်ဂျက် မရရှိနိုင်ပါ။'))}
 function clearPreview(){preview?.dispose();preview=null;draft=null;slot.replaceChildren()}
 function selectDisplay(next){
  if(!live()||working||phase!=='ready'||!draft){displayPicker.value=approvedDisplay;return false}
  if(!preview.flush()||!draft.selectDisplay(next)){displayPicker.value=approvedDisplay;return false}
  approvedDisplay=next;displayPicker.value=next;preview.refresh();notifyDisplay(true);return true;
 }
 async function refresh(){
  if(!live()||working||phase==='pending'||phase==='confirm'||draft?.read()?.dirty)return;const e=++epoch;working=true;
  show('loading',t('Loading Budget…','正在加载预算…','ဘတ်ဂျက် ဖွင့်နေသည်…'));displayPicker.value=approvedDisplay;
  const active=()=>live()&&e===epoch;
  try{
   // At most three read attempts per refresh; never retry a write, receipt, or conflict.
   for(const delay of [0,350,900]){
    if(delay)await wait(delay);if(!active())return;
    const rates=ratesNow();lastRatesKey=rateKey(rates);
    const r=await transport.read();if(!active())return;
    if(r.status==='pending'){pending(r);return}
    if(r.status!=='ready'){
     if(['unavailable','context-changed','closed','busy'].includes(r.status))continue;
     blocked();return;
    }
    const c=controller.readPreview();if(!c||c.current()!==true)continue;
    if(r.row?.budget_rollup_mode==='legacy'){blocked();return}
    const budget=r.row??c.budget,projection=c.projection;
    const rollup=projectLeafBudgetB24({projection,budget});
    const stamp={owner:projection.owner,month:projection.month,token:budget.budget_write_token,categoryRevision:projection.revision,accountingCurrency:projection.currency};
    // Capture rates again after the verified read; initial FX may have arrived meanwhile.
    const freshRates=ratesNow();lastRatesKey=rateKey(freshRates);
    const binding={...stamp,token:r.row===null?null:stamp.token};
    clearPreview();draftBinding=binding;draft=createIndependentCurrencyDraftB29({scope:stamp,rollup,projection,metadata:r.row?.budget_originals_b29??null,codes,rates:freshRates,current:()=>live()&&c.current()===true,locale,onDraftChange:edits=>{if(live()&&c.current()===true)cache.write(binding,edits)}});
    if(!draft)continue;
    const saved=cache.read(binding);
    if(saved.status==='restored'&&!draft.restoreDraft(saved.edits)){clearPreview();show('blocked',t('Unsaved draft kept. Reload when exchange rates or categories are available.','未保存草稿已保留，汇率或分类可用后请重新加载。','မသိမ်းရသေးသော ဘတ်ဂျက် ရှိပါသည်။ ပြန်ဖွင့်ပါ။'));return}
    let note=saved.status==='stale'?t('A previous draft belongs to an older budget version and was not restored.','旧版预算草稿未恢复，请核对当前数据。','မူလ ဘတ်ဂျက် ပြောင်းလဲသဖြင့် မူကြမ်း မဖွင့်ပါ။'):'';
    if(approvedDisplay!==projection.currency&&!draft.selectDisplay(approvedDisplay)){approvedDisplay=projection.currency;note+=(note?' · ':'')+t('Preferred currency rate unavailable; showing accounting currency for now.','首选币种汇率暂不可用，当前展示账本币种。','နှစ်သက်သော ငွေကြေးနှုန်း မရရှိသေးပါ။')}
    preview=mountIndependentCurrencyB29({host:slot,draft,translate:t,externalDisplay:true,showCandidateNotice:false,groupPreferences,onDiscardDraft:()=>{if(live())cache.clear(binding)}});if(!preview){clearPreview();blocked();return}
    displayPicker.value=approvedDisplay;notifyDisplay();show('ready',note);return;
   }
   if(active())blocked();
  }catch{if(active())blocked()}finally{working=false;if(active()){recover.disabled=false;retry.disabled=phase==='pending';if(phase==='ready'){area.disabled=false;displayPicker.disabled=false;save.disabled=false}}}
 }
 function refreshIfRatesChanged(){
  if(!live()||working||phase!=='blocked'||lateRateRetries>=3||draft?.read()?.dirty)return;
  let next;try{const rates=ratesNow(),valid=c=>c==='USD'||(typeof rates?.[c]==='number'&&Number.isFinite(rates[c])&&rates[c]>0);if(approvedDisplay!==scope()?.currency&&(!valid(approvedDisplay)||!valid(scope()?.currency)))return;next=rateKey(rates)}catch{return}
  if(next===lastRatesKey)return;
  lastRatesKey=next;lateRateRetries++;void refresh();
 }
 async function begin(){
  if(!live()||working||phase!=='ready'||!preview?.flush())return;
  const edits=draft?.readDraft();if(!edits?.length)return;
  working=true;show('ready');
  try{
   const rates=await readSavedRates(edits,scope()?.currency);if(!live())return;
   const r=transport.prepare({edits,codes,savedRates:rates});
   if(r.status!=='confirmation-required'){show('ready',t('Check the saved exchange rates and original amounts.','请核对已保存汇率及原始金额。','ငွေလဲနှုန်း စစ်ဆေးပါ။'));return}
   phase='confirm';area.disabled=true;displayPicker.disabled=true;save.disabled=true;
   if(typeof dialog.showModal!=='function'){transport.cancel();blocked();return}
   dialog.showModal();cancel.focus();
  }catch{if(live()){transport.cancel();if(dialog.open)dialog.close();show('ready',t('Saved exchange rate unavailable. Your edits are kept.','保存所需汇率暂不可用，已保留编辑内容。','ငွေလဲနှုန်း မရရှိသေးပါ။ ပြင်ဆင်ချက်များ သိမ်းထားပါသည်။'))}}finally{working=false;if(live()&&phase==='ready'){area.disabled=false;displayPicker.disabled=false;save.disabled=false}}
 }
 function cancelSave(){if(working)return;transport.cancel();if(dialog.open)dialog.close();show('ready')}
 async function commit(){
  if(!live()||working||phase!=='confirm')return;working=true;if(dialog.open)dialog.close();
  show('saving',t('Saving Budget…','正在保存预算…','ဘတ်ဂျက် သိမ်းနေသည်…'));
  const savedBinding=draftBinding;
  try{const r=await transport.submit({confirm:true});if(['saved','saved-refresh-required'].includes(r.status)&&savedBinding)cache.clear(savedBinding);if(!live())return;if(['saved','saved-refresh-required'].includes(r.status))show('saved',t('Saved. Reload the budget.','保存已确认，请重新加载预算。','သိမ်းဆည်းပြီးပါပြီ။'));else if(['review-required','rate-unavailable'].includes(r.status))show('ready',t('The server rejected the save. Check the rate and try again manually; edits are kept.','服务器未保存，请检查汇率后手动重新确认；编辑内容已保留。','သိမ်းဆည်းမှု မအောင်မြင်ပါ။ ငွေလဲနှုန်း စစ်ဆေးပါ။'));else pending()}catch{if(live())pending()}finally{working=false;if(live()){recover.disabled=false;retry.disabled=phase==='pending';if(phase==='ready'){area.disabled=false;displayPicker.disabled=false;save.disabled=false}}}
 }
 async function recoverResult(){
  if(!live()||working||phase!=='pending')return;working=true;recover.disabled=true;
  try{let r=await transport.recover();if(!live())return;if(r.status==='pending-legacy'){r=await controller.recover();if(!live())return;}if(['saved','saved-refresh-required'].includes(r.status))show('saved',t('Saved result verified. Reload Budget.','保存结果已确认，请重新加载预算。','သိမ်းဆည်းမှု အတည်ပြုပြီးပါပြီ။'));else if(r.status==='nothing-pending'){phase='blocked';blocked()}else pending()}catch{if(live())pending()}finally{working=false;if(live()){recover.disabled=false;retry.disabled=phase==='pending'}}
 }
 save.addEventListener('click',()=>void begin());cancel.addEventListener('click',cancelSave);confirm.addEventListener('click',()=>void commit());recover.addEventListener('click',()=>void recoverResult());retry.addEventListener('click',()=>{if(live()&&!working)void reload?.()});
 dialog.addEventListener('cancel',e=>{e.preventDefault();cancelSave()});
 show('loading',status.textContent);void refresh();
 return Object.freeze({refresh,refreshIfRatesChanged,previewCurrency:selectDisplay,displayCurrency:()=>approvedDisplay,syncDisplayPicker(){if(live()){displayPicker.value=approvedDisplay;displayPicker.disabled=phase!=='ready'||working}},busy:()=>working,dispose(){disposed=true;++epoch;clearPreview();transport.dispose();controller.dispose();if(dialog.open)dialog.close();displayPicker.disabled=false;host.removeAttribute('aria-busy');host.replaceChildren()}});
}

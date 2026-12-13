/* Candidate editor UI, default closed. No direct network access.
 * Saving and recovery delegate only to explicitly supplied callbacks. */
import {mountBudgetTreeB01,mountBudgetParentActionGuard} from './mmhvault-budget-tree-b01.mjs?v=budget-b18';
function formatBudgetIncomeShare(amount,income){
 if(!Number.isFinite(amount)||!Number.isFinite(income)||income<=0||!Number.isFinite(amount/income))return '—';
 return new Intl.NumberFormat('en',{style:'percent',maximumFractionDigits:1}).format(amount/income);
}
export function mountNativeChildBudgetEditor({enabled=false,host,editor,translate,save,rebase,pending=()=>false,recover,accept,sourceMonthly,expanded=new Map(),draftState={value:null}}={}){
 const off=()=>Object.freeze({refresh(){},dispose(){}});
 if(enabled!==true||!host?.ownerDocument||typeof editor?.read!=='function'||typeof translate!=='function')return off();
 const doc=host.ownerDocument,t=translate;
 let disposed=false,epoch=0,busy=false,tree=null,fallback=null,releaseParentGuard=()=>{};
 const rows=()=>[...doc.querySelectorAll("#budgetCategoryListV110>[data-budget-category],#budgetPersonalListM003>[data-budget-personal]")];
 const add=(p,tag,text,cls)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;p.append(n);return n};
 function draw(result,notice=''){
  if(disposed)return;
  const ticket=++epoch;releaseParentGuard();releaseParentGuard=()=>{};tree?.dispose();tree=null;fallback=null;host.replaceChildren();
  const section=add(host,'section',undefined,'b16-child-actions');
  section.setAttribute('aria-label',t('Subcategory budget actions','子分类预算操作','အမျိုးအစားခွဲ ဘတ်ဂျက်')); 
  if(pending()||result?.status!=='ready')add(section,'h3',t('Subcategory budget status','子分类预算状态','အမျိုးအစားခွဲ ဘတ်ဂျက်'));
  const active=()=>!disposed&&ticket===epoch&&host.contains(section)&&!busy;
  function action(label,fn){const b=add(section,'button',label,'btn');b.type='button';b.addEventListener('click',async()=>{if(!active()||b.disabled||tree?.parentDirty?.())return;busy=true;b.disabled=true;let r;try{r=await fn()}catch{r={status:'unavailable'}}finally{busy=false}if(disposed||ticket!==epoch)return;try{draw(pending()?null:editor.read(),r?.status||'unavailable');}catch{releaseParentGuard();tree?.dispose();tree=null;host.replaceChildren()}});return b}
  if(pending()){
   const b=add(section,'button',t('Review saved budget','核对云端预算','သိမ်းထားသော ဘတ်ဂျက် စစ်ဆေးရန်'),'btn');b.type='button';b.disabled=typeof recover!=='function';
   b.addEventListener('click',async()=>{if(!active()||b.disabled)return;busy=true;b.disabled=true;try{const r=await recover();if(disposed||ticket!==epoch)return;if(r.status==='confirmed'){busy=false;draw(editor.read(),'confirmed');return}if(r.reviewId&&r.row){const details=add(section,'pre',JSON.stringify({month:r.month,currency:r.row.currency,monthly:r.row.monthly_amount,expense:r.row.category_budgets,personal:r.row.personal_category_budgets,allocations:r.row.m004_child_budget?.allocations},null,2));details.style.whiteSpace='pre-wrap';details.style.overflowWrap='anywhere';add(section,'p',t('Review current cloud values. Acknowledgement does not retry the save.','核对当前云端数据，确认不会重新提交。','လက်ရှိဒေတာ စစ်ဆေးပါ။'));action(t('Acknowledge reviewed values','确认已核对','စစ်ဆေးပြီး'),()=>accept(r.reviewId));}else {add(section,'p',t('Review unavailable. Check again without resubmitting.','暂时无法核对，可再次查询，但不要重新保存。','စစ်ဆေး၍ မရသေးပါ။ ထပ်မံစစ်ဆေးပါ။'));b.disabled=false}}catch{if(!disposed&&ticket===epoch){add(section,'p',t('Review unavailable. Check again without resubmitting.','暂时无法核对，可再次查询，但不要重新保存。','စစ်ဆေး၍ မရသေးပါ။ ထပ်မံစစ်ဆေးပါ။'));b.disabled=false}}finally{busy=false}});
   return;
  }
  if(result?.status==='rebase-required'&&typeof rebase==='function'){action(t('Restore category budget binding','恢复分类预算关联','ဘတ်ဂျက် ပြန်ချိတ်ရန်'),rebase);return;}
  if(notice){const n=add(section,'p',notice);n.setAttribute('role','status')}
  if(result?.status!=='ready'||!Array.isArray(result.view?.groups)){add(section,'p',t('Budget unavailable. Reload saved parent budget.','预算暂不可用，请重新读取已保存父分类预算。','ဘတ်ဂျက် မရနိုင်ပါ။ သိမ်းထားသော ဘတ်ဂျက် ပြန်ဖတ်ပါ။'));return}
  const v=result.view,source=result.sourceCurrency,display=v.currency;
  const fmt=n=>Number.isFinite(n)?new Intl.NumberFormat('en',{maximumFractionDigits:2}).format(n)+' '+display:'—';
  const guardHint=add(section,'p',t('Save or discard the subcategory draft before changing the parent budget or month.','请先保存或放弃子分类草稿，再修改父预算或月份。','အမျိုးအစားခွဲ မူကြမ်းကို အရင် သိမ်းပါ သို့မဟုတ် ပယ်ဖျက်ပါ။'),'budget-method-v110');
  guardHint.hidden=true;guardHint.setAttribute('role','status');
  tree=mountBudgetTreeB01({doc,view:v,month:result.month,sourceCurrency:source,sourceMonthly,translate:t,active,expanded,draftState,canEdit:()=>!pending()&&!busy&&typeof save==='function',saveChild:async (intent,report)=>{
   if(!active()||pending()||tree?.parentDirty?.()||typeof save!=='function')return;
   let request;try{const out=editor.edit(intent);if(out.status==='ready')request=editor.takeIntent?.();}catch{}
   if(!request){editor.reset();report(t('Invalid amount or parent limit exceeded. Check the saved budget.','金额无效或超过父分类额度，请核对已保存预算。','ပမာဏ မမှန်ပါ။ မိဘ ဘတ်ဂျက်ကို စစ်ဆေးပါ။'));return;}
   const submittedDraft=draftState.value;
   busy=true;tree.syncControls();report(t('Saving…','保存中…','သိမ်းဆည်းနေသည်…'));
   let r;try{r=await save(request)}catch{r={status:'unavailable'}}finally{busy=false}
   if(r?.status==='confirmed'&&draftState.value===submittedDraft)draftState.value=null;
   if(disposed||ticket!==epoch)return;
   if(pending()||r?.status==='confirmed'){try{draw(pending()?null:editor.read(),r?.status==='confirmed'?t('Budget saved.','预算已保存。','ဘတ်ဂျက် သိမ်းပြီးပါပြီ။'):'')}catch{releaseParentGuard();tree?.dispose();tree=null;host.replaceChildren()}return}
   tree.syncControls();
   const failure={
    'mfa-required':t('MFA verification required. Complete your existing account security verification before saving.','需要 MFA 验证。完成现有账户安全验证后才能保存。','MFA အတည်ပြုရန် လိုအပ်သည်။'),
    'assurance-unavailable':t('Security verification unavailable. Check the current session.','安全验证暂不可用，请核对当前会话。','လုံခြုံရေး အတည်ပြုမှု မရနိုင်ပါ။'),
    'session-unavailable':t('Session unavailable. Sign in again before saving.','会话不可用，请重新登录后保存。','ပြန်လည် ဝင်ရောက်ပါ။'),
    'budget-read-unavailable':t('Saved budget could not be read. Refresh before editing.','无法读取已保存预算，请刷新后编辑。','သိမ်းထားသော ဘတ်ဂျက်ကို ပြန်ဖတ်ပါ။'),
    'config-read-unavailable':t('Category configuration could not be read. Refresh before editing.','无法读取分类配置，请刷新后编辑。','အမျိုးအစားများ ပြန်ဖတ်ပါ။'),
    conflict:t('Budget or category version changed. Refresh and review before saving.','预算或分类版本已变化，请刷新核对后保存。','ဘတ်ဂျက် ပြောင်းလဲသွားသည်။'),
    'rebase-required':t('Category budget binding needs review. Refresh before editing.','分类预算关联需要核对，请刷新后编辑。','ဘတ်ဂျက် ချိတ်ဆက်မှု စစ်ဆေးပါ။'),
    'confirmed-context-changed':t('Save confirmed in the cloud. Refresh to read the saved value; do not submit again.','云端保存已确认，请刷新读取金额，不要重复提交。','သိမ်းပြီးပါပြီ။ ပြန်ဖတ်ပါ။'),
    busy:t('Another budget operation is running.','另一个预算操作正在执行。','ဘတ်ဂျက် လုပ်ဆောင်နေသည်။'),
    unverified:t('Budget protection could not verify this change. Refresh and review.','预算保护未能核验此修改，请刷新核对。','ဘတ်ဂျက် စစ်ဆေးရန် လိုသည်။')
   };
   const message=failure[r?.status]||t('Save not confirmed. Check the saved budget before trying again.','保存未确认，请先核对已保存金额。','သိမ်းဆည်းမှု မအတည်ပြုရသေးပါ။');
   report(message);
   try{doc.defaultView?.MMHUI?.toast?.(message,{title:'Budget',type:r?.status==='confirmed-context-changed'?'success':'warn',duration:5500});}catch{}
  }});
  if(!tree.attached()){
   tree=null;editor.reset();fallback=rows();
   add(section,'p',t('Category layout is not verified. Subcategory editing is disabled until the budget is refreshed.','分类布局尚未核对，刷新预算前暂停子分类编辑。','ဘတ်ဂျက်ကို ပြန်ဖတ်ပါ။'));
   return;
  }
  add(section,'p',t('Parent totals include children. Save each edited subcategory in its row.','父分类金额已包含子分类，请在修改的分类行直接保存。','မိဘ ဘတ်ဂျက်တွင် အမျိုးအစားခွဲ ပါဝင်သည်။'),'budget-method-v110');
  releaseParentGuard=mountBudgetParentActionGuard({page:doc.getElementById('budget'),hasDraft:()=>busy||!!tree?.hasDraft?.(),notice:()=>{guardHint.hidden=false}});
 }
 function refresh(){if(disposed||busy)return;try{draw(pending()?null:editor.read())}catch{releaseParentGuard();tree?.dispose();tree=null;editor.reset();host.replaceChildren()}}
 refresh();return Object.freeze({refresh,attached:()=>tree?tree.attached():!fallback||(()=>{const now=rows();return now.length===fallback.length&&now.every((n,i)=>n===fallback[i])})(),integrated:()=>!!tree&&tree.attached(),dispose(){disposed=true;epoch++;releaseParentGuard();tree?.dispose();tree=null;editor.reset();host.replaceChildren()}});
}

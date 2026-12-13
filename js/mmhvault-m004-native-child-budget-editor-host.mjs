/* Candidate editor UI, default closed. No direct network access.
 * Saving and recovery delegate only to explicitly supplied callbacks. */
import {mountBudgetTreeB01,mountBudgetParentActionGuard} from './mmhvault-budget-tree-b01.mjs?v=budget-b16';
function formatBudgetIncomeShare(amount,income){
 if(!Number.isFinite(amount)||!Number.isFinite(income)||income<=0||!Number.isFinite(amount/income))return '—';
 return new Intl.NumberFormat('en',{style:'percent',maximumFractionDigits:1}).format(amount/income);
}
export function mountNativeChildBudgetEditor({enabled=false,host,editor,translate,save,rebase,pending=()=>false,recover,accept,sourceMonthly}={}){
 const off=()=>Object.freeze({refresh(){},dispose(){}});
 if(enabled!==true||!host?.ownerDocument||typeof editor?.read!=='function'||typeof translate!=='function')return off();
 const doc=host.ownerDocument,t=translate;
 let disposed=false,epoch=0,busy=false,tree=null,fallback=null,releaseParentGuard=()=>{};
 const rows=()=>[...doc.querySelectorAll("#budgetCategoryListV110>[data-budget-category],#budgetPersonalListM003>[data-budget-personal]")];
 const expanded=new Map();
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
  let saveControl=null;
  const guardHint=add(section,'p',t('Save or discard the subcategory draft before changing the parent budget or month.','请先保存或放弃子分类草稿，再修改父预算或月份。','အမျိုးအစားခွဲ မူကြမ်းကို အရင် သိမ်းပါ သို့မဟုတ် ပယ်ဖျက်ပါ။'),'budget-method-v110');
  guardHint.hidden=true;guardHint.setAttribute('role','status');
  tree=mountBudgetTreeB01({doc,view:v,month:result.month,sourceCurrency:source,sourceMonthly,translate:t,active,expanded,canEdit:()=>!pending(),onParentDirty:dirty=>{if(saveControl)saveControl.disabled=dirty||!result.draft||typeof save!=='function'},preview:intent=>{
   if(!active()||pending()||tree?.parentDirty?.())return;
   const out=editor.edit(intent);
   if(out.status==='ready')draw(out,t('Draft updated, not saved.','草稿已更新，尚未保存。','မူကြမ်း ပြင်ဆင်ပြီး မသိမ်းရသေးပါ။'));
   else draw(editor.read(),t('Allocation invalid or budget changed. Review the parent limit.','额度无效或预算已变化，请核对父分类额度。','ဘတ်ဂျက် ပြောင်းလဲသွားသည် သို့မဟုတ် ပမာဏ မမှန်ပါ။'));
  }});
  if(!tree.attached()){
   tree=null;editor.reset();fallback=rows();
   add(section,'p',t('Category layout is not verified. Subcategory editing is disabled until the budget is refreshed.','分类布局尚未核对，刷新预算前暂停子分类编辑。','ဘတ်ဂျက်ကို ပြန်ဖတ်ပါ။'));
   return;
  }
  add(section,'p',t('Parent totals include children. Preview a change before saving.','父分类金额已包含子分类，请预览修改后保存。','မိဘ ဘတ်ဂျက်တွင် အမျိုးအစားခွဲ ပါဝင်သည်။'),'budget-method-v110');
  releaseParentGuard=mountBudgetParentActionGuard({page:doc.getElementById('budget'),hasDraft:()=>!!result.draft,notice:()=>{guardHint.hidden=false}});
  const saveButton=action(t('Save subcategory budget','保存子分类预算','အမျိုးအစားခွဲ ဘတ်ဂျက် သိမ်းရန်'),()=>{const intent=editor.takeIntent?.();return intent&&typeof save==='function'?save(intent):{status:'unavailable'}});saveControl=saveButton;saveButton.disabled=tree.parentDirty()||!result.draft||typeof save!=='function';
  const cancel=add(section,'button',t('Discard draft','放弃草稿','မူကြမ်း ပယ်ဖျက်ရန်'),'btn');cancel.type='button';cancel.addEventListener('click',()=>{if(active()&&host.contains(cancel)){editor.reset();refresh()}});
 }
 function refresh(){if(disposed||busy)return;try{draw(pending()?null:editor.read())}catch{releaseParentGuard();tree?.dispose();tree=null;editor.reset();host.replaceChildren()}}
 refresh();return Object.freeze({refresh,attached:()=>tree?tree.attached():!fallback||(()=>{const now=rows();return now.length===fallback.length&&now.every((n,i)=>n===fallback[i])})(),integrated:()=>!!tree&&tree.attached(),dispose(){disposed=true;epoch++;releaseParentGuard();tree?.dispose();tree=null;expanded.clear();editor.reset();host.replaceChildren()}});
}

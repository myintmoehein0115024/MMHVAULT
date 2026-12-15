/* R81: modal save confirmation and single-selection verified currency conversion; unchanged R53 controller. */
import {mountBudgetPreviewB25} from './mmhvault-budget-b25-preview.mjs?v=b28-r83';
import {projectLeafBudgetB24} from './mmhvault-budget-b24-leaf-rollup-candidate.mjs?v=b28-r11';
import {budgetMappingIssuesR59} from './mmhvault-budget-b28-r59-mapping-diagnostics.mjs?v=b28-r59';
import {previewBudgetCurrencyR60} from './mmhvault-budget-b28-r60-currency-preview.mjs?v=b28-r80';
export function mountBudgetPageB28({host,controller,current,scope,reload,translate=(en)=>en,locale='en',retainedView=null}={}){
 if(!host?.ownerDocument||!controller||typeof current!=='function')return null;
 const doc=host.ownerDocument,t=translate,live=()=>!disposed&&current()===true;
 let disposed=false,busy=false,preview=null,epoch=0,phase='waiting',review=null,pendingMatch=false,legacy=false,checking=false,checkTimer=0,retained=null;
 const matchesPending=p=>{try{const s=scope?.();return s?.month===p.month&&(p.kind==='currency'||s?.currency===p.currency)}catch{return false}};
 function pendingMessage(p){pendingMatch=matchesPending(p);phase='pending';message((pendingMatch?t('Previous save is unconfirmed. Check the saved result.','上一次保存尚未确认，请查询保存结果。','ယခင်သိမ်းဆည်းမှုကို အတည်မပြုရသေးပါ။ ရလဒ် စစ်ဆေးပါ။'):t('Select the pending month and currency before checking the saved result.','请先选择待确认记录的月份与币种，再查询保存结果。','ဆိုင်းငံ့ထားသည့် လနှင့် ငွေကြေးကို ရွေးပါ။'))+' · '+p.month+' · '+p.currency)}
 const add=(parent,tag,cls,txt)=>{const el=doc.createElement(tag);if(cls)el.className=cls;if(txt!==undefined)el.textContent=txt;parent.append(el);return el};
 host.replaceChildren();
 const status=add(host,'p','b28-status',t('Checking saved budget…','正在检查已保存预算…','ဘတ်ဂျက်ကို စစ်ဆေးနေသည်…'));status.setAttribute('role','status');
 const fieldset=add(host,'fieldset','b28-draft');add(fieldset,'legend','b28-sr',t('Budget amounts','预算金额','ဘတ်ဂျက် ပမာဏ'));
 const area=add(fieldset,'div','b28-preview-area'),mappingBox=add(host,'section','b28-review'),reviewBox=add(host,'section','b28-review'),actions=add(host,'div','b28-actions');
 host.insertBefore(mappingBox,fieldset);mappingBox.hidden=true;
 const currencyBox=add(host,'section','b28-review');host.insertBefore(currencyBox,fieldset);currencyBox.hidden=true;
 currencyBox.setAttribute('aria-label',t('Saved budget currency preview','已保存预算币种预览','သိမ်းထားသော ဘတ်ဂျက် ငွေကြေး အစမ်းကြည့်ရန်'));
 const confirmDialog=add(host,'dialog','b28-confirm-dialog mmh-notice-r30');
 confirmDialog.setAttribute('aria-label',t('Confirm budget save','确认保存预算','ဘတ်ဂျက် သိမ်းရန် အတည်ပြုပါ'));
 const header=add(confirmDialog,'header','mmh-r30-head');
 const back=add(header,'button','mmh-r30-back',t('‹ Back','‹ 返回','‹ နောက်သို့'));
 add(header,'h3','',t('Confirm budget save','确认保存预算','ဘတ်ဂျက် သိမ်းရန် အတည်ပြုပါ'));
 const dismiss=add(header,'button','mmh-r30-close','×');
 dismiss.setAttribute('aria-label',t('Close','关闭','ပိတ်ရန်'));back.type=dismiss.type='button';
 const cancelNotice=()=>{if(live()&&!busy&&phase==='ready-confirm')cancel.click()};
 back.addEventListener('click',cancelNotice);dismiss.addEventListener('click',cancelNotice);
 confirmDialog.addEventListener('cancel',e=>{e.preventDefault();cancelNotice()});
 const button=(label,fn,primary=false)=>{const b=add(actions,'button','btn'+(primary?' primary':''),label);b.type='button';b.addEventListener('click',()=>{void fn()});return b};
 const save=button(t('Save Budget','保存预算','ဘတ်ဂျက် သိမ်းရန်'),()=>begin(),true);
 const accept=button(t('Confirm values for review','确认金额并核对','ပမာဏ အတည်ပြုရန်'),()=>localReview(),true);
 const commit=button(t('Confirm and save','确认保存','အတည်ပြုပြီး သိမ်းရန်'),()=>submit(),true);
 const cancel=button(t('Cancel','取消','မလုပ်တော့ပါ'),()=>{if(!live()||busy)return;controller.cancel();review=null;phase='ready';show();message(t('Review cancelled. No budget was saved.','已取消确认，未保存预算。','ပယ်ဖျက်ပြီးပါပြီ။')+(legacy?' '+t('Review the old budget before editing.','编辑前请先核对旧版预算。','မူလ ဘတ်ဂျက်ကို စစ်ဆေးပါ။'):''))});
 const recover=button(t('Check saved result','查询保存结果','သိမ်းဆည်းမှု စစ်ဆေးရန်'),()=>recoverResult());
 const check=button(t('Check again','重新检查','ထပ်မံစစ်ဆေးရန်'),()=>phase==='saved-refresh'?reloadSaved():refresh());
 function message(s){if(live()){status.textContent=s;status.hidden=false}}
 function show(){
  if(!live())return;if(!checking&&retained){retained.remove();retained=null}status.classList.toggle('mmh-local-loading-v2115',checking);status.classList.toggle('b28-loading-r83',checking);host.setAttribute('aria-busy',String(checking));fieldset.disabled=busy||checking||!['ready','mapping-blocked','readonly'].includes(phase);mappingBox.hidden=phase!=='mapping-blocked';save.textContent=legacy?t('Review to enable editing','核对并开启编辑','ပြင်ဆင်နိုင်ရန် စစ်ဆေးပါ'):t('Save Budget','保存预算','ဘတ်ဂျက် သိမ်းရန်');commit.textContent=phase==='server-review'?t('Confirm conversion','确认转换','ပြောင်းလဲမှု အတည်ပြုရန်'):t('Confirm and save','确认保存','အတည်ပြုပြီး သိမ်းရန်');fieldset.hidden=!preview||['pending','blocked','waiting','saved-refresh'].includes(phase);
  const modal=phase==='ready-confirm'&&typeof confirmDialog.showModal==='function';
  const actionsOnTop=legacy||!['ready','ready-confirm','currency-auto'].includes(phase);
  if(modal){if(actions.parentElement!==confirmDialog)confirmDialog.append(reviewBox,actions)}
  else{
   if(confirmDialog.open)confirmDialog.close();
   if(actionsOnTop&&actions.nextElementSibling!==fieldset){host.insertBefore(reviewBox,fieldset);host.insertBefore(actions,fieldset)}
   else if(!actionsOnTop&&host.lastElementChild!==actions){host.append(reviewBox,actions)}
  }
  if(busy||phase!=='ready')currencyBox.hidden=true;
  reviewBox.hidden=!['local-review','currency-local','server-review','ready-confirm'].includes(phase);
  save.hidden=phase!=='ready';accept.hidden=!['local-review','currency-local'].includes(phase);commit.hidden=!['server-review','ready-confirm'].includes(phase);cancel.hidden=!['local-review','currency-local','server-review','ready-confirm'].includes(phase);
  recover.hidden=phase!=='pending';check.hidden=checking||!['pending','blocked','waiting','readonly','mapping-blocked','saved-refresh'].includes(phase);check.textContent=phase==='saved-refresh'?t('Reload saved budget','刷新已保存预算','သိမ်းထားသော ဘတ်ဂျက် ပြန်ဖွင့်ရန်'):t('Check again','重新检查','ထပ်မံစစ်ဆေးရန်');
  for(const b of [save,accept,commit,cancel,recover,check,back,dismiss])b.disabled=busy||checking;recover.disabled=busy||!pendingMatch;
  if(modal&&!confirmDialog.open){try{confirmDialog.showModal();cancel.focus()}catch{host.append(reviewBox,actions)}}
 }
 function displayReview(binding,server=false){
  reviewBox.replaceChildren();add(reviewBox,'h3',null,server?t('Server review verified','服务器核对完成','ဆာဗာ စစ်ဆေးပြီး'):t('Review existing budget','核对现有预算','မူလ ဘတ်ဂျက် စစ်ဆေးရန်'));
  const p=controller.readPreview()?.projection;const money=x=>Number.isSafeInteger(x)?new Intl.NumberFormat(locale,{minimumFractionDigits:2,maximumFractionDigits:2}).format(x/100)+' '+(p?.currency||''):'—';
  for(const [label,key] of [[t('Expense','支出','အသုံးစရိတ်'),'expenseMinor'],[t('Personal','个人','ကိုယ်ရေးကိုယ်တာ'),'personalMinor'],[t('Total','合计','စုစုပေါင်း'),'monthlyMinor']]){
   const row=add(reviewBox,'div','b28-review-row');add(row,'span',null,label);add(row,'strong',null,money(binding.before?.[key])+' → '+money(binding.after?.[key]));
  }
  if(binding.issues.length){const list=add(reviewBox,'ul','b28-review-issues');for(const issue of binding.issues){const li=add(list,'li');add(li,'span',null,issue.action==='discard-archived-budget'?t('Archived planned budget (remove)','归档预计预算（移除）','သိမ်းဆည်းထားသော ဘတ်ဂျက်'):String(issue.name||issue.kind));add(li,'strong',null,money(issue.savedMinor)+' → '+money(issue.childMinor));}}
  if(binding.issues.some(x=>x.action==='discard-archived-budget'))add(reviewBox,'p','b25-note',t('Only archived planned budget amounts are removed. Historical transactions and actual spending are not changed.','仅移除归档分类的预计预算金额，历史交易与实际支出保持不变。','အမှန်တကယ် အသုံးစရိတ် မှတ်တမ်းများ မပြောင်းလဲပါ။'));
  add(reviewBox,'p','b25-note',server?t('Confirm the reviewed conversion. After the saved result is verified, the leaf amounts can be edited.','请确认已核对的转换。保存结果确认后，才可编辑末级预算。','ပြောင်းလဲမှု အတည်ပြုပြီးမှ ပမာဏကို ပြင်နိုင်ပါသည်။'):t('Check every difference. Archived or unmapped amounts cannot be silently discarded.','请核对所有差额；已归档或未映射金额不会被静默丢弃。','ကွာခြားချက်များကို စစ်ဆေးပါ။'));
 }
 function showMappingIssues(){
  const c=controller.readPreview();
  if(!c||c.current?.()!==true)return false;
  const issues=budgetMappingIssuesR59(projectLeafBudgetB24({projection:c.projection,budget:c.budget,edits:[]}));
  if(!issues?.length)return false;
  // Only verified legacy archive issues may proceed to the explicit conversion review.
  // Missing/ambiguous mappings and already-converted budgets remain fail-closed.
  if(legacy&&issues.every(x=>['archived-category','archived-allocation'].includes(x.kind)))return false;
  mappingBox.replaceChildren();add(mappingBox,'h3',null,t('Saved budgets that need attention','需要处理的已保存预算','စစ်ဆေးရန် ဘတ်ဂျက်များ'));
  const money=n=>new Intl.NumberFormat(locale,{minimumFractionDigits:2,maximumFractionDigits:2}).format(n/100)+' '+c.projection.currency;
  const labels={
   'archived-category':t('Archived category','已归档分类','သိမ်းထားသော အမျိုးအစား'),
   'archived-allocation':t('Archived subcategory','已归档子分类','သိမ်းထားသော အမျိုးအစားခွဲ'),
   'unmapped-category':t('Missing category','未映射分类','မတွေ့သော အမျိုးအစား'),
   'unmapped-or-ambiguous-category':t('Missing or ambiguous mapping','未映射或重名分类','အမျိုးအစား မရှင်းလင်းပါ')
  };
  for(const issue of issues){
   const row=add(mappingBox,'div','b28-review-row'),info=add(row,'div');
   add(info,'strong',null,issue.group+' · '+issue.path);add(info,'div','b25-note',labels[issue.kind]);add(row,'strong',null,money(issue.savedMinor));
  }
  add(mappingBox,'p','b25-note',t('To keep saved amounts safe, review these categories in Transactions → Manage. Restore a category only if it is the original one. Return here and select Check again. Missing or ambiguous mappings need explicit resolution; no amount has been moved or deleted.','为保护原金额，请在 Transactions → Manage 核对这些分类。仅在确认是原分类时恢复归档；返回后点击重新检查。未映射或重名分类需要明确处理，未转移或删除任何金额。','မူလပမာဏ မပျောက်စေရန် Manage တွင် စစ်ဆေးပြီး ပြန်စစ်ပါ။'));
  phase='mapping-blocked';message(t('Saved budget mapping needs attention. No changes were made.','已保存预算的分类映射需要处理，尚未修改任何数据。','ဘတ်ဂျက် အမျိုးအစားကို စစ်ဆေးပါ။'));show();return true;
 }
 function displayCurrencyReview(b,server=false){
  reviewBox.replaceChildren();
  add(reviewBox,'h3',null,t('Change budget currency','调整预算币种','ဘတ်ဂျက် ငွေကြေး ပြောင်းရန်')+' · '+b.source+' → '+b.target);
  const money=(n,c)=>new Intl.NumberFormat(locale,{minimumFractionDigits:2,maximumFractionDigits:2}).format(n/100)+' '+c;
  for(const [label,before,after] of [[t('Expense','支出','အသုံးစရိတ်'),Math.round(b.sourceValues.monthly_amount*100),Math.round(b.patch.monthly_amount*100)],[t('Personal','个人','ကိုယ်ရေးကိုယ်တာ'),b.beforeMinor-Math.round(b.sourceValues.monthly_amount*100),b.afterMinor-Math.round(b.patch.monthly_amount*100)],[t('Total','合计','စုစုပေါင်း'),b.beforeMinor,b.afterMinor]]){
   const row=add(reviewBox,'div','b28-review-row');add(row,'span',null,label);add(row,'strong',null,money(before,b.source)+' → '+money(after,b.target));
  }
  add(reviewBox,'p','b25-note',t('Exchange rate','转换汇率','ငွေလဲနှုန်း')+': 1 USD = '+b.sourceRate+' '+b.source+' · 1 USD = '+b.targetRate+' '+b.target);
  add(reviewBox,'p','b25-note',server?t('Review verified. Confirm to save the new currency and budget amounts. Transactions are unchanged.','服务器核对完成，确认保存新币种及预算金额。原始交易不变。','စစ်ဆေးပြီးပါပြီ။'):t('Only saved budget amounts are converted; original transactions are not changed.','仅转换已保存预算金额，原始交易不变。','မှတ်တမ်းများ မပြောင်းလဲပါ။'));
 }
 function previewCurrency(next,codes,rate){
  if(!live()||busy||phase!=='ready'||!preview?.ready())return false;
  const c=controller.readPreview();
  if(!c?.budget||c.current?.()!==true||next===c.projection.currency||!Array.isArray(codes)||!codes.includes(next))return false;
  const source=c.projection.currency;
  if(!legacy&&c.budget.budget_rollup_mode==='leaf-rollup-v1'){
   if(!preview.flush()){message(t('Check the edited amounts first.','请先检查编辑金额。','ပမာဏ စစ်ဆေးပါ။'));return true}
   let r;try{r=controller.prepareCurrency({target:next,codes,sourceRate:rate(source),targetRate:rate(next)})}catch{}
   if(r?.status==='currency-local'){phase='currency-auto';message(t('Converting budget currency…','正在转换预算币种…','ဘတ်ဂျက် ငွေကြေး ပြောင်းနေသည်…'));void convertCurrency(r.binding);return true}
   message(r?.status==='unsaved-changes'?t('Save or reload unsaved changes before changing currency.','请先保存或重新加载未保存的修改，再调整币种。','အရင် သိမ်းဆည်းပါ။'):t('Currency conversion unavailable. Check saved amounts and exchange rates.','暂无法转换币种，请检查已保存金额与汇率。','ငွေလဲနှုန်း စစ်ဆေးပါ။'));return true;
  }
  let result=null;
  // R66: legacy budgets with fully reconciled saved amounts can also be previewed safely.
  try{result=previewBudgetCurrencyR60({rollup:projectLeafBudgetB24({projection:c.projection,budget:c.budget,edits:[]}),source,target:next,codes,sourceRate:rate(source),targetRate:rate(next)})}catch{}
  currencyBox.replaceChildren();
  add(currencyBox,'h3',null,t('Saved budget currency preview','已保存预算币种预览','သိမ်းထားသော ဘတ်ဂျက် ငွေကြေး အစမ်းကြည့်ရန်')+' · '+source+' → '+next);
  if(result?.status==='preview-ready'){
   const fmt=new Intl.NumberFormat(locale,{minimumFractionDigits:2,maximumFractionDigits:2});
   const money=(n,code)=>fmt.format(n/100)+' '+code;
   const totals=[...result.groups.map(g=>[g.group==='Expense'?t('Expense','支出','အသုံးစရိတ်'):t('Personal','个人','ကိုယ်ရေးကိုယ်တာ'),g.beforeMinor,g.afterMinor]),[t('Total','合计','စုစုပေါင်း'),result.beforeMinor,result.afterMinor]];
   for(const [label,before,after] of totals){const row=add(currencyBox,'div','b28-review-row');add(row,'span',null,label);add(row,'strong',null,money(before,source)+' → '+money(after,next))}
  }else add(currencyBox,'p','b25-note',legacy&&result?.reason==='mapping review required'?t('Review and confirm the old budget format before previewing another currency.','请先核对并确认旧版预算格式，再预览其他币种。','မူလ ဘတ်ဂျက်ပုံစံကို အရင် စစ်ဆေးပါ။'):t('Currency preview unavailable. Check the exchange rate and saved budget totals.','币种预览暂不可用，请核对汇率及已保存预算汇总。','ငွေလဲနှုန်းနှင့် ဘတ်ဂျက်ကို စစ်ဆေးပါ။'));
  add(currencyBox,'p','b25-note',t('Preview of saved values only, excluding unsaved edits. The saved currency and all amounts remain unchanged.','仅预览已保存金额，不包含未保存的编辑。原币种及所有金额保持不变。','သိမ်းထားသော ပမာဏကိုသာ ပြသပါသည်။ မူလငွေကြေးနှင့် ပမာဏ မပြောင်းပါ။'));
  const close=add(currencyBox,'button','btn',t('Close preview','关闭预览','အစမ်းကြည့်ခြင်း ပိတ်ရန်'));close.type='button';close.addEventListener('click',()=>{if(live())currencyBox.hidden=true});
  currencyBox.hidden=false;return true;
 }
 async function refresh(){
  if(!live()||busy||checking||phase==='saved-refresh')return;
  const e=++epoch;phase='waiting';checking=true;show();message(t('Checking saved budget…','正在检查已保存预算…','ဘတ်ဂျက်ကို စစ်ဆေးနေသည်…'));
  checkTimer=setTimeout(()=>{if(!live()||e!==epoch)return;checking=false;checkTimer=0;++epoch;phase='blocked';message(t('Budget verification timed out. Check again before editing.','预算核对超时，请重新检查后再编辑。','ဘတ်ဂျက် ပြန်စစ်ပါ။'));show()},15000);
  let p;try{p=await controller.pending()}catch{p={status:'storage-unavailable'}}if(!live()||e!==epoch)return;
  clearTimeout(checkTimer);checkTimer=0;checking=false;
  if(p.status==='pending'){pendingMessage(p);show();return}
  if(p.status!=='ready'||!controller.readPreview()){phase='blocked';message(t('Budget or secure browser storage unavailable. No write allowed.','预算或安全浏览器存储暂不可用，已禁止写入。','ဘတ်ဂျက် သို့မဟုတ် သိုလှောင်မှု မရရှိနိုင်ပါ။'));show();return}
  if(!preview)preview=mountBudgetPreviewB25({host:area,read:controller.readPreview,calculate:controller.calculate,locale,translate:t});else preview.refresh();
  legacy=controller.readPreview()?.budget?.budget_rollup_mode==='legacy';if(preview?.ready()&&showMappingIssues())return;phase=!preview?.ready()?'blocked':!legacy&&preview.status()!=='preview-ready'?'readonly':'ready';message(phase==='ready'?(legacy?t('This month uses the old budget format. Select Review to enable editing above the table, check the amounts and confirm the one-time format conversion before editing.','本月为旧版预算。请点击表格上方「核对并开启编辑」，核对金额并确认一次性格式转换后即可编辑。','ဤလ ဘတ်ဂျက်ပုံစံဟောင်းကို စစ်ဆေးပြီး ပြောင်းလဲမှသာ ပြင်နိုင်ပါသည်။'):t('Edit the amounts in the Budget column. Parent totals are automatic.','直接编辑预算列金额，父级自动汇总。','ဘတ်ဂျက် ပမာဏကို ပြင်ပါ။')):phase==='readonly'?t('Saved budget totals need reconciliation. Editing is locked to protect existing amounts.','已保存预算汇总需要核对，为保护原金额暂不可编辑。','မူလ ပမာဏကို ကာကွယ်ရန် ပြင်ဆင်မှု ပိတ်ထားသည်။'):t('Budget unavailable.','预算暂不可用。','ဘတ်ဂျက် မရရှိနိုင်ပါ။'));if(phase==='ready'&&!legacy)status.hidden=true;show();
 }
 async function run(fn,done){
  if(!live()||busy)return;busy=true;++epoch;show();
  try{const r=await fn();if(live())await done(r)}catch{if(live()){phase='blocked';message(t('Unable to verify the operation. Check the saved result before another save.','无法确认操作，请先核对保存结果。','သိမ်းဆည်းမှုကို စစ်ဆေးပါ။'))}}finally{busy=false;if(live())show()}
 }
 function begin(){
  if(!live()||busy||phase!=='ready')return;
  if(!preview?.flush()){message(t('Check the budget amounts and current data before saving.','请检查预算金额与当前数据后再保存。','ဘတ်ဂျက် ပမာဏကို စစ်ဆေးပါ။'));return}
  const r=controller.prepare();
  if(r.status==='local-review'){review=r.binding;phase='local-review';displayReview(review);show()}
  else if(r.status==='ready'){phase='ready-confirm';reviewBox.replaceChildren();add(reviewBox,'p','mmh-r30-message',t('Save these leaf budgets for the selected month?','确认保存当前月份的预算金额？','ဤလ ဘတ်ဂျက်ကို သိမ်းမလား။'));show()}
  else if(r.status==='mapping-review-required'&&showMappingIssues())return;
  else message(r.status==='mapping-review-required'?t('Resolve archived or unmapped saved amounts first. No conversion was made.','请先处理已归档或未映射金额，尚未转换预算。','မူလ ပမာဏကို ပြန်စစ်ပါ။'):t('No valid changes or current budget unavailable.','没有有效修改或当前预算不可用。','ပြောင်းလဲမှု မရှိပါ။'));
 }
 function localReview(){
  if(phase!=='local-review'||!review||review.issues.some(x=>x.hard))return;
  const binding=review,decisions=binding.issues.map(x=>({issueId:x.issueId,action:x.action||'accept-leaf-total',savedMinor:x.savedMinor,childMinor:x.childMinor}));
  return run(()=>controller.reviewConversion({binding,decisions,confirm:true}),r=>{if(r.status==='server-review'){phase='server-review';displayReview(binding,true)}else{review=null;phase='ready';message(t('Review not confirmed. Check current budget before continuing.','核对未确认，请检查当前预算后继续。','စစ်ဆေးမှု အတည်မပြုရသေးပါ။'))}})
 }
 function submit(){
  if(!['ready-confirm','server-review'].includes(phase))return;
  return run(()=>controller.submit({confirm:true}),finishSubmit)
 }
 function convertCurrency(binding){
  return run(async()=>{
   const verified=await controller.reviewCurrency({binding,confirm:true});
   if(!live()||verified.status!=='server-review')return {status:'currency-review-failed'};
   return controller.submit({confirm:true});
  },async r=>{
   if(r.status==='currency-review-failed'){controller.cancel();phase='ready';message(t('Currency conversion could not be verified. Saved budget unchanged.','币种转换核对失败，已保存预算未变更。','ငွေကြေး ပြောင်းလဲမှု မအောင်မြင်ပါ။'));return}
   await finishSubmit(r);
  });
 }
 async function finishSubmit(r){
   review=null;if(['saved','saved-refresh-required'].includes(r.status)){phase='saved-refresh';message(t('Save verified. Reload the saved budget before editing again.','保存与回执已确认，请刷新已保存预算后继续编辑。','သိမ်းဆည်းပြီးပါပြီ။ ပြန်ဖွင့်ပါ။'))}
   else {phase='blocked';message(t('Save not confirmed. Check again before editing or saving.','保存尚未确认，请重新检查后再编辑或保存。','ထပ်မသိမ်းမီ ရလဒ် စစ်ဆေးပါ။'))}
   const p=await controller.pending();if(!live())return;if(p.status==='pending')pendingMessage(p);else if(!['saved','saved-refresh-required'].includes(r.status)&&p.status==='ready'&&['confirmation-required','review-expired','closed','unavailable','busy','pending-or-conflict'].includes(r.status)){phase='waiting';message(t('Save was not confirmed. Check again before editing.','未确认保存，请重新检查后编辑。','ပြန်လည်စစ်ဆေးပါ။'))}
 }
 function reloadSaved(){
  if(!live()||busy||phase!=='saved-refresh'||typeof reload!=='function')return;
  return run(async()=>{try{await reload()}catch{}},()=>{if(live())message(t('Saved budget has not refreshed yet. Reload again before editing.','已保存预算尚未刷新，请重新加载后再编辑。','ဘတ်ဂျက် ပြန်ဖွင့်ပြီးမှ ပြင်ပါ။'))});
 }
 function recoverResult(){
  if(phase!=='pending'||!pendingMatch)return;
  return run(()=>controller.recover(),r=>{if(r.status==='saved'||r.status==='saved-refresh-required'){phase='saved-refresh';message(t('Saved receipt verified. Reload the saved budget.','保存回执已确认，请刷新已保存预算。','သိမ်းဆည်းမှု အတည်ပြုပြီးပါပြီ။'))}else if(r.status==='nothing-pending'){phase='waiting';message(t('No pending marker. Check again before editing.','没有待确认标记，请重新检查后编辑。','စစ်ဆေးရန် မှတ်တမ်းမရှိပါ။'))}else{phase='pending';message(t('Result still unconfirmed. No new write was sent.','结果仍未确认，没有发送新的写入请求。','ရလဒ်ကို အတည်မပြုရသေးပါ။'))}})
 }
 show();if(retainedView){retained=retainedView;host.insertBefore(retained,fieldset)}void refresh();return Object.freeze({refresh,previewCurrency,dispose(){disposed=true;epoch++;clearTimeout(checkTimer);checking=false;host.removeAttribute('aria-busy');preview?.dispose();if(confirmDialog.open)confirmDialog.close();controller.dispose();host.replaceChildren()},busy:()=>busy});
}

/* Candidate editor UI, default closed. No direct network access.
 * Saving and recovery delegate only to explicitly supplied callbacks. */
function formatBudgetIncomeShare(amount,income){
 if(!Number.isFinite(amount)||!Number.isFinite(income)||income<=0||!Number.isFinite(amount/income))return '—';
 return new Intl.NumberFormat('en',{style:'percent',maximumFractionDigits:1}).format(amount/income);
}
export function mountNativeChildBudgetEditor({enabled=false,host,editor,translate,save,rebase,pending=()=>false,recover,accept}={}){
 const off=()=>Object.freeze({refresh(){},dispose(){}});
 if(enabled!==true||!host?.ownerDocument||typeof editor?.read!=='function'||typeof translate!=='function')return off();
 const doc=host.ownerDocument,t=translate;
 let disposed=false,epoch=0,busy=false;
 const add=(p,tag,text,cls)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;p.append(n);return n};
 function draw(result,notice=''){
  if(disposed)return;
  const ticket=++epoch;host.replaceChildren();
  const section=add(host,'section',undefined,'budget-panel-v110');
  add(section,'h2',t('Subcategory budget editor','子分类预算编辑','အမျိုးအစားခွဲ ဘတ်ဂျက် ပြင်ဆင်ရန်'));
  add(section,'p',t('Save one allocation at a time. Parent totals include children.','每次保存一个子分类额度，父分类金额已包含子分类。','တစ်ကြိမ်လျှင် ဘတ်ဂျက်တစ်ခု သိမ်းပါ။'),'budget-method-v110');
  const active=()=>!disposed&&ticket===epoch&&host.contains(section)&&!busy;
  function action(label,fn){const b=add(section,'button',label,'btn');b.type='button';b.addEventListener('click',async()=>{if(!active()||b.disabled)return;busy=true;b.disabled=true;let r;try{r=await fn()}catch{r={status:'unavailable'}}finally{busy=false}if(disposed||ticket!==epoch)return;try{draw(pending()?null:editor.read(),r?.status||'unavailable');}catch{host.replaceChildren()}});return b}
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
  let count=0;
  for(const g of v.groups){
   if(!g.rows?.some(r=>r.roots?.some(root=>root.children?.length)))continue;
   add(section,'h3',g.group);
   for(const r of g.rows){
    if(!r.roots?.some(root=>root.children?.length))continue;
    const box=add(section,'div',undefined,'budget-category-row-v110');
    add(box,'strong',r.name+' · '+fmt(r.planned));
    add(box,'small',t('Spent','已消费','သုံးစွဲပြီး')+' '+fmt(r.spent)+' · '+t('Remaining','剩余','ကျန်ငွေ')+' '+fmt(r.remaining));
    add(box,'small',t('Allocated','已分配','ခွဲဝေထားသော')+' '+fmt(r.childAllocated)+' · '+t('Unallocated','未分配','မခွဲဝေရသေးသော')+' '+fmt(r.childUnallocated));
    for(const root of r.roots){
     function walk(n,path){
      if(++count>2000||path.length>=64)throw Error('Invalid budget tree');
      const next=[...path,n.name],row=add(box,'div',undefined,'budget-category-copy-v110');
      const label=add(row,'label',next.join(' / ')+' · '+source+' ');
      const input=add(label,'input');input.type='text';input.inputMode='decimal';input.value=n.allocationMinor===null?'':String(n.allocationMinor/100);input.disabled=n.budgetEditable!==true;input.setAttribute('aria-label',next.join(' / ')+' '+source);
      add(row,'small',t('Spent','已消费','သုံးစွဲပြီး')+' '+fmt(n.spent)+' · '+t('Remaining','剩余','ကျန်ငွေ')+' '+fmt(n.remaining));
      add(row,'small',t('Budget / income','预算占收入','ဘတ်ဂျက် / ဝင်ငွေ')+' '+formatBudgetIncomeShare(n.planned,v.income)+' · '+t('Remaining / income','剩余占收入','ကျန်ငွေ / ဝင်ငွေ')+' '+formatBudgetIncomeShare(n.remaining,v.income));
      const preview=add(row,'button',t('Preview','预览','အစမ်းကြည့်ရန်'),'btn');preview.type='button';preview.disabled=input.disabled;
      preview.addEventListener('click',()=>{
       if(!active()||pending()||!host.contains(preview)||preview.disabled)return;
       const out=editor.edit({ids:root.ids,nodeId:n.id,amountText:input.value===''?'0':input.value});
       if(out.status==='ready')draw(out,t('Draft updated, not saved.','草稿已更新，尚未保存。','မူကြမ်း ပြင်ဆင်ပြီး မသိမ်းရသေးပါ။'));
       else draw(editor.read(),t('Allocation invalid or budget changed. Review the parent limit.','额度无效或预算已变化，请核对父分类额度。','ဘတ်ဂျက် ပြောင်းလဲသွားသည် သို့မဟုတ် ပမာဏ မမှန်ပါ။'));
      });
      for(const c of n.children)walk(c,next);
     }
     for(const n of root.children)walk(n,[]);
    }
   }
  }
  const saveButton=action(t('Save subcategory budget','保存子分类预算','အမျိုးအစားခွဲ ဘတ်ဂျက် သိမ်းရန်'),()=>{const intent=editor.takeIntent?.();return intent&&typeof save==='function'?save(intent):{status:'unavailable'}});saveButton.disabled=!result.draft||typeof save!=='function';
  const cancel=add(section,'button',t('Discard draft','放弃草稿','မူကြမ်း ပယ်ဖျက်ရန်'),'btn');cancel.type='button';cancel.addEventListener('click',()=>{if(active()&&host.contains(cancel)){editor.reset();refresh()}});
 }
 function refresh(){if(disposed||busy)return;try{draw(pending()?null:editor.read())}catch{editor.reset();host.replaceChildren()}}
 refresh();return Object.freeze({refresh,dispose(){disposed=true;epoch++;editor.reset();host.replaceChildren()}});
}

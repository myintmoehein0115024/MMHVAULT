/* Budget V2 presentation only. All amounts and identities come from the R55 editor.
 * Existing parent input nodes and existing save callbacks remain authoritative. */
export function mountBudgetTreeB01({doc,view,month,sourceCurrency,sourceMonthly,translate:t,active,saveChild,canEdit=()=>true,onParentDirty=()=>{},expanded=new Map(),draftState={value:null}}={}){
 const off=()=>({attached:()=>false,dispose(){}});
 if(!doc||!Array.isArray(view?.groups)||!/^\d{4}-(0[1-9]|1[0-2])$/.test(month||'')||typeof t!=='function')return off();
 const savedMonthly=typeof sourceMonthly==='number'||typeof sourceMonthly==='string'&&sourceMonthly.trim()!==''?Number(sourceMonthly):NaN;
 if(sourceCurrency!==view.currency||!Number.isFinite(savedMonthly)||savedMonthly<0)return off();
 const labels=[t('Category','分类','အမျိုးအစား'),t('Spent','已消费','သုံးစွဲပြီး'),t('Budget','预算','ဘတ်ဂျက်'),t('Remaining','剩余','ကျန်ငွေ'),t('Used %','使用率','အသုံးပြုမှု'),t('Budget / income','预算占收入','ဘတ်ဂျက် / ဝင်ငွေ'),t('Daily guide','每日参考','နေ့စဉ် လမ်းညွှန်')];
 const targets=[['Expense','budgetCategoryListV110','budgetCategory'],['Personal','budgetPersonalListM003','budgetPersonal']];
 const prepared=[];let count=0;
 // Verify the exact group/name mapping before altering existing DOM. Never infer by text or index.
 for(const [group,id,key] of targets){
  const g=view.groups.find(x=>x.group===group),list=doc.getElementById(id);
  if(!g||!list||!Array.isArray(g.rows))return off();
  const nodes=Array.from(list.children).filter(n=>Object.hasOwn(n.dataset,key));
  const by=new Map(nodes.map(n=>[n.dataset[key],n]));
  if(by.size!==nodes.length||by.size!==g.rows.length||g.rows.some(r=>!by.has(r.name)))return off();
  const seen=new Set();
  for(const r of g.rows){
   const row=by.get(r.name),copy=row.querySelector('.budget-category-copy-v110'),input=row.querySelector('.budget-category-input-v110');
   if(!copy||!input||!Array.isArray(r.roots)||seen.has(r.name))return off();seen.add(r.name);
   const visit=(n,d)=>{if(++count>2000||d>64||!Array.isArray(n.children)||typeof n.name!=='string')throw Error('Invalid tree');n.children.forEach(c=>visit(c,d+1))};
   try{for(const root of r.roots){if(!Array.isArray(root.children)||!root.ids)throw Error('Invalid root');root.children.forEach(n=>visit(n,1))}}catch{return off()}
   prepared.push({list,row,copy,input,r,group});
  }
 }
 const owned=[],changed=[],lists=new Set(),mounted=[],controls=[],counts=new Map();let disposed=false;
 const page=doc.getElementById('budget');
 const parentInputs=Array.from(page?.querySelectorAll('#budgetMonthlyAmountV110,[data-budget-category-input],[data-budget-personal-input]')||[]);
 const monthly=doc.getElementById('budgetMonthlyAmountV110');
 const expected=new Map(prepared.map(({input,r})=>[input.querySelector('input'),r.sourceLimit]));
 if(!monthly||!page?.contains(monthly)||expected.has(null)||expected.size!==prepared.length)return off();
 expected.set(monthly,savedMonthly);
 if(parentInputs.length!==expected.size||parentInputs.some(i=>!expected.has(i)||!Number.isFinite(expected.get(i))||expected.get(i)<0))return off();
 const baseline=parentInputs.map(input=>[input,expected.get(input)]);
 const parentDirty=()=>baseline.some(([input,value])=>!input.isConnected||!page.contains(input)||input.validity?.badInput||!Number.isFinite(Number(input.value))||Number(input.value)!==value);
 const childReady=()=>!disposed&&!parentDirty()&&canEdit();
 let hint=null;
 const hasDraft=()=>controls.some(c=>c.input.value!==c.initial);
 function syncControls(){const dirty=parentDirty(),selected=controls.find(c=>c.input.value!==c.initial);for(const c of controls){const changed=c.input.value!==c.initial;c.input.disabled=!c.editable||!childReady()||!!selected&&selected!==c;c.button.disabled=c.input.disabled||!changed;c.button.hidden=!changed;c.cancel.hidden=!changed;c.cancel.disabled=!active();}if(hint)hint.hidden=!dirty;onParentDirty(dirty);for(const row of mounted)row.classList.toggle('b02-parent-draft',dirty)}
 function remember(c){draftState.value=c.input.value===c.initial?null:{key:c.key,initial:c.initial,value:c.input.value};}
 const onParentInput=e=>{if(parentInputs.includes(e.target))syncControls()};
 const add=(p,tag,txt,cls)=>{const e=doc.createElement(tag);if(txt!==undefined)e.textContent=txt;if(cls)e.className=cls;p.append(e);return e};
 const own=(e)=>{owned.push(e);return e};
 const mark=(e,c)=>{if(!e.classList.contains(c)){e.classList.add(c);changed.push([e,c])}};
 const finite=Number.isFinite,fmt=n=>finite(n)?new Intl.NumberFormat('en',{maximumFractionDigits:2}).format(n)+' '+view.currency:'—';
 const pct=n=>finite(n)?new Intl.NumberFormat('en',{style:'percent',maximumFractionDigits:1}).format(n):'—';
 const [y,m]=month.split('-').map(Number),days=new Date(Date.UTC(y,m,0)).getUTCDate();
 function cell(p,idx,value,cls=''){const el=add(p,'div',undefined,'b01-cell '+cls);add(el,'span',labels[idx],'b01-mobile-label');add(el,'span',value,'b01-value');return el}
 function metrics(p,n,includeBudget){
  own(cell(p,1,fmt(n.spent),'b01-spent'));
  if(includeBudget)own(cell(p,2,fmt(n.planned),'b01-cap'));
  own(cell(p,3,fmt(n.remaining),'b01-remaining '+(finite(n.remaining)&&n.remaining<0?'b01-over':'')));
  const used=finite(n.planned)&&n.planned>0&&finite(n.spent)?n.spent/n.planned:null;
  const u=own(cell(p,4,pct(used),'b01-used '+(used>=1?'b01-over':used>=.8?'b01-watch':'b01-good')));
  const track=add(u,'span',undefined,'b01-track'),bar=add(track,'span');bar.style.width=(finite(used)?Math.max(0,Math.min(100,used*100)):0)+'%';
  own(cell(p,5,pct(finite(n.planned)&&finite(view.income)&&view.income>0?n.planned/view.income:null),'b01-share'));
  // Same fixed reference as R55 saved daily projection: monthly cap / calendar days.
  own(cell(p,6,fmt(finite(n.planned)&&days>0?n.planned/days:null),'b01-daily'));
 }
 function toggle(parent,content,key,level,initial=false){const b=own(add(parent,'button',undefined,'b01-toggle'));b.type='button';
  function update(open){content.hidden=!open;b.textContent=open?'▾':'▸';b.setAttribute('aria-expanded',String(open));b.setAttribute('aria-label',(open?t('Collapse','折叠','ပိတ်ရန်'):t('Expand','展开','ဖွင့်ရန်'))+' '+level)}
  update(expanded.has(key)?expanded.get(key):initial);b.addEventListener('click',()=>{if(disposed)return;const open=content.hidden;expanded.set(key,open);update(open)});return b}
 function dispose(){if(disposed)return;disposed=true;page?.removeEventListener('input',onParentInput);page?.removeEventListener('change',onParentInput);for(const row of mounted)row.classList.remove('b02-parent-draft');for(const e of owned.reverse())e.remove();for(const [e,c] of changed.reverse())e.classList.remove(c);for(const [el,{list,key}] of counts){const n=[...list.children].filter(r=>Object.hasOwn(r.dataset,key)&&!r.classList.contains('b16-config-archived')&&!r.classList.contains('b16-tree-archived')).length;el.textContent=n+' categor'+(n===1?'y':'ies')}}
 try{
  const style=own(add(doc.head,'style'));style.textContent=`
#budget .b16-tree-archived,#budget .b16-config-archived{display:none!important}
html body #budget#budget.page.active .b01-parent.b16-tree-archived,html body #budget#budget.page.active .b01-parent.b16-config-archived{display:none!important}
html body #budget#budget.page.active .b01-child .b01-cap input{border-radius:8px!important;background:var(--input-bg,rgba(127,145,165,.1))!important;border:1px solid rgba(127,145,165,.27)!important;padding:6px 8px!important;min-height:34px;font-size:13px!important;font-weight:650;box-shadow:none!important;color:inherit!important}
html body #budget#budget.page.active .b01-parent>.budget-category-input-v110 input{padding:6px 5px!important;font-size:13px!important}
#budget .b02-parent-draft>.b01-cell{opacity:.65}#budget .b02-draft-hint{grid-column:1/-1;font-size:12px;padding:8px;border-inline-start:2px solid #c69b35}#budget .b02-draft-hint[hidden]{display:none!important}
#budget .b01-list{display:grid!important;grid-template-columns:minmax(0,1fr)!important;gap:5px!important}
#budget .b01-head,#budget .b01-parent,#budget .b01-child{display:grid!important;grid-template-columns:minmax(150px,1.55fr) repeat(2,minmax(92px,1fr)) minmax(90px,1fr) minmax(70px,.8fr) minmax(75px,.75fr) minmax(85px,.9fr);align-items:center;gap:8px;min-width:0}
#budget .b01-head{padding:8px 10px;font-size:11px;font-weight:700;color:inherit;opacity:.75}
#budget .b01-parent{padding:9px 10px!important;border-radius:9px!important;position:relative;grid-auto-flow:row}
#budget .b01-parent>.budget-category-copy-v110{grid-column:1;grid-row:1;display:flex;align-items:center;min-width:0;gap:5px}
#budget .b01-parent>.budget-category-copy-v110>.budget-category-meta-v110,#budget .b01-parent>.budget-category-bar-v110{display:none!important}
#budget .b01-parent>.budget-category-input-v110{grid-column:3;grid-row:1;min-width:0;width:100%;margin:0}
#budget .b01-spent{grid-column:2;grid-row:1}#budget .b01-cap{grid-column:3;grid-row:1}#budget .b01-remaining{grid-column:4;grid-row:1}#budget .b01-used{grid-column:5;grid-row:1}#budget .b01-share{grid-column:6;grid-row:1}#budget .b01-daily{grid-column:7;grid-row:1}
#budget .b01-cell{font-size:11px;min-width:0;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}#budget .b01-mobile-label{display:none}#budget .b01-value{font-weight:650}#budget .b01-name{display:flex;align-items:center;gap:6px;min-width:0;overflow-wrap:anywhere}#budget .b01-toggle{border:0;background:transparent;color:inherit;padding:4px 6px;cursor:pointer;font-size:15px;line-height:1;flex-shrink:0}#budget .b01-track{display:block;height:4px;margin-top:4px;border-radius:4px;background:rgba(127,145,165,.2);overflow:hidden}#budget .b01-track>span{display:block;height:100%;background:currentColor;border-radius:inherit}#budget .b01-good{color:#36b99a}#budget .b01-watch{color:#c69b35}#budget .b01-over{color:#e16b80}
#budget .b01-branch{grid-column:1/-1;min-width:0;border-inline-start:1px solid rgba(127,145,165,.25);margin-inline-start:8px;padding-inline-start:6px}#budget .b01-branch[hidden]{display:none!important}#budget .b01-child{padding:7px 0;border-top:1px solid rgba(127,145,165,.17)}#budget .b01-child .b01-name{grid-column:1;grid-row:1;border-inline-start:2px solid var(--b01-accent,#769ce5);padding-inline-start:7px;margin-inline-start:calc(min(var(--b01-depth,1),5)*8px)}#budget .b01-child input{width:100%;min-width:0;box-sizing:border-box;color:inherit;background:transparent;border:1px solid rgba(127,145,165,.4);border-radius:6px;padding:6px;font:inherit}#budget .b01-child button.btn{margin-top:4px;padding:4px 7px;min-height:0;font-size:10px}#budget .b01-caption{grid-column:1/-1;font-size:10px;opacity:.75;margin:3px 0}#budget .b17-row-status{display:block;font-size:11px;margin-top:3px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--uv-text-muted,inherit)}#budget .b17-row-status:empty,#budget .b01-child button[hidden]{display:none!important}
html body #budget#budget.page.active .b01-child .b18-row-save,html body #budget#budget.page.active .b01-child .b18-row-cancel{appearance:none;box-sizing:border-box;border-radius:7px!important;padding:5px 9px!important;margin:4px 4px 0 0!important;font-size:11px!important;font-weight:650!important;line-height:1.3;min-height:28px!important;min-width:0;box-shadow:none!important;cursor:pointer}
html body #budget#budget.page.active .b01-child .b18-row-save{background:var(--uv-accent,#9bb7fb)!important;color:#142139!important;border:1px solid transparent!important}
html body #budget#budget.page.active .b01-child .b18-row-cancel{background:transparent!important;color:inherit!important;border:1px solid var(--uv-line,#667587)!important}
html body #budget#budget.page.active .b01-child button:disabled{opacity:.45;cursor:default}
@media(max-width:699px){html body #budget#budget.page.active .b01-child .b18-row-save,html body #budget#budget.page.active .b01-child .b18-row-cancel{min-height:36px!important}}
@media(max-width:1050px){#budget .b01-head{display:none!important}#budget .b01-parent,#budget .b01-child{grid-template-columns:repeat(3,minmax(0,1fr));gap:9px}#budget .b01-parent>.budget-category-copy-v110,#budget .b01-child>.b01-name{grid-column:1/-1;grid-row:1}#budget .b01-parent>.budget-category-input-v110,#budget .b01-cap{grid-column:2;grid-row:2}#budget .b01-spent{grid-column:1;grid-row:2}#budget .b01-remaining{grid-column:3;grid-row:2}#budget .b01-used{grid-column:1;grid-row:3}#budget .b01-share{grid-column:2;grid-row:3}#budget .b01-daily{grid-column:3;grid-row:3}#budget .b01-mobile-label{display:block;opacity:.75;font-size:10px;margin-bottom:3px}#budget .b01-branch{margin-inline-start:2px;padding-inline-start:3px}#budget .b01-child .b01-name{margin-inline-start:0}#budget .b01-child input{font-size:16px}}
/* B06: override existing V2 two-column rules only on mounted Budget rows. */
html body.mmh-workspace-active #budget#budget.page.active .budget-category-list-v110.b01-list{grid-template-columns:minmax(0,1fr)!important;container-type:inline-size;gap:5px!important}
html body.mmh-workspace-active #budget#budget.page.active .budget-category-row-v110.b01-parent{grid-template-columns:minmax(150px,1.55fr) repeat(2,minmax(92px,1fr)) minmax(90px,1fr) minmax(70px,.8fr) minmax(75px,.75fr) minmax(85px,.9fr)!important}
@media(max-width:1050px){html body.mmh-workspace-active #budget#budget.page.active .budget-category-row-v110.b01-parent{grid-template-columns:repeat(3,minmax(0,1fr))!important}}
@container (max-width:820px){
#budget .b01-head{display:none!important}
html body.mmh-workspace-active #budget#budget.page.active .budget-category-row-v110.b01-parent,#budget .b01-child{grid-template-columns:repeat(3,minmax(0,1fr))!important}
#budget .b01-parent>.budget-category-copy-v110,#budget .b01-child>.b01-name{grid-column:1/-1;grid-row:1}
#budget .b01-parent>.budget-category-input-v110,#budget .b01-cap{grid-column:2;grid-row:2}
#budget .b01-spent{grid-column:1;grid-row:2}#budget .b01-remaining{grid-column:3;grid-row:2}
#budget .b01-used{grid-column:1;grid-row:3}#budget .b01-share{grid-column:2;grid-row:3}#budget .b01-daily{grid-column:3;grid-row:3}
#budget .b01-mobile-label{display:block;opacity:.75;font-size:10px;margin-bottom:3px}#budget .b01-branch{margin-inline-start:2px;padding-inline-start:3px}#budget .b01-child .b01-name{margin-inline-start:0}
}

`;
  for(const {list,row,copy,r,group} of prepared){
   // Hide only positively identified archived roots. Keep the parent input in DOM and in the complete financial model.
   if(r.roots.length&&r.roots.every(root=>root.archived===true))mark(row,'b16-tree-archived');
   if(!lists.has(list)){lists.add(list);mark(list,'b01-list');const head=own(doc.createElement('div'));head.className='b01-head';labels.forEach(s=>add(head,'span',s));list.prepend(head);if(!hint){hint=own(doc.createElement('p'));hint.className='b02-draft-hint';hint.textContent=t('Unsaved parent budget. Save or revert parent changes before editing subcategories. Metrics show the last saved parent budget.','父分类预算尚未保存。请先保存或恢复父分类修改，再编辑子分类。指标仍显示已保存预算。','မိဘ ဘတ်ဂျက်ကို အရင် သိမ်းပါ။');hint.hidden=true;list.prepend(hint)}}
   mark(row,'b01-parent');mounted.push(row);metrics(row,r,false);
   const children=r.roots.filter(root=>root.archived!==true).flatMap(root=>root.children.filter(n=>n.archived!==true).map(n=>({root,n})));
   if(!children.length)continue;
   const branch=own(add(row,'div',undefined,'b01-branch')),parentKey=JSON.stringify([group,r.name]);
   const b=toggle(copy,branch,parentKey,r.name,false);copy.prepend(b);
   function walk(root,n,parent,depth,path){
    if(n.archived===true)return;
    const nodeKey=JSON.stringify([group,root.ids,n.id]),child=add(parent,'div',undefined,'b01-child');child.style.setProperty('--b01-depth',String(depth));child.style.setProperty('--b01-accent',['#769ce5','#5cbba8','#c29ae7','#d3a964'][Math.min(depth-1,3)]);
    const name=add(child,'div',undefined,'b01-name');add(name,'span',n.name);
    const cap=add(child,'div',undefined,'b01-cell b01-cap');add(cap,'span',labels[2]+' · '+sourceCurrency,'b01-mobile-label');
    const inp=add(cap,'input');inp.type='text';inp.inputMode='decimal';inp.value=n.allocationMinor===null?'':String(n.allocationMinor/100);inp.disabled=n.budgetEditable!==true||!canEdit();inp.placeholder=sourceCurrency;inp.setAttribute('aria-label',[...path,n.name].join(' / ')+' · '+sourceCurrency);
    const initial=inp.value;
    if(n.budgetEditable===true&&draftState.value?.key===nodeKey&&draftState.value.initial===initial)inp.value=draftState.value.value;
    const btn=add(cap,'button',t('Save','保存','သိမ်းရန်'),'b18-row-save');btn.type='button';
    const cancel=add(cap,'button',t('Cancel','取消','ပယ်ဖျက်ရန်'),'b18-row-cancel');cancel.type='button';cancel.hidden=true;
    const status=add(cap,'span','','b17-row-status');status.setAttribute('role','status');
    const c={input:inp,button:btn,cancel,editable:n.budgetEditable===true,initial,key:nodeKey};
    const report=message=>{if(!disposed){status.textContent=message;status.title=message;}};
    inp.addEventListener('input',()=>{if(disposed||!active()||inp.disabled)return;remember(c);report('');syncControls()});
    cancel.addEventListener('click',()=>{if(disposed||!active()||cancel.disabled)return;inp.value=initial;remember(c);report('');syncControls()});
    btn.addEventListener('click',()=>{if(!disposed&&active()&&!btn.disabled&&childReady()&&typeof saveChild==='function')void saveChild({ids:root.ids,nodeId:n.id,amountText:inp.value===''?'0':inp.value},report)});
    controls.push(c);metrics(child,n,false);
    if(n.children.some(c=>c.archived!==true)){const nest=add(child,'div',undefined,'b01-branch');const b=toggle(name,nest,nodeKey,n.name,false);name.prepend(b);for(const c of n.children)walk(root,c,nest,depth+1,[...path,n.name]);if(finite(n.direct)&&n.direct>0)add(nest,'div',t('Direct spending','直接消费','တိုက်ရိုက် အသုံးစရိတ်')+' · '+fmt(n.direct),'b01-caption b03-direct')}
   }
   for(const {root,n} of children)walk(root,n,branch,1,[r.name]);
   if(finite(r.unassigned)&&r.unassigned>0){const line=add(branch,'div',t('Direct / unclassified','直接 / 未分配','တိုက်ရိုက် / မခွဲခြားရသေး')+' · '+fmt(r.unassigned),'b01-caption b03-direct')}
  }
  for(const [group,id,key] of targets){
   const el=doc.getElementById(group==='Expense'?'budgetCategoryCountV110':'budgetPersonalCountM003');
   if(!el)continue;counts.set(el,{list:doc.getElementById(id),key});
   const visible=[...doc.getElementById(id).children].filter(r=>Object.hasOwn(r.dataset,key)&&!r.classList.contains('b16-config-archived')&&!r.classList.contains('b16-tree-archived')).length;
   el.textContent=visible+' categor'+(visible===1?'y':'ies');
  }
  if(draftState.value&&!controls.some(c=>c.key===draftState.value.key&&c.input.value!==c.initial))draftState.value=null;
  page?.addEventListener('input',onParentInput);page?.addEventListener('change',onParentInput);syncControls();
  return {attached:()=>!disposed&&Array.from(lists).every(l=>l.isConnected)&&mounted.every(r=>r.isConnected&&r.classList.contains('b01-parent')),parentDirty,hasDraft,syncControls,dispose};
 }catch{dispose();return off()}
}

/* B04: protect an explicitly previewed child draft from legacy parent actions.
 * No persistence, no auth/transport changes. Guard is scoped to this mount. */
export function mountBudgetParentActionGuard({page,hasDraft=()=>false,notice=()=>{}}={}){
 const off=()=>{};
 if(!page?.addEventListener)return off;
 const month=page.querySelector('#budgetMonthV110'),currency=page.querySelector('#budgetCurrencyV110');
 const original=new Map([month,currency].filter(Boolean).map(el=>[el,el.value]));
 function block(e){e.preventDefault();e.stopImmediatePropagation();notice()}
 function click(e){if(!hasDraft())return;const target=e.target?.closest?.('#budgetSaveV110,#budgetClearV110');if(target&&page.contains(target))block(e)}
 function change(e){if(!hasDraft()||!original.has(e.target))return;e.target.value=original.get(e.target);block(e)}
 page.addEventListener('click',click,true);page.addEventListener('change',change,true);
 return ()=>{page.removeEventListener('click',click,true);page.removeEventListener('change',change,true)};
}

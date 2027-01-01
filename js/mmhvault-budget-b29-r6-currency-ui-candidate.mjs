/* B29 R6 isolated UI candidate. No automatic mount or save dispatch. Reuses B25 view metrics and R2 original-currency projection. */
import {projectIndependentBudgetB29} from './mmhvault-budget-b29-r2-independent-currency.mjs?v=b29-r22';
import {buildBudgetPreviewB25,budgetCurrencyIconB25} from './mmhvault-budget-b25-preview.mjs?v=b28-r83';
export function createIndependentCurrencyDraftB29({scope,rollup,projection,metadata=null,codes,rates,current,locale='en',onDraftChange=()=>{}}={}){
 const clone=x=>JSON.parse(JSON.stringify(x));
 const live=()=>{try{return !disposed&&current?.()===true}catch{return false}};
 let disposed=false,edits=new Map(),display=scope?.accountingCurrency;
 let ctx;try{ctx=clone({scope,rollup,projection,metadata,codes,rates})}catch{return null}
 const p=ctx.projection,s=ctx.scope;
 if(!s||p?.owner!==s.owner||p.month!==s.month||p.currency!==s.accountingCurrency||p.revision!==s.categoryRevision||!Array.isArray(ctx.codes)||!live())return null;
 const original=ctx.metadata===null?null:{version:ctx.metadata.version,binding:ctx.metadata.binding,leaves:ctx.metadata.leaves};
 function derive(target,draft){
  try{
   if(!live())return null;
   const model=projectIndependentBudgetB29({scope:s,rollup:ctx.rollup,metadata:original,edits:[...draft.values()],displayCurrency:target,codes:ctx.codes,rates:ctx.rates});
   if(model.status!=='candidate-ready')return null;
   const rate=c=>c==='USD'?1:ctx.rates[c];
   const ratio=target===s.accountingCurrency?1:rate(target)/rate(s.accountingCurrency);
   if(!Number.isFinite(ratio)||ratio<=0)return null;
   const spent=n=>{if(typeof n!=='number'||!Number.isFinite(n)||n<0||!Number.isFinite(n*ratio)||n*ratio>Number.MAX_SAFE_INTEGER/100)throw Error('invalid actual');return n*ratio};
   const byId=new Map();function index(n){byId.set(n.id,n);n.children.forEach(index)}model.groups.forEach(g=>g.rows.forEach(index));
   const node=n=>({...n,amountMinor:n.archived?0:byId.get(n.id).displayMinor,children:n.children.map(node)});
   const actualNode=n=>({...n,spent:spent(n.spent),children:n.children.map(actualNode)});
   const projectionView={...p,currency:target,income:spent(p.income),spent:spent(p.spent),groups:p.groups.map(g=>({...g,spent:spent(g.spent),rows:g.rows.map(r=>({...r,spent:spent(r.spent),roots:r.roots.map(actualNode)}))}))};
   const rollupView={...ctx.rollup,monthlyMinor:model.displayMinor,groups:ctx.rollup.groups.map(g=>({...g,amountMinor:model.groups.find(x=>x.group===g.group).displayMinor,rows:g.rows.map(node)}))};
   const view=buildBudgetPreviewB25({projection:projectionView,rollup:rollupView,locale});
   const displayMinorByLeaf=Object.fromEntries([...byId].filter(([,n])=>n.original!==null).map(([id,n])=>[id,n.displayMinor]));
   return view.status==='preview-ready'&&live()?{view,originals:model.metadata.leaves,displayMinorByLeaf}:null;
  }catch{return null}
 }
 const initial=derive(display,edits);if(!initial)return null;
 const baseline=clone(initial.originals);
 let result=initial;
 function selectDisplay(next){
  if(!live()||!ctx.codes.includes(next))return false;
  const candidate=derive(next,edits);if(!candidate)return false;
  display=next;result=candidate;return true;
 }
 function editOriginal(id,amountMinor,currency){
  if(!live()||!Object.hasOwn(baseline,id)||!Number.isSafeInteger(amountMinor)||amountMinor<0||!ctx.codes.includes(currency))return false;
  const prev=edits.get(id)||baseline[id];if(prev.amountMinor===amountMinor&&prev.currency===currency)return true;
  const next=new Map(edits),entry={id,amountMinor,currency},old=baseline[id];
  if(old.amountMinor===amountMinor&&old.currency===currency)next.delete(id);else next.set(id,entry);
  const candidate=derive(display,next);if(!candidate)return false;
  edits=next;result=candidate;try{onDraftChange(clone([...edits.values()]))}catch{}return true;
 }
 function restoreDraft(entries){
  if(!live()||!Array.isArray(entries)||entries.length>2200)return false;
  const next=new Map(),seen=new Set();for(const e of entries){if(!e||!Object.hasOwn(baseline,e.id)||seen.has(e.id)||!Number.isSafeInteger(e.amountMinor)||e.amountMinor<0||!ctx.codes.includes(e.currency))return false;seen.add(e.id);const old=baseline[e.id];if(old.amountMinor!==e.amountMinor||old.currency!==e.currency)next.set(e.id,{id:e.id,amountMinor:e.amountMinor,currency:e.currency})}
  const candidate=derive(display,next);if(!candidate)return false;edits=next;result=candidate;return true;
 }
 return Object.freeze({selectDisplay,editOriginal,restoreDraft,read:()=>live()?{display,view:result.view,originals:clone(result.originals),displayMinorByLeaf:clone(result.displayMinorByLeaf),codes:[...ctx.codes],dirty:edits.size>0,writeEnabled:false}:null,readDraft:()=>live()?clone([...edits.values()]):null,dispose(){disposed=true;edits.clear();result=null}});
}
export function mountIndependentCurrencyB29({host,draft,translate=(en)=>en,externalDisplay=false,showCandidateNotice=true,groupPreferences=null,onDiscardDraft=null}={}){
 if(!host?.ownerDocument||!draft?.read())return null;
 const doc=host.ownerDocument,t=translate,expanded=new Set();let disposed=false,initialized=false,controls=[],invalid=false,closePicker=()=>{},focusPicker=null,groups=groupPreferences?.read()??null,groupsOpen=false;
 const add=(parent,tag,cls,txt)=>{const el=doc.createElement(tag);if(cls)el.className=cls;if(txt!==undefined)el.textContent=txt;parent.append(el);return el};
 const render=()=>{
  if(disposed)return false;const state=draft.read();if(!state){host.replaceChildren();return false}
  closePicker();const {view,originals,codes,display}=state;controls=[];invalid=false;const metricUpdates=[];
  const scroll=host.querySelector('.b25-table-wrap')?.scrollLeft||0;
  if(!initialized){const visit=n=>{if(n.children.length){expanded.add(n.id);n.children.forEach(visit)}};view.rows.forEach(visit);initialized=true}
  const panel=doc.createElement('section');panel.className='b25-preview b29-independent-candidate';
  const moneyText=value=>{const v=String(value??'—');return v.endsWith(' '+display)?v.slice(0,-display.length-1):v};
  const titleWithCurrency=(parent,tag,label)=>{const heading=add(parent,tag,'b25-title',label);const icon=add(heading,'span','b25-currency-icon',budgetCurrencyIconB25(display));icon.setAttribute('role','img');icon.setAttribute('aria-label',display);add(heading,'span','b25-currency-code',display);return heading};
  const summary=add(panel,'section','b25-summary'),head=add(summary,'div','b25-head');titleWithCurrency(head,'h2',t('Monthly Budget','月度预算','လစဉ် ဘတ်ဂျက်'));add(head,'span','b25-auto',t('Auto calculated','自动汇总','အလိုအလျောက် တွက်ချက်သည်'));
  // One shared, viewport-bounded popover per render; native flagged select is the fallback.
  const popup=doc.createElement('div'),win=doc.defaultView,pickerTriggers=new Map(),pickerLabels=new WeakMap();
  const custom=typeof popup.showPopover==='function'&&typeof popup.hidePopover==='function';
  let active=null,cleanup=null,search=null,list=null;
  const flagText=code=>budgetCurrencyIconB25(code)+' '+code;
  const syncPicker=s=>{const entry=pickerLabels.get(s);if(entry){entry.name.textContent=flagText(s.value);entry.button.setAttribute('aria-label',entry.label+': '+flagText(s.value))}};
  function close(returnFocus=false){const a=active;active=null;cleanup?.abort();cleanup=null;
   if(a){a.button.setAttribute('aria-expanded','false');if(popup.matches(':popover-open'))popup.hidePopover();if(returnFocus&&a.button.isConnected)a.button.focus({preventScroll:true})}}
  closePicker=()=>close();
  if(custom){popup.className='b29-currency-popover';popup.setAttribute('popover','auto');popup.setAttribute('role','dialog');
   search=add(popup,'input','b29-picker-search');search.type='search';search.autocomplete='off';search.spellcheck=false;search.placeholder=t('Search currency','搜索币种','ငွေကြေး ရှာရန်');search.setAttribute('aria-label',search.placeholder);
   list=add(popup,'div','b29-picker-list');panel.append(popup);
   popup.addEventListener('toggle',()=>{if(active&&!popup.matches(':popover-open'))close()});
   popup.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close(true)}});
   search.addEventListener('input',()=>draw());
  }
  function draw(){if(!active)return;const a=active,q=search.value.trim().toUpperCase();list.replaceChildren();
   for(const code of codes){if(q&&!code.includes(q))continue;const b=add(list,'button','b29-picker-option');b.type='button';b.setAttribute('aria-pressed',String(code===a.source.value));add(b,'span','b29-picker-flag',budgetCurrencyIconB25(code)).setAttribute('aria-hidden','true');add(b,'span','b29-picker-code',code);add(b,'span','b29-picker-check',code===a.source.value?'✓':'').setAttribute('aria-hidden','true');
    b.addEventListener('click',()=>{if(active!==a||!a.button.isConnected||a.button.matches(':disabled')||!codes.includes(code))return;const changed=code!==a.source.value;close();if(changed){focusPicker=a.key;a.source.value=code;a.source.dispatchEvent(new win.Event('change',{bubbles:true}));if(a.button.isConnected){syncPicker(a.source);focusPicker=null;a.button.focus({preventScroll:true})}}else a.button.focus({preventScroll:true})})}
   if(!list.children.length)add(list,'div','b29-picker-empty',t('No currencies found','未找到币种','ငွေကြေး မတွေ့ပါ'));
  }
  function place(){if(!active)return;const r=active.button.getBoundingClientRect(),v=win.visualViewport,left=v?.offsetLeft||0,top=v?.offsetTop||0,right=left+(v?.width||win.innerWidth),bottom=top+(v?.height||win.innerHeight);
   if(!active.button.isConnected||active.button.matches(':disabled')||r.bottom<=top||r.top>=bottom||r.right<=left||r.left>=right){close();return}
   const width=Math.min(236,right-left-16),below=bottom-r.bottom-14,above=r.top-top-14,up=below<180&&above>below,height=Math.min(288,up?above:below);
   if(width<100||height<84){close(true);return}
   Object.assign(popup.style,{width:width+'px',maxHeight:height+'px',left:Math.max(left+8,Math.min(r.left,right-width-8))+'px',top:up?'auto':r.bottom+6+'px',bottom:up?(win.innerHeight-r.top+6)+'px':'auto'});
  }
  const currencySelect=(parent,value,label,key='display')=>{const s=add(parent,'select','b29-currency-select');s.setAttribute('aria-label',label);for(const code of codes){const o=add(s,'option',null,flagText(code));o.value=code}s.value=value;
   if(!custom)return s;s.hidden=true;s.tabIndex=-1;
   const b=add(parent,'button','b29-picker-trigger');b.type='button';b.setAttribute('aria-label',label+': '+flagText(value));b.setAttribute('aria-haspopup','dialog');b.setAttribute('aria-expanded','false');
   const name=add(b,'span','b29-picker-label',flagText(value));add(b,'span','b29-picker-arrow','⌄').setAttribute('aria-hidden','true');pickerTriggers.set(key,b);pickerLabels.set(s,{button:b,name,label});
   b.addEventListener('click',e=>{if(active?.button===b){close(true);return}close();if(b.matches(':disabled')||!s.isConnected)return;
    active={source:s,button:b,label:name,key};popup.setAttribute('aria-label',label);search.value='';draw();b.setAttribute('aria-expanded','true');try{popup.showPopover()}catch{close();b.hidden=true;s.hidden=false;s.tabIndex=0;s.focus();return}place();if(!active)return;
    cleanup=new win.AbortController();const signal=cleanup.signal;const onScroll=e=>{if(!popup.contains(e.target))close()};
    doc.addEventListener('scroll',onScroll,{capture:true,signal});win.addEventListener('resize',place,{signal});win.visualViewport?.addEventListener('resize',place,{signal});win.visualViewport?.addEventListener('scroll',place,{signal});
    if(e.detail===0)search.focus({preventScroll:true});else{const selected=list.querySelector('[aria-pressed=true]');if(selected)list.scrollTop=Math.max(0,selected.offsetTop-list.offsetTop-60)}
   });return s};

  const select=externalDisplay?null:currencySelect(head,display,t('Display currency','展示币种','ပြသမည့် ငွေကြေး'));
  const status=add(panel,'p','b25-note','');status.setAttribute('role','status');status.hidden=true;
  const warn=()=>{status.hidden=false;status.textContent=t('Amount or exchange rate unavailable. Original values unchanged.','金额或汇率不可用，原始预算未改变。','မူလ ဘတ်ဂျက် မပြောင်းပါ။')};
  select?.addEventListener('change',()=>{if(flush()&&draft.selectDisplay(select.value))render();else{select.value=display;syncPicker(select);warn()}});
  const total=add(summary,'strong','b25-total',moneyText(view.monthly.amountText));metricUpdates.push(v=>{total.textContent=moneyText(v.monthly.amountText)});
  const draftHint=add(summary,'div','b169-draft-hint');
  const draftLabel=add(draftHint,'span','b25-muted');const discard=typeof onDiscardDraft==='function'?add(draftHint,'button','btn',t('Discard edits','放弃编辑','ပြင်ဆင်ချက် ပယ်ဖျက်ရန်')):null;
  if(discard){discard.type='button';discard.addEventListener('click',()=>{if(doc.defaultView.confirm(t('Discard unsaved edits for this month?','放弃本月未保存的修改？','မသိမ်းရသေးသော ပြင်ဆင်ချက် ပယ်ဖျက်မလား။'))&&draft.restoreDraft([])){onDiscardDraft();render()}})}
  const syncDraft=next=>{draftHint.hidden=!next.dirty;draftLabel.textContent=next.dirty?t('Unsaved budget · current edited total','未保存 · 当前编辑预算合计','မသိမ်းရသေးသော ဘတ်ဂျက် စုစုပေါင်း'):''};syncDraft(state);
  const stats=add(summary,'div','b25-stats');
  for(const [label,key] of [[t('Spent','已支出'),'spentText'],[t('Remaining','剩余'),'remainingText'],[t('Used','已使用'),'usageText']]){const s=add(stats,'div');add(s,'span','b25-muted',label);const value=add(s,'strong',key==='usageText'?null:'b25-stat-value',moneyText(view.monthly[key]));metricUpdates.push(v=>{value.textContent=moneyText(v.monthly[key])})}
  const bar=add(summary,'div','b25-track'),fill=add(bar,'div','b25-fill '+view.monthly.tone);fill.style.width=view.monthly.progress+'%';metricUpdates.push(v=>{fill.className='b25-fill '+v.monthly.tone;fill.style.width=v.monthly.progress+'%'});
  if(groups){
   const label=g=>g.name??({personal:t('Personal spending','个人消费','ကိုယ်ပိုင် အသုံးစရိတ်'),fixed:t('Fixed spending','固定消费','ပုံသေ အသုံးစရိတ်'),family:t('Family spending','家庭消费','မိသားစု အသုံးစရိတ်')}[g.id]||g.id);
   const unassigned=t('Unassigned','未分组','အုပ်စု မသတ်မှတ်ရသေးပါ');
   const block=add(summary,'section','b169-groups');add(block,'h3','',t('Planned spending by group','分组计划支出','အုပ်စုအလိုက် စီစဉ်ထားသော အသုံးစရိတ်'));
   const grid=add(block,'div','b169-group-grid'),values=new Map();
   for(const g of [...groups.groups,{id:'',name:unassigned}]){const card=add(grid,'div','b169-group-card');add(card,'span','b25-muted',label(g));values.set(g.id,add(card,'strong','b25-stat-value'))}
   const syncGroups=next=>{const totals=new Map([...values.keys()].map(k=>[k,0]));for(const [id,minor] of Object.entries(next.displayMinorByLeaf)){const raw=Object.hasOwn(groups.assignments,id)?groups.assignments[id]:'';const k=totals.has(raw)?raw:'';totals.set(k,totals.get(k)+minor)}for(const [id,el] of values)el.textContent=moneyText(next.view.formatAmount(totals.get(id)/100))};syncGroups(state);
   const details=add(block,'details','b169-group-editor');details.open=groupsOpen;details.addEventListener('toggle',()=>{groupsOpen=details.open});add(details,'summary','',t('Manage spending groups','管理消费分组','အသုံးစရိတ် အုပ်စု စီမံရန်'));
   const controlsBox=add(details,'div','b169-group-controls');const field=(parent,labelText,tag)=>{const l=add(parent,'label','',labelText);return add(l,tag)};
   const category=field(controlsBox,t('Budget category','预算分类','ဘတ်ဂျက် အမျိုးအစား'),'select'),assignment=field(controlsBox,t('Spending group','消费分组','အသုံးစရိတ် အုပ်စု'),'select');
   const option=(target,value,name)=>{const o=add(target,'option','',name);o.value=value;return o};
   const targets=new Map();const leaves=n=>n.editable&&Object.hasOwn(state.originals,n.id)?[n.id]:n.children.flatMap(leaves);
   const visit=(n,path)=>{const p=[...path,n.name],ids=leaves(n);if(ids.length){targets.set(n.id,ids);option(category,n.id,[n.group,...p].join(' / ')+(n.children.length?' · '+t('All subcategories','全部子分类','အမျိုးအစားခွဲ အားလုံး'):''))}n.children.forEach(c=>visit(c,p))};view.rows.forEach(n=>visit(n,[]));
   const mixed=option(assignment,'__mixed',t('Mixed groups — select one','多个分组 — 请选择','အုပ်စု မတူပါ — ရွေးပါ'));mixed.disabled=true;option(assignment,'',unassigned);groups.groups.forEach(g=>option(assignment,g.id,label(g)));const selectGroup=()=>{const ids=targets.get(category.value)||[],selected=new Set(ids.map(id=>Object.hasOwn(groups.assignments,id)?groups.assignments[id]:''));assignment.value=selected.size>1?'__mixed':([...selected][0]||'')};selectGroup();category.addEventListener('change',selectGroup);
   const persist=next=>{if(!draft.read()||!groupPreferences.write(next)){warn();return false}groups=next;groupsOpen=true;return true};
   const applyGroup=add(controlsBox,'button','btn',t('Assign group','设置分组','အုပ်စု သတ်မှတ်ရန်'));applyGroup.type='button';applyGroup.disabled=!category.options.length;applyGroup.addEventListener('click',()=>{if(!flush()||assignment.value==='__mixed')return;const current=draft.read(),ids=targets.get(category.value);if(!current||!ids?.length||!ids.every(id=>Object.hasOwn(current.originals,id)))return;const pairs={...groups.assignments};for(const id of ids){if(assignment.value)pairs[id]=assignment.value;else delete pairs[id]}if(persist({...groups,assignments:pairs}))render()});
   const newName=field(controlsBox,t('New group name','新分组名称','အုပ်စု အမည်သစ်'),'input');newName.type='text';newName.maxLength=48;
   const create=add(controlsBox,'button','btn',t('Add group','添加分组','အုပ်စု ထည့်ရန်'));create.type='button';create.addEventListener('click',()=>{const name=newName.value.trim();if(!name||groups.groups.length>=24||groups.groups.some(g=>label(g)===name)||!flush())return;let i=1;while(groups.groups.some(g=>g.id==='custom-'+i))i++;if(persist({...groups,groups:[...groups.groups,{id:'custom-'+i,name}]}))render()});
   const custom=groups.groups.filter(g=>g.name!==null);if(custom.length){const remove=field(controlsBox,t('Custom group','自定义分组','စိတ်ကြိုက် အုပ်စု'),'select');custom.forEach(g=>option(remove,g.id,label(g)));const del=add(controlsBox,'button','btn',t('Remove group','删除分组','အုပ်စု ဖယ်ရှားရန်'));del.type='button';del.addEventListener('click',()=>{if(!flush()||!doc.defaultView.confirm(t('Remove this group? Its categories become unassigned.','删除此分组？其中分类将变为未分组。','ဤအုပ်စုကို ဖယ်ရှားမလား။')))return;const next={...groups,groups:groups.groups.filter(g=>g.id!==remove.value),assignments:Object.fromEntries(Object.entries(groups.assignments).filter(([,g])=>g!==remove.value))};if(persist(next))render()})}
   metricUpdates.push((_v,_nodes,next)=>syncGroups(next));
  }
  const actual=add(summary,'section','b28-actual-summary'),actualHead=add(actual,'div','b25-head');
  add(actualHead,'h2','b25-title',t('Actual monthly cash flow','本月实际收支','လစဉ် အမှန်တကယ် ဝင်ငွေ နှင့် အသုံးစရိတ်'));
  add(actualHead,'span','b25-muted',t('Net income / income','结余 / 收入','အသားတင် ဝင်ငွေ / ဝင်ငွေ'));
  const astats=add(actual,'div','b25-stats b28-actual-stats');
  for(const [label,value,cls] of [[t('Actual income','实际收入','အမှန်တကယ် ဝင်ငွေ'),view.actual.incomeText,'b28-actual-income'],[t('Actual spending','实际支出','အမှန်တကယ် အသုံးစရိတ်'),view.actual.spentText,'b28-actual-expense'],[t('Net income','实际结余','အသားတင် ဝင်ငွေ'),view.actual.netText,view.actual.net<0?'b28-actual-expense':'b28-actual-income']]){const s=add(astats,'div');add(s,'span','b25-muted',label);add(s,'strong','b25-stat-value '+cls,moneyText(value))}
  const shareRow=add(actual,'div','b28-actual-share');add(shareRow,'span','b25-muted',t('Remaining income / income','实际剩余收入比例','ကျန်ရှိ ဝင်ငွေ / ဝင်ငွေ အချိုး'));add(shareRow,'strong',view.actual.remainingShare===null?'b25-muted':view.actual.remainingShare<0?'b28-actual-expense':'b28-actual-income',view.actual.remainingShareText);
  const actualTrack=add(actual,'div','b25-track'),actualFill=add(actualTrack,'div','b25-fill '+(view.actual.remainingShare!==null&&view.actual.remainingShare<0?'over':'good'));actualFill.style.width=(view.actual.remainingShare===null?0:Math.min(100,Math.max(0,view.actual.remainingShare*100)))+'%';
  const group=add(panel,'section','b25-group'),gh=add(group,'div','b25-head');titleWithCurrency(gh,'h3',t('Category Budgets','分类预算','အမျိုးအစား ဘတ်ဂျက်'));add(gh,'span','b25-muted',String(view.rows.length)+' '+t('categories','个分类','အမျိုးအစား'));
  const editTotal=add(group,'div','b169-edit-total');add(editTotal,'span','b25-muted',t('Current planned total','当前计划预算合计','လက်ရှိ စီစဉ်ထားသော ဘတ်ဂျက် စုစုပေါင်း'));const editAmount=add(editTotal,'strong','b25-stat-value',view.monthly.amountText);metricUpdates.push(v=>{editAmount.textContent=v.monthly.amountText});
  const wrap=add(group,'div','b25-table-wrap'),table=add(wrap,'table','b25-table'),thead=add(table,'thead'),hr=add(thead,'tr');
  for(const label of [t('Category','分类'),t('Spent','已支出'),t('Budget','预算'),t('Remaining','剩余'),t('Used %','使用比例'),t('Budget / income','预算 / 收入'),t('Daily guide','每日额度')]){const th=add(hr,'th',null,label);th.scope='col'}
  const body=add(table,'tbody');
  const money=(parent,value)=>add(parent,'span','b25-money',moneyText(value));
  function syncMetrics(){const next=draft.read();if(!next||next.display!==display)return false;const nodes=new Map();const index=n=>{nodes.set(n.id,n);n.children.forEach(index)};next.view.rows.forEach(index);for(const update of metricUpdates)update(next.view,nodes,next);syncDraft(next);return true}
  function row(n){
   const branch=n.children.length>0,tr=add(body,'tr','b25-row b25-'+(branch?'branch':'leaf')+' b25-tier-'+(n.depth%3));tr.dataset.b25Node=n.id;
   const label=add(add(tr,'td'),'div','b25-label');label.style.paddingInlineStart=Math.min(n.depth,12)*16+'px';
   const slot=add(label,'span','b25-toggle-slot');
   if(branch){const toggle=add(slot,'button','b25-toggle',expanded.has(n.id)?'▾':'▸');toggle.type='button';toggle.setAttribute('aria-expanded',String(expanded.has(n.id)));toggle.setAttribute('aria-label',n.name);toggle.addEventListener('click',()=>{if(!flush())return;if(expanded.has(n.id))expanded.delete(n.id);else expanded.add(n.id);render()})}else add(slot,'span','b25-leaf-dot');
   const identity=add(label,'div','b25-identity');add(identity,'span','b25-level',n.name);if(branch)add(identity,'span','b25-child-count',String(n.children.length)+' '+t('subcategories','个子分类','အမျိုးအစားခွဲ'));if(n.depth===0&&view.rows.some(other=>other.id!==n.id&&other.name===n.name))add(identity,'span','b25-muted',n.group);
   const spent=money(add(tr,'td'),n.metrics.spentText);const cell=add(tr,'td');let amount=null,converted=null;
   const o=originals[n.id];
   if(n.editable&&o){
    const controlBox=add(cell,'div','b29-original-controls'),input=add(controlBox,'input','b25-input');input.type='number';input.min='0';input.step='0.01';input.inputMode='decimal';input.value=String(o.amountMinor/100);input.setAttribute('aria-label',n.name+' '+t('Original budget','原始预算'));
    const picker=currencySelect(controlBox,o.currency,n.name+' '+t('Original currency','原始币种'),n.id);
    const apply=()=>{const v=input.value===''?0:input.valueAsNumber;if(!input.validity.valid||!Number.isFinite(v)||v<0||Math.abs(Math.round(v*100)/100-v)>1e-8||!draft.editOriginal(n.id,Math.round(v*100),picker.value)){warn();return false}return true};
    controls.push(apply);const onInput=()=>{invalid=!apply();if(!invalid){status.hidden=true;syncMetrics()}};input.addEventListener('input',onInput);input.addEventListener('change',onInput);picker.addEventListener('change',()=>{const next=picker.value,previous=draft.read()?.originals[n.id]?.currency;if(!previous)return;picker.value=previous;if(!flush()){syncPicker(picker);syncMetrics();return}picker.value=next;if(apply()){render()}else{picker.value=previous;syncPicker(picker);syncMetrics()}});
    if(o.currency!==display)converted=add(cell,'span','b25-muted b29-converted',n.metrics.amountText);
   }else{amount=money(cell,n.metrics.amountText);if(branch)add(cell,'span','b25-auto',t('Auto total','自动汇总'))}
   const remainCell=add(tr,'td',n.metrics.remaining!==null&&n.metrics.remaining<0?'b25-negative':null),remaining=money(remainCell,n.metrics.remainingText),usage=add(tr,'td','b25-'+n.metrics.tone),usageLabel=add(usage,'span',null,n.metrics.usageText),usageTrack=add(usage,'div','b25-track'),usageFill=add(usageTrack,'div','b25-fill '+n.metrics.tone),income=add(tr,'td',null,n.metrics.incomeText),daily=money(add(tr,'td'),n.metrics.dailyText);usageFill.style.width=n.metrics.progress+'%';
   metricUpdates.push((_v,nodes)=>{const m=nodes.get(n.id)?.metrics;if(!m)return;spent.textContent=moneyText(m.spentText);if(amount)amount.textContent=moneyText(m.amountText);if(converted)converted.textContent=m.amountText;remaining.textContent=moneyText(m.remainingText);remainCell.className=m.remaining!==null&&m.remaining<0?'b25-negative':'';usage.className='b25-'+m.tone;usageLabel.textContent=m.usageText;usageFill.className='b25-fill '+m.tone;usageFill.style.width=m.progress+'%';income.textContent=m.incomeText;daily.textContent=moneyText(m.dailyText)});
   if(expanded.has(n.id))n.children.forEach(row);
  }
  view.rows.forEach(row);
  if(showCandidateNotice)add(panel,'p','b25-note',t('Candidate preview only. Changes are not saved.','独立币种候选预览，暂不保存数据。','အစမ်းပြသမှုသာ ဖြစ်ပါသည်။'));
  host.replaceChildren(panel);wrap.scrollLeft=scroll;if(focusPicker!==null){pickerTriggers.get(focusPicker)?.focus({preventScroll:true});focusPicker=null}return true;
 };
 function flush(){if(disposed||!draft.read())return false;invalid=false;for(const apply of controls)if(!apply())invalid=true;return !invalid}
 render();return Object.freeze({refresh:render,flush,dispose(){disposed=true;closePicker();controls=[];draft.dispose();host.replaceChildren()}});
}

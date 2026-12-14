/* B25 isolated, source-currency preview. No network, save, or production imports. */
export function budgetCurrencyIconB25(code){
 const regions={USD:'US',THB:'TH',MMK:'MM',CNY:'CN',AMD:'AM',JPY:'JP',KRW:'KR',KPW:'KP',HKD:'HK',MOP:'MO',TWD:'TW',MNT:'MN',BND:'BN',IDR:'ID',KHR:'KH',LAK:'LA',MYR:'MY',PHP:'PH',SGD:'SG',VND:'VN',AFN:'AF',BDT:'BD',BTN:'BT',INR:'IN',LKR:'LK',MVR:'MV',NPR:'NP',PKR:'PK',KGS:'KG',KZT:'KZ',TJS:'TJ',TMT:'TM',UZS:'UZ',AZN:'AZ',GEL:'GE',AED:'AE',BHD:'BH',ILS:'IL',IQD:'IQ',IRR:'IR',JOD:'JO',KWD:'KW',LBP:'LB',OMR:'OM',QAR:'QA',SAR:'SA',SYP:'SY',TRY:'TR',YER:'YE',EUR:'EU',RUB:'RU',EGP:'EG',AUD:'AU'};
 const region=Object.hasOwn(regions,code)?regions[code]:null;
 return region?String.fromCodePoint(...[...region].map(ch=>0x1F1E6+ch.charCodeAt(0)-65)):'◉';
}
export function buildBudgetPreviewB25({projection,rollup,locale='en'}={}){
 const unavailable=()=>({status:'unavailable',writeEnabled:false});
 try{
  if(!projection||!rollup||!['preview-ready','review-required'].includes(rollup.status)||rollup.writeEnabled!==false||!Array.isArray(rollup.groups)||!Array.isArray(projection.groups)||!Number.isSafeInteger(rollup.monthlyMinor)||rollup.monthlyMinor<0||!Array.isArray(rollup.review)||!/^\d{4}-(0[1-9]|1[0-2])$/.test(projection.month)||!/^[A-Z]{3}$/.test(projection.currency))return unavailable();
  const [year,month]=projection.month.split('-').map(Number),days=new Date(Date.UTC(year,month,0)).getUTCDate();
  const valid=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
  if(!valid(projection.income)||!valid(projection.spent))return unavailable();
  const fmt=new Intl.NumberFormat(locale,{minimumFractionDigits:2,maximumFractionDigits:2}),pct=new Intl.NumberFormat(locale,{style:'percent',maximumFractionDigits:1});
  const share=(a,b)=>b>0?a/b:null,amount=n=>fmt.format(n)+' '+projection.currency, percent=n=>n===null?'—':pct.format(n);
  const metrics=(minor,spent)=>{if(!Number.isSafeInteger(minor)||minor<0||!valid(spent))throw Error('bad metrics');const budget=minor/100,usage=share(spent,budget),remaining=budget-spent;return {budget,spent,remaining:budget>0||spent>0?remaining:null,usage,incomeShare:share(budget,projection.income),daily:budget>0?budget/days:null,amountText:amount(budget),spentText:amount(spent),remainingText:budget>0||spent>0?amount(remaining):'—',usageText:percent(usage),incomeText:budget>0?percent(share(budget,projection.income)):'—',dailyText:budget>0?amount(budget/days):'—',tone:usage===null?(spent>0?'over':'neutral'):usage>=1?'over':usage>=.8?'watch':'good',progress:usage===null?0:Math.min(100,Math.max(0,usage*100))}};
  const rootKey=(ids,node)=>JSON.stringify([ids.type,ids.transaction,ids.category,...(node===undefined?[]:[node])]);
  const used=new Set();
  if(rollup.groups.length!==2||projection.groups.length!==2||!['Expense','Personal'].every(group=>rollup.groups.filter(g=>g.group===group).length===1&&projection.groups.filter(g=>g.group===group).length===1))return unavailable();
  const combinedMinor=rollup.groups.reduce((sum,g)=>{if(!Number.isSafeInteger(g.amountMinor)||g.amountMinor<0)throw Error('invalid group amount');return sum+g.amountMinor},0);
  const combinedSpent=projection.groups.reduce((sum,g)=>{if(!valid(g.spent))throw Error('invalid group spent');return sum+g.spent},0);
  if(!Number.isSafeInteger(combinedMinor)||combinedMinor!==rollup.monthlyMinor||Math.abs(combinedSpent-projection.spent)>Math.max(1e-8,Math.abs(projection.spent)*1e-12))return unavailable();
  const groups=rollup.groups.map(g=>{
   const p=projection.groups.find(x=>x.group===g.group);if(!p)throw Error('group mismatch');
   const visit=(n,s,ids,depth)=>{
    if(n.archived)return null;
    if(!s||used.has(n.id)||depth>64||!Array.isArray(n.children))throw Error('node mismatch');used.add(n.id);
    return {id:n.id,name:String(n.name),group:g.group,depth,editable:n.editable===true&&n.children.length===0&&rollup.status==='preview-ready',auto:n.children.length>0,metrics:metrics(n.amountMinor,s.spent),children:n.children.map(c=>visit(c,s.children.find(x=>rootKey(ids,x.id)===c.id),ids,depth+1)).filter(Boolean)};
   };
   const rows=g.rows.filter(n=>!n.archived).map(n=>{
    const row=p.rows.find(x=>x.roots?.length===1&&rootKey(x.roots[0].ids)===n.id);
    if(!row)throw Error('root mismatch');const root=row.roots[0];return visit(n,{...root,spent:row.spent},root.ids,0);
   });
   return {group:g.group,metrics:metrics(g.amountMinor,p.spent),rows};
  });
  const rows=groups.flatMap(g=>g.rows);
  return {status:rollup.status,writeEnabled:false,currency:projection.currency,month:projection.month,monthly:metrics(combinedMinor,combinedSpent),actual:{incomeText:amount(projection.income),spentText:amount(combinedSpent),net:projection.income-combinedSpent,netText:amount(projection.income-combinedSpent),shareText:percent(share(combinedSpent,projection.income)),share:share(combinedSpent,projection.income),remainingShare:share(projection.income-combinedSpent,projection.income),remainingShareText:percent(share(projection.income-combinedSpent,projection.income))},groups,rows,reviewCount:rollup.review.length,formatAmount:amount};
 }catch{return unavailable()}
}
export function mountBudgetPreviewB25({host,read,calculate,locale='en',translate=(en)=>en}={}){
 if(!host?.ownerDocument||typeof read!=='function'||typeof calculate!=='function')return null;
 const doc=host.ownerDocument,t=translate,edits=new Map(),expanded=new Set();let disposed=false,scope=null,available=false,viewStatus='unavailable',initialExpansion=false;
 const add=(parent,tag,cls,txt)=>{const el=doc.createElement(tag);if(cls)el.className=cls;if(txt!==undefined)el.textContent=txt;parent.append(el);return el};
 function render(metricsOnly=false){
  if(disposed)return false;
  available=false;viewStatus='unavailable';
  const ctx=read();if(!ctx||ctx.current?.()!==true){edits.clear();expanded.clear();scope=null;initialExpansion=false;host.replaceChildren();return false}
  const stamp=JSON.stringify([ctx.projection.owner,ctx.projection.month,ctx.projection.currency,ctx.budget?.budget_write_token,ctx.projection.revision,ctx.generation]);
  if(stamp!==scope){if(metricsOnly)return false;scope=stamp;edits.clear();expanded.clear();initialExpansion=false}
  const result=calculate({projection:ctx.projection,budget:ctx.budget,edits:[...edits].map(([id,amount])=>({id,amount}))});
  const view=buildBudgetPreviewB25({projection:ctx.projection,rollup:result,locale});
  const scroll=host.querySelector('.b25-table-wrap')?.scrollLeft||0;
  const panel=doc.createElement('section');panel.className='b25-preview';panel.setAttribute('aria-label',t('Budget preview','预算预览'));
  if(view.status==='unavailable'){if(!metricsOnly){add(panel,'p','b25-note',t('Budget preview unavailable.','预算预览暂不可用。'));host.replaceChildren(panel)}return false}
  // Open small verified editable trees by default. Large trees open their first level only.
  // A user's later collapse choices survive refresh within the same verified scope.
  if(!initialExpansion&&!metricsOnly){
   initialExpansion=true;
   const branches=[];let count=0,editable=false;
   const visit=n=>{count++;editable=editable||n.editable;if(n.children.length){branches.push(n);for(const c of n.children)visit(c)}};
   for(const n of view.rows)visit(n);
   if(editable){for(const n of branches)if(count<=120||n.depth===0)expanded.add(n.id)}
  }
  const currencyIcon=parent=>{const icon=add(parent,'span','b25-currency-icon',budgetCurrencyIconB25(view.currency));icon.setAttribute('role','img');icon.setAttribute('aria-label',view.currency);icon.title=view.currency;return icon};
  const money=(parent,value,cls='')=>{if(value==='—')return add(parent,'span',cls,value);const el=add(parent,'span','b25-money '+cls);add(el,'span','b25-number',value.endsWith(' '+view.currency)?value.slice(0,-view.currency.length-1):value);return el};
  const top=add(panel,'div','b25-summary');const head=add(top,'div','b25-head');const monthlyTitle=add(head,'h2','b25-title',t('Monthly Budget','月度预算'));currencyIcon(monthlyTitle);add(monthlyTitle,'span','b25-currency-code',view.currency);add(head,'span','b25-auto',t('Auto calculated','自动汇总'));
  money(top,view.monthly.amountText,'b25-total');
  const stats=add(top,'div','b25-stats');for(const [label,value] of [[t('Spent','已支出'),view.monthly.spentText],[t('Remaining','剩余'),view.monthly.remainingText],[t('Used','已使用'),view.monthly.usageText]]){const s=add(stats,'div');add(s,'span','b25-muted',label);label===t('Used','已使用')?add(s,'strong',null,value):money(s,value,'b25-stat-value')}
  const bar=add(top,'div','b25-track');const fill=add(bar,'div','b25-fill '+view.monthly.tone);fill.style.width=view.monthly.progress+'%';
  add(top,'p','b25-note',t('Edit the lowest-level category amounts. Parent amounts update automatically. Changes are not saved until you confirm.','直接编辑末级分类的预算金额，父级金额自动汇总，确认保存前不会写入。','အောက်ဆုံးအမျိုးအစား ပမာဏကို ပြင်ပါ။ အပေါ်အဆင့် ပမာဏ အလိုအလျောက်တွက်ပါသည်။ အတည်ပြုမှ သိမ်းပါမည်။'));
  const actual=add(top,'section','b28-actual-summary'),actualHead=add(actual,'div','b25-head');
  add(actualHead,'h2','b25-title',t('Actual monthly cash flow','本月实际收支','လစဉ် အမှန်တကယ် ဝင်ငွေ နှင့် အသုံးစရိတ်'));
  add(actualHead,'span','b25-muted',t('Net income / income','结余 / 收入','အသားတင် ဝင်ငွေ / ဝင်ငွေ'));
  const actualStats=add(actual,'div','b25-stats b28-actual-stats');
  for(const [label,value,cls] of [[t('Actual income','实际收入','အမှန်တကယ် ဝင်ငွေ'),view.actual.incomeText,'b28-actual-income'],[t('Actual spending','实际支出','အမှန်တကယ် အသုံးစရိတ်'),view.actual.spentText,'b28-actual-expense'],[t('Net income','实际结余','အသားတင် ဝင်ငွေ'),view.actual.netText,view.actual.net<0?'b28-actual-expense':'b28-actual-income']]){
   const stat=add(actualStats,'div');add(stat,'span','b25-muted',label);money(stat,value,'b25-stat-value '+cls);
  }
  const shareRow=add(actual,'div','b28-actual-share');add(shareRow,'span','b25-muted',t('Remaining income / income','实际剩余收入比例','ကျန်ရှိ ဝင်ငွေ / ဝင်ငွေ အချိုး'));add(shareRow,'strong',view.actual.remainingShare===null?'b25-muted':view.actual.remainingShare<0?'b28-actual-expense':'b28-actual-income',view.actual.remainingShareText);
  const actualTrack=add(actual,'div','b25-track'),actualFill=add(actualTrack,'div','b25-fill '+(view.actual.remainingShare!==null&&view.actual.remainingShare<0?'over':'good'));actualFill.style.width=(view.actual.remainingShare===null?0:Math.min(100,Math.max(0,view.actual.remainingShare*100)))+'%';
  if(view.reviewCount){const warning=add(panel,'p','b25-warning',t('Existing budgets require review before conversion. Saved amounts remain unchanged.','旧预算需要核对后转换，已保存金额保持不变。'));warning.setAttribute('role','status')}
  const live=()=>!disposed&&scope===stamp&&ctx.current?.()===true;
  {
   const group=add(panel,'section','b25-group');const gh=add(group,'div','b25-head');const categoryTitle=add(gh,'h3','b25-title',t('Category Budgets','分类预算'));currencyIcon(categoryTitle);add(categoryTitle,'span','b25-currency-code',view.currency);add(gh,'span','b25-muted',String(view.rows.length)+' '+t('categories','个分类'));
   const wrap=add(group,'div','b25-table-wrap'),table=add(wrap,'table','b25-table'),thead=add(table,'thead'),h=add(thead,'tr');
   for(const name of [t('Category','分类'),t('Spent','已支出'),t('Budget','预算'),t('Remaining','剩余'),t('Used %','使用比例'),t('Budget / income','预算 / 收入'),t('Daily guide','每日额度')]){const cell=add(h,'th',null,name);cell.scope='col'}
   const body=add(table,'tbody');
   function row(n){
    const hasChildren=n.children.length>0,kind=hasChildren?'branch':'leaf';
    const tr=add(body,'tr','b25-row b25-'+kind+' b25-tier-'+(n.depth%3));tr.dataset.b25Node=n.id;const name=add(tr,'td'),label=add(name,'div','b25-label');label.style.paddingInlineStart=Math.min(n.depth,12)*16+'px';
    const slot=add(label,'span','b25-toggle-slot');
    if(hasChildren){const toggle=add(slot,'button','b25-toggle',expanded.has(n.id)?'▾':'▸');toggle.type='button';toggle.setAttribute('aria-label',n.name+' · '+n.children.length+' '+t('subcategories','个子分类'));toggle.setAttribute('aria-expanded',String(expanded.has(n.id)));toggle.addEventListener('click',()=>{if(!live()||!flush())return;if(expanded.has(n.id))expanded.delete(n.id);else expanded.add(n.id);render();[...host.querySelectorAll('tr[data-b25-node]')].find(r=>r.dataset.b25Node===n.id)?.querySelector('.b25-toggle')?.focus({preventScroll:true})})}
    else {const dot=add(slot,'span','b25-leaf-dot');dot.setAttribute('aria-hidden','true')}
    const identity=add(label,'div','b25-identity');add(identity,'span','b25-level',n.name);
    if(hasChildren)add(identity,'span','b25-child-count',String(n.children.length)+' '+t('subcategories','个子分类'));
    if(n.depth===0&&view.rows.some(other=>other.id!==n.id&&other.name===n.name))add(identity,'span','b25-muted',n.group);
    money(add(tr,'td'),n.metrics.spentText);
    const budget=add(tr,'td');
    if(n.editable){const inputBox=add(budget,'div','b25-input-wrap');const input=add(inputBox,'input','b25-input');input.type='number';input.min='0';input.step='0.01';input.inputMode='decimal';input.placeholder='0.00';input.value=n.metrics.budget===0?'':String(n.metrics.budget);input.setAttribute('aria-label',n.name+' '+t('budget','预算')+' ('+view.currency+')');input.dataset.b25Node=n.id;input.dataset.b25Value=String(n.metrics.budget);input.addEventListener('change',()=>{if(live())flush()});input.addEventListener('input',()=>input.setCustomValidity(''))}
    else {money(budget,n.metrics.amountText,'b25-readonly');if(n.auto)add(budget,'span','b25-auto',t('Auto total','自动汇总'))}
    money(add(tr,'td',n.metrics.remaining!==null&&n.metrics.remaining<0?'b25-negative':null),n.metrics.remainingText);
    const used=add(tr,'td','b25-'+n.metrics.tone,n.metrics.usageText),track=add(used,'div','b25-track'),f=add(track,'div','b25-fill '+n.metrics.tone);f.style.width=n.metrics.progress+'%';
    add(tr,'td',null,n.metrics.incomeText);money(add(tr,'td'),n.metrics.dailyText);
    if(expanded.has(n.id))for(const child of n.children)row(child);
   }
   for(const n of view.rows)row(n);
  }
  if(metricsOnly){
   const previous=host.querySelector('.b25-preview'),oldRows=[...host.querySelectorAll('tr[data-b25-node]')],newRows=[...panel.querySelectorAll('tr[data-b25-node]')];
   if(!previous||oldRows.length!==newRows.length||oldRows.some((r,i)=>r.dataset.b25Node!==newRows[i].dataset.b25Node||!!r.querySelector('input')!==!!newRows[i].querySelector('input')))return false;
   previous.querySelector('.b25-summary').replaceWith(panel.querySelector('.b25-summary'));
   for(let i=0;i<oldRows.length;i++){const cells=[...newRows[i].children];for(let col=1;col<7;col++){if(col===2&&oldRows[i].querySelector('input'))continue;oldRows[i].children[col].replaceWith(cells[col]);}}
  }else{host.replaceChildren(panel);const wrap=host.querySelector('.b25-table-wrap');if(wrap)wrap.scrollLeft=scroll;}
  available=true;viewStatus=view.status;return true;
 }
 function flush(){
  if(disposed||!available)return false;
  const values=[];
  for(const input of host.querySelectorAll('input[data-b25-node]')){
   const value=input.value===''?0:input.valueAsNumber;
   if(!input.validity.valid||!Number.isFinite(value)||value<0||!Number.isSafeInteger(Math.round(value*100))||Math.abs(Math.round(value*100)/100-value)>1e-8){input.setCustomValidity(t('Enter a valid amount.','请输入有效金额。'));input.reportValidity();return false}
   if(value!==Number(input.dataset.b25Value))values.push({input,value});
  }
  if(!values.length){const ctx=read();return !!ctx&&ctx.current?.()===true&&scope===JSON.stringify([ctx.projection.owner,ctx.projection.month,ctx.projection.currency,ctx.budget?.budget_write_token,ctx.projection.revision,ctx.generation]);}
  for(const {input,value} of values)edits.set(input.dataset.b25Node,value);
  if(!render(true))return false;
  for(const {input,value} of values)input.dataset.b25Value=String(value);
  return true;
 }
 render();return Object.freeze({refresh:()=>render(),flush,ready:()=>available,status:()=>viewStatus,dispose(){disposed=true;available=false;edits.clear();expanded.clear();host.replaceChildren()}});
}

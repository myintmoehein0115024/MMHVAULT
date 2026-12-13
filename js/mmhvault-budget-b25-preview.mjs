/* B25 isolated, source-currency preview. No network, save, or production imports. */
export function buildBudgetPreviewB25({projection,rollup,locale='en'}={}){
 const unavailable=()=>({status:'unavailable',writeEnabled:false});
 try{
  if(!projection||!rollup||!['preview-ready','review-required'].includes(rollup.status)||rollup.writeEnabled!==false||!Array.isArray(rollup.groups)||!Array.isArray(projection.groups)||!Number.isSafeInteger(rollup.monthlyMinor)||rollup.monthlyMinor<0||!Array.isArray(rollup.review)||!/^\d{4}-(0[1-9]|1[0-2])$/.test(projection.month)||!/^[A-Z]{3}$/.test(projection.currency))return unavailable();
  const [year,month]=projection.month.split('-').map(Number),days=new Date(Date.UTC(year,month,0)).getUTCDate();
  const valid=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
  if(!valid(projection.income)||!valid(projection.spent))return unavailable();
  const fmt=new Intl.NumberFormat(locale,{minimumFractionDigits:2,maximumFractionDigits:2}),pct=new Intl.NumberFormat(locale,{style:'percent',maximumFractionDigits:1});
  const share=(a,b)=>b>0?a/b:null,amount=n=>fmt.format(n)+' '+projection.currency, percent=n=>n===null?'—':pct.format(n);
  const metrics=(minor,spent)=>{if(!Number.isSafeInteger(minor)||minor<0||!valid(spent))throw Error('bad metrics');const budget=minor/100,usage=share(spent,budget),remaining=budget-spent;return {budget,spent,remaining:budget>0?remaining:null,usage,incomeShare:share(budget,projection.income),daily:budget>0?budget/days:null,amountText:amount(budget),spentText:amount(spent),remainingText:budget>0?amount(remaining):'—',usageText:percent(usage),incomeText:budget>0?percent(share(budget,projection.income)):'—',dailyText:budget>0?amount(budget/days):'—',tone:usage===null?(spent>0?'over':'neutral'):usage>=1?'over':usage>=.8?'watch':'good',progress:usage===null?0:Math.min(100,Math.max(0,usage*100))}};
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
  return {status:rollup.status,writeEnabled:false,currency:projection.currency,month:projection.month,monthly:metrics(combinedMinor,combinedSpent),groups,rows,reviewCount:rollup.review.length,formatAmount:amount};
 }catch{return unavailable()}
}
export function mountBudgetPreviewB25({host,read,calculate,locale='en',translate=(en)=>en}={}){
 if(!host?.ownerDocument||typeof read!=='function'||typeof calculate!=='function')return null;
 const doc=host.ownerDocument,t=translate,edits=new Map(),expanded=new Set();let disposed=false,scope=null;
 const add=(parent,tag,cls,txt)=>{const el=doc.createElement(tag);if(cls)el.className=cls;if(txt!==undefined)el.textContent=txt;parent.append(el);return el};
 function render(){
  if(disposed)return;
  const ctx=read();if(!ctx||ctx.current?.()!==true){edits.clear();expanded.clear();scope=null;host.replaceChildren();return}
  const stamp=JSON.stringify([ctx.projection.owner,ctx.projection.month,ctx.projection.currency,ctx.budget?.budget_write_token,ctx.projection.revision,ctx.generation]);
  if(stamp!==scope){scope=stamp;edits.clear();expanded.clear()}
  const result=calculate({projection:ctx.projection,budget:ctx.budget,edits:[...edits].map(([id,amount])=>({id,amount}))});
  const view=buildBudgetPreviewB25({projection:ctx.projection,rollup:result,locale});host.replaceChildren();
  const panel=add(host,'section','b25-preview');panel.setAttribute('aria-label',t('Budget preview','预算预览'));
  if(view.status==='unavailable'){add(panel,'p','b25-note',t('Budget preview unavailable.','预算预览暂不可用。'));return}
  const top=add(panel,'div','b25-summary');const head=add(top,'div','b25-head');add(head,'h2',null,t('Monthly Budget','月度预算'));add(head,'span','b25-auto',t('Auto calculated','自动汇总'));
  add(top,'strong','b25-total',view.monthly.amountText);
  const stats=add(top,'div','b25-stats');for(const [label,value] of [[t('Spent','已支出'),view.monthly.spentText],[t('Remaining','剩余'),view.monthly.remainingText],[t('Used','已使用'),view.monthly.usageText]]){const s=add(stats,'div');add(s,'span','b25-muted',label);add(s,'strong',null,value)}
  const bar=add(top,'div','b25-track');const fill=add(bar,'div','b25-fill '+view.monthly.tone);fill.style.width=view.monthly.progress+'%';
  add(top,'p','b25-note',t('Calculated from all active Expense and Personal leaf budgets. Preview only; no cloud writes.','根据全部有效 Expense 与 Personal 叶子预算自动汇总。仅预览，不保存至云端。'));
  if(view.reviewCount){const warning=add(panel,'p','b25-warning',t('Existing budgets require review before conversion. Saved amounts remain unchanged.','旧预算需要核对后转换，已保存金额保持不变。'));warning.setAttribute('role','status')}
  const live=()=>!disposed&&scope===stamp&&ctx.current?.()===true;
  {
   const group=add(panel,'section','b25-group');const gh=add(group,'div','b25-head');add(gh,'h3',null,t('Category Budgets','分类预算'));add(gh,'span','b25-muted',String(view.rows.length)+' '+t('categories','个分类'));
   const wrap=add(group,'div','b25-table-wrap'),table=add(wrap,'table','b25-table'),thead=add(table,'thead'),h=add(thead,'tr');
   for(const name of [t('Category','分类'),t('Spent','已支出'),t('Budget','预算'),t('Remaining','剩余'),t('Used %','使用比例'),t('Budget / income','预算 / 收入'),t('Daily guide','每日额度')]){const cell=add(h,'th',null,name);cell.scope='col'}
   const body=add(table,'tbody');
   function row(n){
    const tr=add(body,'tr','b25-row'),name=add(tr,'td'),label=add(name,'div','b25-label');label.style.paddingInlineStart=Math.min(n.depth,12)*12+'px';
    if(n.children.length){const toggle=add(label,'button','b25-toggle',expanded.has(n.id)?'▾':'▸');toggle.type='button';toggle.setAttribute('aria-label',n.name);toggle.setAttribute('aria-expanded',String(expanded.has(n.id)));toggle.addEventListener('click',()=>{if(!live())return;if(expanded.has(n.id))expanded.delete(n.id);else expanded.add(n.id);render()})}
    add(label,'span',n.depth?'b25-level b25-depth-'+(n.depth%3):null,n.name);if(n.depth===0&&view.rows.some(other=>other.id!==n.id&&other.name===n.name))add(label,'span','b25-muted',n.group);add(tr,'td',null,n.metrics.spentText);
    const budget=add(tr,'td');
    if(n.editable){const input=add(budget,'input','b25-input');input.type='number';input.min='0';input.step='0.01';input.inputMode='decimal';input.placeholder=view.currency;input.value=n.metrics.budget===0?'':String(n.metrics.budget);input.setAttribute('aria-label',n.name+' '+t('budget','预算'));input.addEventListener('change',()=>{if(!live())return;const value=input.value===''?0:input.valueAsNumber;if(!input.validity.valid||!Number.isFinite(value)||value<0||!Number.isSafeInteger(Math.round(value*100))||Math.abs(Math.round(value*100)/100-value)>1e-8){input.setCustomValidity(t('Enter a valid amount.','请输入有效金额。'));input.reportValidity();return}input.setCustomValidity('');edits.set(n.id,value);render()});input.addEventListener('input',()=>input.setCustomValidity(''))}
    else {add(budget,'strong','b25-readonly',n.metrics.amountText);if(n.auto)add(budget,'span','b25-auto',t('Auto total','自动汇总'))}
    add(tr,'td',n.metrics.remaining!==null&&n.metrics.remaining<0?'b25-negative':null,n.metrics.remainingText);
    const used=add(tr,'td','b25-'+n.metrics.tone,n.metrics.usageText),track=add(used,'div','b25-track'),f=add(track,'div','b25-fill '+n.metrics.tone);f.style.width=n.metrics.progress+'%';
    add(tr,'td',null,n.metrics.incomeText);add(tr,'td',null,n.metrics.dailyText);
    if(expanded.has(n.id))for(const child of n.children)row(child);
   }
   for(const n of view.rows)row(n);
  }
 }
 render();return Object.freeze({refresh:render,dispose(){disposed=true;edits.clear();expanded.clear();host.replaceChildren()}});
}

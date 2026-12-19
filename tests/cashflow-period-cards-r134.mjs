import assert from 'node:assert/strict';
import {mountCashflowV2,cashflowTrendSize} from '../js/mmhvault-cashflow-v2-ui.mjs';
for(const count of [1,3,12,31,60])for(const available of [320,420,800,1200,1920,2560,3840]){
 const size=cashflowTrendSize(count,available);
 assert.ok(size.width>=available&&size.width>=count*52+70);
 assert.ok(size.height>=242&&size.height<=300);
}
assert.deepEqual(cashflowTrendSize(3,1920),{width:1920,height:300});
assert.deepEqual(cashflowTrendSize(3,3840),{width:3840,height:300});
const owner='fixture',noop=()=>{};
const tx=(type,category,amount,tx_date)=>({user_id:owner,type,category,from_account:type==='Expense'?'USD':null,from_amount:type==='Expense'?amount:0,to_account:type==='Income'?'USD':null,to_amount:type==='Income'?amount:0,tx_date});
for(const mode of ['none','out','offset','in','zero-income','negative-remaining']){
 const income=mode==='zero-income'?0:1000,expense=mode==='negative-remaining'?1200:100;
 const monthLoans=mode==='out'?[tx('Expense','Loan Out',50,'2026-12-04')]:mode==='offset'?[tx('Expense','Loan Out',50,'2026-12-04'),tx('Income','Loan Repayment',50,'2026-12-05')]:mode==='in'?[tx('Income','Loan Repayment',30,'2026-12-05')]:[];
 const rows=[tx('Income','Salary',800,'2026-11-01'),tx('Expense','Loan Out',200,'2026-11-02'),tx('Income','Salary',income,'2026-12-01'),tx('Expense','Food',expense,'2026-12-02'),tx('Expense','Data Adjustment',20,'2026-12-03'),...monthLoans];
 const investmentSource={owner,ready:true,customReady:true,rows:[{user_id:owner,inv_date:'2026-12-01',source_account:'USD',amount:30,fee:0,other_cost:0}],custom:[]};
 const loan=monthLoans.reduce((a,t)=>a+t.to_amount-t.from_amount,0),monthly=income-expense-50+loan,cash=600+monthly,receivable=200-loan;
 const snap={owner,verified:true,rows,accounts:[{name:'USD',currency:'USD',includedInCash:true,usdPerUnit:1,nativeBalance:cash}],cashRaw:cash,cash,investments:95,receivable};
 const source={owner,ready:true,isCurrent:()=>true,rows,earliest:'2026-11-01',currencies:['USD'],accounts:['USD'],categories:['Food','Salary'],accountRate:()=>({currency:'USD',perUsd:1}),displayRate:()=>1,groupOf:t=>['Loan Out','Loan Repayment'].includes(t.category)?'Loans':t.type,isLinkedInvestment:()=>false,investmentSource:()=>investmentSource,reconciliation:()=>snap};
 const handlers={},storage={getItem:()=>null,setItem:noop};
 const doc={defaultView:{localStorage:storage,addEventListener:noop,removeEventListener:noop},addEventListener:noop,removeEventListener:noop};
 let transformedSvg='',observer=null,observersDisconnected=0;
 const chart={clientWidth:1600,dispatchEvent:noop,querySelector:()=>({
  getAttribute:k=>transformedSvg.match(new RegExp(' '+k+'="([^"]+)"'))?.[1]||null,
  set outerHTML(v){transformedSvg=v}
 })};
 const hintHandlers={},hintAttrs={'aria-expanded':'false'};
 const hint={addEventListener:(k,v)=>hintHandlers[k]=v,getAttribute:k=>hintAttrs[k],setAttribute:(k,v)=>{hintAttrs[k]=v}};
 doc.defaultView.Event=class{constructor(type){this.type=type}};
 doc.defaultView.ResizeObserver=class{constructor(cb){observer=cb}observe(){}disconnect(){observersDisconnected++}};
 const root={ownerDocument:doc,innerHTML:'',querySelector:q=>q==='[data-cf-compact-trend]'?chart:q==='.cf-ratio-trigger'?hint:null,querySelectorAll:()=>[],contains:()=>true,addEventListener:(k,v)=>handlers[k]=v,removeEventListener:noop,replaceChildren:noop};
 const mount=()=>mountCashflowV2(root,{owner:()=>owner,today:()=>'2026-12-20',language:()=>'en',read:()=>source,releaseReadOnly:true});
 let handle=mount();
 assert.match(transformedSvg,/viewBox="0 0 1600 300"/);
 chart.clientWidth=2400;observer();assert.match(transformedSvg,/viewBox="0 0 2400 300"/);
 chart.clientWidth=320;observer();assert.match(transformedSvg,/viewBox="0 0 420 242"/);
 hintHandlers.click();assert.equal(hintAttrs['aria-expanded'],'true');
 hintHandlers.keydown({key:'Escape',preventDefault:noop,stopPropagation:noop});assert.equal(hintAttrs['aria-expanded'],'false');
 const click=(action,key)=>{const target={dataset:{action,key},closest:q=>q==='[data-action]'?target:null};handlers.click({target})};
 const cards=()=>root.innerHTML.slice(root.innerHTML.indexOf('cf-simple-kpis'),root.innerHTML.indexOf('cf-layout-flow'));
 const extract=()=>[...cards().matchAll(/<span>([^<]+)<\/span><strong>([^<]+)<\/strong><div class="mmh-summary-ratio" data-tone="[^"]+"><small(?: [^>]*)?>([^<]+)<\/small>/g)].map(([,label,amount,pct])=>({label,amount,pct}));
 const dollars=v=>new Intl.NumberFormat('en',{style:'currency',currency:'USD'}).format(v).replace('-', '−');
 const ratio=(v,i)=>i>0?new Intl.NumberFormat('en',{style:'percent',minimumFractionDigits:2,maximumFractionDigits:2}).format(v/i):'—';
 const expect=(label,amount,percent)=>assert.deepEqual(extract().find(c=>c.label===label),{label,amount,pct:percent});
 assert.equal(extract().length,monthLoans.length?5:4);
 assert.doesNotMatch(cards(),/Current investment value|Current loan receivable|Current total assets/);
 expect('Cash adjustments','−$50.00',ratio(-50,income));
 expect('Monthly remaining',dollars(monthly),ratio(income-expense-50,income));
 if(monthLoans.length){
  expect('Loan movements',(loan>0?'+':loan<0?'−':'')+dollars(Math.abs(loan)),ratio(loan,income));
  click('loanDetails');
  const modal=root.innerHTML.split('<dialog class="cfv2-dialog"')[1];
  assert.ok(modal);assert.doesNotMatch(modal,/Current loan receivable/);
  handle.destroy();handle=mount();
 }else assert.doesNotMatch(cards(),/loanDetails/);
 assert.match(root.innerHTML,/class="cf-layout-main"><section class="cfv2-card"><header><h2>Cashflow trend<\/h2>/i);
 assert.match(root.innerHTML,/cfv2-trend-hit/);
 assert.match(cards(),/<small class="cf-ratio-trigger" role="button" tabindex="0" aria-expanded="false" aria-describedby="cfv2-pure-ratio-tip">[^<]+<\/small><span id="cfv2-pure-ratio-tip"[^>]+>[^<]+<\/span><progress/);
 assert.doesNotMatch(cards(),/cf-ratio-help|<details|<summary/);
 assert.match(root.innerHTML,/<svg viewBox="0 0 420 242" width="420" height="242" style="min-width:420px;--cf-trend-height:242px;"/);
 click('calendar-step','-1');
 expect('Monthly remaining','$600.00','100.00%');
 expect('Loan movements','−$200.00','-25.00%');
 if(mode!=='negative-remaining'){
  click('calendar-mode','year');
  assert.equal(extract().length,6);
  expect('Current total assets',dollars(cash+95+receivable),ratio(income+800-expense-50,income+800));
  expect('Current investment value','$95.00',ratio(95,income+800));
  expect('Current loan receivable',dollars(receivable),ratio(receivable,income+800));
  click('calendar-mode','month');
  expect('Monthly remaining',dollars(monthly),ratio(income-expense-50,income));
 }
 handle.destroy();assert.ok(observersDisconnected>0);
 console.log('PASS selected month, history, ratios, loan visibility and annual switch:',mode);
}

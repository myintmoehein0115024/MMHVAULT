import assert from 'node:assert/strict';
import {mountCashflowV2} from '../js/mmhvault-cashflow-v2-ui.mjs';
const owner='fixture',tx=(type,category,from_account,from_amount,to_account,to_amount,tx_date='2026-12-01')=>({user_id:owner,type,category,from_account,from_amount,to_account,to_amount,tx_date});
const rows=[tx('Income','Salary',null,0,'USD',1000),tx('Expense','Food','USD',100,null,0),tx('Expense','Data Adjustment','USD',20,null,0),tx('Expense','Loan Out','USD',50,null,0),tx('Income','Loan Repayment',null,0,'USD',30),tx('Transfer','Transfer','USD',100,'THB',3900)];
const investmentSource={owner,ready:true,customReady:true,rows:[{user_id:owner,inv_date:'2026-12-01',source_account:'USD',amount:100,fee:0,other_cost:0}],custom:[]};
const labels={
 en:['Internal transfer','Total cash adjustments','Net cashflow','Current cash reconciliation','Cash before selected period'],
 zh:['内部转账','现金调整合计','净现金流','当前账面现金核对','所选期间期初现金'],
 my:['အတွင်းငွေလွှဲ','ငွေသားချိန်ညှိမှု စုစုပေါင်း','အသားတင်ငွေစီးဆင်းမှု','လက်ရှိငွေသား စစ်ဆေးမှု','ရွေးထားသောကာလ မတိုင်မီငွေသား']
};
const ascii=s=>s.replace(/[၀-၉]/g,d=>String(d.charCodeAt(0)-0x1040));
const noop=()=>{},storage={getItem:()=>null,setItem:noop};
for(const lang of Object.keys(labels))for(const opening of [0,50]){
 const doc={defaultView:{localStorage:storage,addEventListener:noop,removeEventListener:noop},addEventListener:noop,removeEventListener:noop};
 const handlers={};
 const root={ownerDocument:doc,innerHTML:'',querySelector:()=>null,querySelectorAll:()=>[],contains:()=>true,addEventListener:(k,v)=>handlers[k]=v,removeEventListener:noop,replaceChildren:noop};
 const list=opening?[...rows,tx('Income','Salary',null,0,'USD',opening,'2026-11-01')]:rows;
 const snapshot={owner,verified:true,rows:list,accounts:[{name:'USD',currency:'USD',includedInCash:true,usdPerUnit:1,nativeBalance:660+opening},{name:'THB',currency:'THB',includedInCash:true,usdPerUnit:.025,nativeBalance:3900}],cashRaw:757.5+opening,cash:757.5+opening,investments:100,receivable:20};
 const source={owner,ready:true,isCurrent:()=>true,rows:list,earliest:'2026-11-01',currencies:['USD','THB'],accounts:['USD','THB'],categories:['Salary','Food'],accountRate:n=>({currency:n,perUsd:n==='THB'?40:1}),displayRate:c=>c==='THB'?40:1,groupOf:t=>['Loan Out','Loan Repayment'].includes(t.category)?'Loans':t.type,isLinkedInvestment:()=>false,investmentSource:()=>investmentSource,reconciliation:()=>snapshot};
 const handle=mountCashflowV2(root,{owner:()=>owner,today:()=>'2026-12-20',language:()=>lang,read:()=>source,releaseReadOnly:true});
 const yearly={dataset:{action:'calendar-mode',key:'year'},closest:q=>q==='[data-action]'?yearly:null};handlers.click({target:yearly});
 assert.match(root.innerHTML,/cf-simple-kpis/);
 assert.doesNotMatch(root.innerHTML,/class="cf-current-assets"/);
 const cards=root.innerHTML.slice(root.innerHTML.indexOf('cf-simple-kpis'),root.innerHTML.indexOf('cf-layout-flow'));
 assert.equal((cards.match(/class="cfv2-metric /g)||[]).length,6);
 assert.match(ascii(cards),/122\.50/);assert.doesNotMatch(ascii(cards),/757\.50/);assert.match(ascii(cards),/100\.00/);
 assert.match(ascii(cards),new RegExp((Number('757.50')+120+opening).toFixed(2).replace('.', '\\.')));
 assert.match(cards,/data-action="loanDetails"/);
 assert.match(cards,/cf-simple-total/);assert.match(cards,/cf-simple-loan/);
 assert.doesNotMatch(cards,/cf-simple-sub/);
 assert.equal((cards.match(/<strong(?: [^>]*)?>/g)||[]).length,6);
 const target={dataset:{action:'cashDetails'},closest:s=>s==='[data-action]'?target:null};handlers.click({target});
 const modal=root.innerHTML.split('<dialog class="cfv2-dialog"')[1];assert.ok(modal,'detail dialog actual render');
 const [transfer,total,net,reconcile,openingLabel]=labels[lang];
 const items=[...modal.matchAll(/class="cf-simple-row[^"]*"><span>([^<]+)<\/span><strong[^>]*>([^<]+)<\/strong>/g)].map(m=>({label:m[1],amount:m[2]}));
 const ti=items.findIndex(x=>x.label===transfer),si=items.findIndex(x=>x.label===total),ni=items.findIndex(x=>x.label===net);
 assert.ok(ti>=0&&ti<si&&ni===-1,JSON.stringify(items));
 assert.match(ascii(items[ti].amount),/2\.50/);assert.match(ascii(items[si].amount),/122\.50/);
 assert.equal(modal.includes(reconcile),false);assert.equal(items.some(x=>x.label===openingLabel),false);
 assert.ok(!items.some(x=>/Recorded cash balance|当前账面资金|Current cash assets|当前现金资产/.test(x.label)));
 assert.equal((modal.match(/cf-cash-net/g)||[]).length,1);
 assert.equal(items.length,4);
 handle.destroy();console.log('PASS actual UI markup',lang,opening?'with opening':'no opening');
}

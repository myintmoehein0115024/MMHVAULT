import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as helpers from '../js/mmhvault-budget-link-m002.mjs';
const app=readFileSync('app.html','utf8');
const source=app.match(/<script id="mmhvault-budget-v110-js">([\s\S]*?)<\/script>/)[1];

const codes=['USD','THB','MMK','CNY','JPY','SGD','KWD','AED'];
const owner='mock-member';
const rate=c=>({USD:1,THB:35,JPY:150,SGD:1.3}[c]??null);
const store=new Map(),messages=[],catInput={value:'175',dataset:{budgetCategoryInput:'Dining'}};
const select={value:'THB',options:codes.slice(0,4).map(value=>({value})),append(o){this.options.push(o)}};
const monthly={value:'350'},nodes=new Map([['budgetCurrencyV110',select],['budgetMonthlyAmountV110',monthly]]);
const toggle=()=>{},bar={style:{},classList:{toggle},querySelector:()=>bar};
const categoryShare={textContent:''},categoryRow={dataset:{budgetCategory:'Dining'},querySelector:()=>categoryShare};
for(const id of ['budgetIncomeM002','budgetIncomeShareM002','budgetIncomeUnallocatedM002','budgetIncomeSpentShareM002','budgetIncomeNoteM002'])nodes.set(id,{textContent:'',classList:{toggle}});
nodes.set('budgetIncomeBarM002',bar);
nodes.set('budgetIncomeAllocationM002',{parentElement:{querySelectorAll:()=>[categoryRow]}});
const document={getElementById:id=>nodes.get(id),querySelectorAll:()=>[catInput],createElement:()=>({}),documentElement:{lang:'en'}};
const window={MMHExchangeEffectiveFXV2:{getUsdRate:rate},MMHUI:{message:m=>messages.push(m)}};
const localStorage={getItem:k=>store.get(k)||null};
const snapshot={owner,ready:true,isCurrent:()=>true,currencies:codes,displayRate:rate,accountRate:a=>({currency:a,perUsd:rate(a)}),groupOf:t=>t.group,isLinkedInvestment:()=>false,rows:[
{user_id:owner,id:1,tx_date:'2026-12-01',type:'Income',group:'Income',category:'Salary',to_account:'THB',to_amount:700},
{user_id:owner,id:2,tx_date:'2026-12-02',type:'Expense',group:'Expense',category:'Dining',from_account:'THB',from_amount:70}
]};
const marker="  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',setup,{once:true});else setup();";
assert.ok(source.includes(marker));
const setup=source.replace("(()=>{'use strict';","return (()=>{'use strict';").replace(marker,"helpers=injectedHelpers;budgetAdapter={read:()=>injectedSnapshot};render=()=>{};return {state,changeCurrency,refreshCurrencies,renderAllocation,inferDefaultCurrency};");
const build=new Function('window','document','currentSessionUser','MMHVAULT_CONFIG_OWNER','MMHVAULT_ACCOUNT_CURRENCY_CODES_V140','localStorage','injectedHelpers','injectedSnapshot',setup);
const api=build(window,document,{id:owner},owner,new Set(codes),localStorage,helpers,snapshot);
Object.assign(api.state,{month:'2026-12',loadedMonth:'2026-12',loadedOwner:owner,currency:'THB',row:{user_id:owner,budget_month:'2026-12-01',currency:'THB',monthly_amount:350,category_budgets:{Dining:175}}});
api.refreshCurrencies();assert.equal(select.options.length,codes.length);api.refreshCurrencies();assert.equal(select.options.length,codes.length);
store.set('mmhvault_settings_display_v2_'+owner,JSON.stringify({currency:'SGD'}));assert.equal(api.inferDefaultCurrency(),'SGD');
api.renderAllocation();assert.equal(nodes.get('budgetIncomeShareM002').textContent,'50%');assert.equal(nodes.get('budgetIncomeSpentShareM002').textContent,'10%');assert.equal(categoryShare.textContent,'25%');
const original=JSON.stringify(api.state.row);
select.value='MMK';api.changeCurrency('MMK');assert.equal(JSON.stringify(api.state.row),original);assert.equal(select.value,'THB');assert.equal(monthly.value,'350');assert.equal(catInput.value,'175');assert.ok(messages.length>0);
select.value='JPY';api.changeCurrency('JPY');assert.equal(api.state.currency,'JPY');assert.equal(api.state.row.monthly_amount,1500);assert.equal(api.state.row.category_budgets.Dining,750);assert.equal(api.state.currencyDraft,true);
api.state.loading=true;select.value='USD';api.changeCurrency('USD');assert.equal(api.state.currency,'JPY');api.renderAllocation();assert.equal(nodes.get('budgetIncomeShareM002').textContent,'—');
assert.ok(app.includes('id="budgetIncomeAllocationM002"'));assert.ok(app.includes('grid-template-columns:repeat(2,minmax(0,1fr))'));
console.log('PASS: real Budget controller extraction, currency registry, missing FX preservation, draft conversion, verified monthly allocation and loading guard');

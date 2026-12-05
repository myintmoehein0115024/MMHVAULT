// M002 isolated browser regression. All HTTP is intercepted. No auth, real data or production writes.
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {chromium,webkit} from 'playwright';
const read=p=>readFileSync(p,'utf8');
const app=read('app.html');
const start=app.indexOf('<section class="page" id="budget"'),end=app.indexOf('<section class="page" id="goals"',start);
assert.ok(start>=0&&end>start);
const markup=app.slice(start,end).replace('class="page" id="budget"','class="page active" id="budget"');
const controller=app.match(/<script id="mmhvault-budget-v110-js">([\s\S]*?)<\/script>/)[1];
const marker="  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',setup,{once:true});else setup();";
assert.ok(controller.includes(marker));
const budgetCode=controller.replace("(()=>{'use strict';","return (()=>{'use strict';").replace(marker,"helpers=injectedHelpers;budgetAdapter={read:()=>injectedSnapshot};return {state,load,render,save,refreshCurrencies,changeCurrency,renderAllocation};");
const registry=JSON.parse(app.match(/const MMHVAULT_ACCOUNT_CURRENCY_CODES_V140=new Set\((\[[^\n]+\])\);/)[1]);
assert.equal(registry.length,53);
const moduleNames=['mmhvault-budget-link-m002.mjs','mmhvault-cashflow-v2-core.mjs'];
const sharedStart=app.indexOf('// Shared V2 currency menu: Accounts and History use the same renderer, labels, ordering and rows.');
const sharedEnd='window.MMHCurrencyPickerV3=Object.freeze({render:renderSharedCurrencyV3,flag:sharedCurrencyFlagV3});';
const shared=app.slice(sharedStart,app.indexOf(sharedEnd,sharedStart)+sharedEnd.length);
assert.ok(sharedStart>=0&&shared.includes(sharedEnd));
const css=[...app.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>|<link\b[^>]*href=["']([^"']+)["'][^>]*>/gi)].flatMap(m=>{
 if(m[1])return [m[1]];
 const p=m[2].split('?')[0].replace(/^\.\//,'');
 return /^css\/mmhvault-.*\.css$/.test(p)&&existsSync(p)?[read(p)]:[];
});
const forecastCSS=read('css/mmhvault-liquid-forecast-p916.css');
const engine=process.env.MMH_M002_BROWSER==='webkit'?webkit:chromium;
const browser=await engine.launch({headless:true});
const waitText=async(page,selector,value)=>page.waitForFunction(({selector,value})=>document.querySelector(selector)?.textContent===value,{selector,value});
try{
 for(const width of [320,393,768,1440])for(const lang of ['en','zh','my'])for(const light of [false,true]){
  const page=await browser.newPage({viewport:{width,height:844},locale:'en-US',colorScheme:light?'light':'dark'});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const url='https://m002-fixture.test/';
  const fakeHTML='<!doctype html><html lang="'+lang+'"><body class="mmh-workspace-active '+(light?'light':'')+'"><main class="wrap">'+markup+'<section class="page" id="forecast"><div id="mmhForecastRootV1"></div></section></main><div id="mmhVaultDialogV449"></div></body></html>';
  await page.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.origin!==new URL(url).origin)return route.abort();
   if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:fakeHTML});
   const p=u.pathname.slice(1),name=p.split('/').at(-1);
   if(p==='js/mmhvault-forecast-v1.js'||(p==='js/'+name&&moduleNames.includes(name)))return route.fulfill({contentType:'application/javascript',body:read(p)});
   return route.abort();
  });
  await page.goto(url);
  for(const content of css)await page.addStyleTag({content});
  await page.addStyleTag({content:forecastCSS});
  await page.evaluate(async({budgetCode,registry,lang})=>{
   const owner='m002-synthetic-browser',rates={USD:1,THB:30,JPY:150,SGD:1.3,CNY:7};
   const rate=c=>rates[c]??null;
   window.currentSessionUser={id:owner};window.MMHVAULT_CONFIG_OWNER=owner;
   window.MMHVAULT_CONFIG={accounts:[],categories:{Expense:['Dining'],Personal:[],LoanExpense:[],LoanIncome:[]}};
   window.MMHVAULT_ACCOUNT_CURRENCY_CODES_V140=new Set(registry);
   window.MMHExchangeEffectiveFXV2={getUsdRate:rate};
   window.mmhWalletDataOwnerV191=owner;window.mmhvaultDataStateV334={status:'ready'};
   window.mmhVaultCategoryKeyV1231=s=>String(s).toLowerCase();
   window.toUSD=a=>1/rate(a);window.isLinkedInvestmentTx=()=>false;
   window.transactions=[{id:1,user_id:owner,tx_date:'2026-12-01',type:'Income',category:'Salary',to_account:'THB',to_amount:60000},{id:2,user_id:owner,tx_date:'2026-12-02',type:'Expense',category:'Dining',from_account:'THB',from_amount:6000}];
   window.fixture={messages:[],writes:[],reads:[],events:0,fail:true,futureBudget:15000};
   localStorage.setItem('mmhvault_language_v3363',lang);
   localStorage.setItem('mmhvault_settings_display_v2_'+owner,JSON.stringify({currency:'USD'}));
   window.rates={usd_thb:30,usd_cny:7,usd_mmk:4000};
   window.mmhvaultCashUSD=()=>10000;window.mmhvaultInvestmentValueUSD=()=>2000;window.mmhDashboardReceivableUSD=()=>0;
   window.MMHUI={message:m=>fixture.messages.push(m),toast:()=>{},setBusy:(node,b)=>{node.disabled=b}};
   window.addEventListener('mmhvault:budget-changed',()=>fixture.events++);
   window.db={from(table){if(table!=='budgets')throw Error('Unexpected table');const q={};let pending=null;return {
     select(){return this},eq(k,v){q[k]=v;return this},
     maybeSingle(){fixture.reads.push({...q});if(q.user_id!==owner)throw Error('Foreign owner');return Promise.resolve({data:{...q,currency:'THB',monthly_amount:q.budget_month==='2026-12-01'?30000:fixture.futureBudget,category_budgets:{Dining:15000}},error:null})},
     upsert(payload){pending=structuredClone(payload);fixture.writes.push(pending);return this},
     single(){return Promise.resolve(fixture.fail?{data:null,error:Error('Synthetic save failure')}:{data:pending,error:null})}
    }}};
   const snapshot={owner,ready:true,isCurrent:()=>true,currencies:registry,displayRate:rate,accountRate:a=>({currency:a,perUsd:rate(a)}),groupOf:t=>t.type,isLinkedInvestment:()=>false,rows:window.transactions};
   const helpers=await import('/js/mmhvault-budget-link-m002.mjs?v=m002');
   window.budgetFixture=new Function('injectedHelpers','injectedSnapshot',budgetCode)(helpers,snapshot);
   budgetFixture.refreshCurrencies();await budgetFixture.load('2026-12');
  },{budgetCode,registry,lang});
  await waitText(page,'#budgetIncomeShareM002','50%');
  await waitText(page,'#budgetIncomeSpentShareM002','10%');
  assert.equal(await page.locator('#budgetCurrencyV110 option').count(),53);
  assert.equal(await page.locator('[data-budget-income-share]').textContent(),'25%');
  const before=await page.evaluate(()=>({row:JSON.stringify(budgetFixture.state.row),amount:document.querySelector('#budgetMonthlyAmountV110').value}));
  await page.evaluate(()=>budgetFixture.changeCurrency('MMK'));
  assert.deepEqual(await page.evaluate(()=>({row:JSON.stringify(budgetFixture.state.row),amount:document.querySelector('#budgetMonthlyAmountV110').value})),before);
  await page.evaluate(()=>budgetFixture.changeCurrency('JPY'));
  await waitText(page,'#budgetIncomeShareM002','50%');
  assert.equal(await page.locator('#budgetMonthlyAmountV110').inputValue(),'150000');
  await page.locator('#budgetMonthlyAmountV110').fill('180000');
  await page.evaluate(()=>budgetFixture.renderAllocation());
  await waitText(page,'#budgetIncomeShareM002','60%');
  await page.evaluate(()=>budgetFixture.save());
  assert.equal(await page.locator('#budgetMonthlyAmountV110').inputValue(),'180000');
  assert.equal(await page.evaluate(()=>fixture.events),0);
  assert.ok(await page.evaluate(()=>fixture.messages.includes('Synthetic save failure')));
  await page.evaluate(async()=>{fixture.fail=false;await budgetFixture.save()});
  assert.equal(await page.evaluate(()=>fixture.events),1);
  assert.equal(await page.evaluate(()=>fixture.writes.at(-1).currency),'JPY');
  const budgetGrid=await page.locator('.budget-income-grid-m002').evaluate(node=>({cols:getComputedStyle(node).gridTemplateColumns.split(' ').length,overflow:node.scrollWidth-node.clientWidth}));
  assert.equal(budgetGrid.cols,width<=650?2:4);
  assert.ok(budgetGrid.overflow<=2,JSON.stringify(budgetGrid));
  await page.evaluate(()=>{document.querySelector('#budget').classList.remove('active');document.querySelector('#forecast').classList.add('active')});
  await page.addScriptTag({content:shared});
  await page.addScriptTag({url:url+'js/mmhvault-forecast-v1.js'});
  await waitText(page,'#fc-budget-budget-share-m002','16.7%');
  await waitText(page,'#fc-budget-personal-share-m002','25.0%');
  const grid=await page.locator('#fc-budget-reference-m002 .fc-breakdown').evaluate(node=>({cols:getComputedStyle(node).gridTemplateColumns.split(' ').length,overflow:node.scrollWidth-node.clientWidth}));
  assert.equal(grid.cols,width<=760?2:4);assert.ok(grid.overflow<=2,JSON.stringify(grid));
  const forecastBefore=await page.locator('#fc-result').textContent();
  await page.evaluate(()=>{fixture.futureBudget=18000;window.dispatchEvent(new CustomEvent('mmhvault:budget-changed',{detail:{action:'save'}}))});
  await waitText(page,'#fc-budget-budget-share-m002','20.0%');
  assert.equal(await page.locator('#fc-result').textContent(),forecastBefore,'reference cannot change forecast assets');
  assert.equal(await page.evaluate(()=>fixture.writes.length),2,'only explicit simulated Budget saves');
  assert.deepEqual(errors,[]);
  console.log('PASS M002 synthetic browser',process.env.MMH_M002_BROWSER||'chromium',width,lang,light?'light':'dark');
  await page.close();
 }
}finally{await browser.close()}

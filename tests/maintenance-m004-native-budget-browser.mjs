// Independent native-anchor browser fixture. No APP boot, API or writes.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildNativeFixture} from './m004-native-budget-fixture.mjs';
const source=readFileSync(new URL('../js/mmhvault-nested-budget-native-host-m004.mjs',import.meta.url),'utf8').replace('export function','function');
const fixture={THB:buildNativeFixture('THB'),USD:buildNativeFixture('USD')};
const markup=`<style>body{margin:0;font:14px system-ui;color:CanvasText;background:Canvas;color-scheme:light dark}main{padding:12px;max-width:1050px;margin:auto;box-sizing:border-box}section.page:not(.active){display:none}h2,h3{font-size:16px}.m004-budget-native{padding:12px;border:1px solid GrayText;border-radius:12px;margin:12px 0;overflow-wrap:anywhere;min-width:0}.m004-budget-row{padding:8px 0;border-top:1px solid GrayText;display:flex;flex-wrap:wrap;gap:8px;align-items:baseline}.m004-budget-row>span{flex:1;min-width:0}.m004-budget-row>small,.m004-budget-row>div{flex-basis:100%;min-width:0}.m004-budget-row>strong{font-variant-numeric:tabular-nums}.m004-budget-negative{color:#d46b6b}small,p{overflow-wrap:anywhere}</style><main><section id="budget" class="page active"><h1>Budget</h1><div id="budgetCategoryListV110">Native categories</div><form id="original"><input value="15000" aria-label="Native budget"><button type="button" id="native">Save</button></form></section><section id="cashflow-analyze" class="page"><div id="mmhCashflowV2ReleaseRoot"><button data-action="tab" data-key="analysis" aria-pressed="true">Analyze</button></div></section><section id="forecast" class="page"><section id="fc-budget-reference-m002">Native budget reference</section></section></main>`;
let passed=0;const check=(v,l)=>{assert.ok(v,l);passed++};
const browser=await chromium.launch({headless:true});
try{
 for(const [width,height] of [[320,568],[390,844],[768,1024],[1440,900]])for(const theme of ['light','dark']){
  const page=await browser.newPage({viewport:{width,height},colorScheme:theme}),errors=[],requests=[];
  try{
   page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>{requests.push(r.request().url());return r.abort()});
   await page.setContent(markup);
   await page.evaluate(({source,fixture})=>{
    const make=new Function(source+'\nreturn createM004BudgetNativeHost;')();
    window.fixture=fixture;window.snapshot=structuredClone(fixture.THB);
    window.s={owner:'synthetic-native',configOwner:'synthetic-native',epoch:1,month:'2026-12',currency:'THB',syntheticOnly:true,isolatedWorkspace:true,realSession:false};
    window.host=make({enabled:true,document,scope:()=>s,read:()=>snapshot});
    window.activate=id=>{document.querySelectorAll('.page').forEach(p=>p.classList.toggle('active',p.id===id));return host.sync()};
    window.count=0;document.querySelector('#native').addEventListener('click',()=>count++);
   },{source,fixture});
   const slot=page.locator('#mmhM004BudgetNativeSlot'),label=width+'/'+theme;
   for(const [id,title,amount] of [['budget','Nested category budget','13,000 THB'],['cashflow-analyze','Daily subcategory budget','-151.61 THB'],['forecast','Subcategory budget reference','18,000 THB']]){
    check(await page.evaluate(id=>activate(id),id)&&await slot.count()===1&&(await slot.innerText()).includes(title)&&(await slot.innerText()).includes(amount),label+' '+id+' mount');
    check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),label+' '+id+' fit');
   }
   check(!errors.length&&!requests.length,label+' no errors or external requests');
   if(width===390&&theme==='light'){
    check(await page.evaluate(()=>{activate('budget');document.getElementById('native').click();return count===1&&document.querySelector('#original input').value==='15000'}),'native form unchanged');
    check((await slot.innerText()).includes('早餐')&&(await slot.innerText()).includes('ကော်ဖီ'),'multilingual labels');
    check(await page.evaluate(()=>{host.sync();host.sync();return document.querySelectorAll('#mmhM004BudgetNativeSlot').length===1}),'repeat sync');
    check(await page.evaluate(()=>{activate('cashflow-analyze');document.querySelector('[data-key=analysis]').setAttribute('aria-pressed','false');return !host.sync()&&!document.getElementById('mmhM004BudgetNativeSlot')}),'summary excluded');
    check(await page.evaluate(()=>{document.querySelector('#mmhCashflowV2ReleaseRoot').outerHTML='<div id=mmhCashflowV2ReleaseRoot><button data-action=tab data-key=analysis aria-pressed=true>Analyze</button></div>';return host.sync()&&document.querySelector('#mmhCashflowV2ReleaseRoot').nextElementSibling.id==='mmhM004BudgetNativeSlot'}),'anchor repaint');
    check(await page.evaluate(()=>{s.currency='USD';snapshot=structuredClone(fixture.USD);return activate('budget')})&&(await slot.innerText()).includes('371.43 USD'),'USD snapshot');
    check(await page.evaluate(()=>{s.currency='THB';return !host.sync()&&!document.getElementById('mmhM004BudgetNativeSlot')}),'stale currency');
    check(await page.evaluate(()=>{snapshot=structuredClone(fixture.THB);snapshot.status='reload-required';return !host.sync()&&!document.getElementById('mmhM004BudgetNativeSlot')}),'stale status');
    check(await page.evaluate(()=>{snapshot=structuredClone(fixture.THB);return host.sync()}),'restored');
    check(await page.evaluate(()=>{s.realSession=true;return !host.sync()&&!document.getElementById('mmhM004BudgetNativeSlot')}),'logout');
    check(await page.evaluate(()=>{s.realSession=false;s.epoch=2;return !host.sync()&&!document.getElementById('mmhM004BudgetNativeSlot')}),'old epoch');
    check(await page.evaluate(()=>{s.epoch=1;host.sync();host.dispose();return !host.sync()&&!document.getElementById('mmhM004BudgetNativeSlot')&&document.getElementById('original')!==null}),'dispose');
   }
  }finally{await page.close()}
 }
}finally{await browser.close()}
console.log('PASS '+passed+' native fixture browser checks');

import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const app=readFileSync(new URL('../app.html',import.meta.url),'utf8');
const code=app.match(/<script id="mmhCategoriesEditPickersLogicV2">([\s\S]*?)<\/script>/)?.[1];
const style=app.match(/<style id="mmhCategoriesEditPickersV2">([\s\S]*?)<\/style>/)?.[1];
assert.ok(code&&style);new vm.Script(code);
const a=code.indexOf('function relevantPickerMutationsR175('),b=code.indexOf('for(const root of [edit,tx])',a);
assert.ok(a>=0&&b>a);
let containsPicker=false,historyPresent=true;
const inside={},outside={},history={contains:n=>n===inside,querySelector:()=>containsPicker?{}:null};
const ctx=vm.createContext({get:()=>historyPresent?history:null,active:null,pairs:new Map()});
vm.runInContext(code.slice(a,b)+';this.filter=relevantPickerMutationsR175;',ctx);
const records=[{target:inside},{target:outside}];
assert.equal(ctx.filter(records).length,1);assert.equal(ctx.filter(records)[0],records[1]);
assert.equal(ctx.filter([{target:inside}]).length,0);
assert.equal(ctx.filter([{target:outside}]).length,1);
ctx.active={source:{}};assert.equal(ctx.filter(records),records);ctx.active=null;
containsPicker=true;assert.equal(ctx.filter(records),records);containsPicker=false;
ctx.pairs.set({isConnected:false},{isConnected:true});assert.equal(ctx.filter(records),records);ctx.pairs.clear();
ctx.pairs.set({isConnected:true},{isConnected:false});assert.equal(ctx.filter(records),records);ctx.pairs.clear();
historyPresent=false;assert.equal(ctx.filter(records),records);
console.log('PASS R175 unit: ordinary history-only mutations suppressed, mixed/control/open/detached/absent history cases preserved');

if(!process.argv.includes('--unit-only')){
 const {chromium}=await import('playwright');const browser=await chromium.launch();
 // Reconstruct only the two pre-R175 observer callbacks, leaving all other
 // production code identical, to compare actual scheduled picker work.
 const old=code.replace('records=>{if(root!==tx||relevantPickerMutationsR175(records).length)schedule()}','schedule')
   .replace('relevantPickerMutationsR175(records).some(r=>{const el=','records.some(r=>{const el=');
 assert.notEqual(old,code);new vm.Script(old);
 try{
  async function mount(script,mobile=false){
   const c=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1280,height:800},isMobile:mobile,hasTouch:mobile});
   const page=await c.newPage(),fixture=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{font:14px sans-serif;padding:16px}label{display:block;margin:8px}select,button{min-height:32px}#txList{max-height:250px;overflow:auto}#editModal{margin-top:14px}${style}</style></head><body class="mmh-workspace-active"><section class="page active" id="transactions"><label>Type<select id="txFilterType"><option value="">All</option><option value="Expense">Expense</option><option value="Income">Income</option></select></label><div id="txList"></div></section><div id="editModal" class="open"><label>Type<select id="eType"><option value="expense">Expense</option><option value="income">Income</option></select></label></div><section id="budget"><label>Currency<select id="budgetCurrencyV110"><option value="THB">THB</option><option value="USD">USD</option></select></label></section><script>
    window.rafCount=0;const originalRAF=window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>{window.rafCount++;return originalRAF(fn)};
    window.settle=async()=>{for(let i=0;i<5;i++)await new Promise(originalRAF)};
    window.paintRows=async()=>{await settle();window.rafCount=0;const history=document.getElementById('txList');
      for(let batch=0;batch<4;batch++){const fragment=document.createDocumentFragment();for(let i=0;i<1200;i++){const row=document.createElement('div');row.textContent='Synthetic row '+batch+':'+i;fragment.append(row)}history.replaceChildren(fragment);
       history.firstElementChild.classList.toggle('changed');await settle();}
      return window.rafCount;
    };
   </script><script>${script}</script></body></html>`;
   await c.route('**/*',r=>r.request().url().startsWith('https://picker-fixture.test/')?r.fulfill({contentType:'text/html; charset=utf-8',body:fixture}):r.abort());
   await page.goto('https://picker-fixture.test/');await page.locator('#txFilterType + button.mmh-cat-trigger-v2').waitFor();
   return {c,page};
  }
  const previous=await mount(old);
  let before;try{before=await previous.page.evaluate(()=>paintRows());assert.ok(before>=4,'R174 must schedule picker work for each of four history redraws, got '+before);}finally{await previous.c.close()}
  for(const mobile of [false,true]){
   const {c,page}=await mount(code,mobile);
   try{
    const after=await page.evaluate(()=>paintRows());assert.equal(after,0,'history rows must not schedule picker work');
    const filter=page.locator('#txFilterType + button'),edit=page.locator('#eType + button'),budget=page.locator('#budgetCurrencyV110 + button');
    assert.equal(await filter.locator('span').first().textContent(),'All');
    // Mixed batches and outside-history shared controls still synchronize.
    await page.evaluate(async()=>{const h=document.getElementById('txList');h.firstElementChild.textContent='Updated';const s=document.getElementById('txFilterType');s.options[0].textContent='All transactions';await settle()});
    assert.equal(await filter.locator('span').first().textContent(),'All transactions');
    await page.evaluate(async()=>{document.getElementById('eType').options[0].textContent='Updated expense';document.getElementById('budgetCurrencyV110').disabled=true;await settle()});
    assert.equal(await edit.locator('span').first().textContent(),'Updated expense');assert.equal(await budget.isDisabled(),true);
    await filter.click();assert.equal(await filter.getAttribute('aria-expanded'),'true');
    const openWork=await page.evaluate(async()=>{await settle();window.rafCount=0;document.getElementById('txList').firstElementChild.classList.toggle('active');await settle();return window.rafCount});
    assert.ok(openWork>=1,'open picker retains positioning updates');
    await page.locator('#mmhCategoryPickerV2 [role=option]').filter({hasText:'Expense'}).click();
    assert.equal(await page.locator('#txFilterType').inputValue(),'Expense');assert.equal(await filter.getAttribute('aria-expanded'),'false');
    // A future picker injected into the history still mounts and updates.
    await page.evaluate(async()=>{const holder=document.createElement('label');holder.id='dynamicPicker';holder.innerHTML='Group<select id="txFilterGroup"><option value="one">One</option><option value="two">Two</option></select>';document.getElementById('txList').prepend(holder);await settle()});
    const injected=page.locator('#txFilterGroup + button.mmh-cat-trigger-v2');assert.equal(await injected.count(),1);
    await page.evaluate(async()=>{document.getElementById('txFilterGroup').options[0].textContent='New one';await settle()});
    assert.equal(await injected.locator('span').first().textContent(),'New one');
    await page.evaluate(async()=>{document.getElementById('txFilterGroup').remove();await settle()});
    assert.equal(await page.locator('#dynamicPicker .mmh-cat-trigger-v2').count(),0,'detached source cleaned');
    await page.evaluate(async()=>{document.getElementById('dynamicPicker').remove();await settle()});
    assert.equal(await page.evaluate(()=>paintRows()),0);
    console.log('PASS R175 isolated '+(mobile?'mobile':'desktop')+': four 1,200-row batches, prior RAF '+before+', candidate '+after+'; mixed, open, disabled, dynamic and detached controls preserved');
   }finally{await c.close()}
  }
 }finally{await browser.close()}
}

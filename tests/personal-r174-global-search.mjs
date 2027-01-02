import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const app=readFileSync(new URL('../app.html',import.meta.url),'utf8');
const code=app.match(/<script id="mmhvault-v140-command-search-actions">([\s\S]*?)<\/script>/)?.[1];
const topStart=app.indexOf(" const search=$('mmhGlobalSearchV500');");
const topEnd=app.indexOf(" const clockEl=",topStart);
assert.ok(code&&topStart>=0&&topEnd>topStart);
const top=app.slice(topStart,topEnd);
assert.ok(!top.includes('runSearch'),'one Enter handler only');
new vm.Script(code);new vm.Script('(()=>{const $=id=>document.getElementById(id);'+top+'})()');
const seed=`
 let lang='en',currentSessionUser={id:'owner-a'},configOwner='owner-a',sessionEpoch=1,mmhPageSwitchEpochR164=0;
 const mmhPersonalSessionStampR139=()=>({owner:currentSessionUser.id,epoch:sessionEpoch});
 const mmhPersonalSessionCurrentR139=s=>!!s&&s.owner===currentSessionUser.id&&s.epoch===sessionEpoch;
 const mmhVaultRequireConfigOwner=id=>id===currentSessionUser.id&&id===configOwner;
 const MMHVAULT_CONFIG={accounts:[{id:'1',name:'Fixture wallet',currency:'THB'},{id:'2',name:'Private foreign wallet',user_id:'owner-b'},{id:'3',name:'Archive wallet',active:false}]};
 window.transactions=[{id:10,category:'Fixture dining',tx_date:'2027-01-01',note:'fixture note',type:'Expense'},{id:11,category:'Foreign record',user_id:'owner-b'}];
 window.MMHGoalsV113={state:{owner:'owner-a',rows:[{id:4,name:'Fixture goal'}]}};
 window.MMHRecurringV114={state:{owner:'owner-b',rows:[{id:5,name:'Foreign schedule'}]}};
 window.MMHBudgetV110={state:{loadedOwner:'owner-a',month:'2027-01',loadedMonth:'2027-01',row:{category_budgets:{'Fixture housing':100}}}};
`;
const start=code.indexOf('  const norm='),end=code.indexOf('  function ensureSearch()',start);
const ctx=vm.createContext({window:{},localStorage:{getItem(){return ctx.testLang||'en'}},document:{body:{classList:{contains:()=>true}},documentElement:{hasAttribute:()=>false}},setTimeout});
vm.runInContext(seed+code.slice(start,end)+';this.collectQuery=q=>collect(q,owner());this.switchOwner=()=>{currentSessionUser.id="owner-b";sessionEpoch++};this.changeConfig=()=>{configOwner="owner-b"};',ctx);
for(const [lang,key,page,label] of [['en','future assets','forecast','Future Assets'],['zh','未来资产','forecast','未来资产'],['my','အနာဂတ်ပိုင်ဆိုင်မှု','forecast','အနာဂတ်ပိုင်ဆိုင်မှု'],['zh','报告','cashflow-analyze','现金流'],['en','reports','cashflow-analyze','Cash Flow'],['my','ဘတ်ဂျက်','budget','ဘတ်ဂျက်']]){
 ctx.testLang=lang;const r=ctx.collectQuery(key);assert.equal(r[0]?.page,page);assert.equal(r[0]?.label,label);
}
assert.equal(ctx.collectQuery('customer service')[0]?.kind,'support');assert.equal(ctx.collectQuery('客服')[0]?.kind,'support');
assert.equal(ctx.collectQuery('AI assistant').length,0);
assert.equal(ctx.collectQuery('Fixture wallet')[0]?.id,'1');
assert.equal(ctx.collectQuery('Fixture dining')[0]?.id,10);
assert.equal(ctx.collectQuery('Fixture goal')[0]?.id,4);
assert.equal(ctx.collectQuery('Fixture housing')[0]?.kind,'budget');
for(const q of ['Private foreign wallet','Archive wallet','Foreign schedule','Foreign record'])assert.equal(ctx.collectQuery(q).length,0,q);
ctx.switchOwner();assert.equal(ctx.collectQuery('Fixture wallet').length,0);assert.equal(ctx.collectQuery('budget')[0]?.page,'budget');
console.log('PASS R174 unit: EN/ZH/MY routes and labels, current report/forecast/support, data-owner filters, no AI fallback, existing page results during config loading');
if(!process.argv.includes('--unit-only')){
 const {chromium}=await import('playwright');
 const browser=await chromium.launch();
 try{
  const ids=['dashboard','transactions','accounts-page','invest','exchange','cashflow-analyze','budget','goals','recurring','forecast','settings'];
  const css='[hidden]{display:none!important}.mmh-global-search-v500:not(.wv-search-open){display:none}.page:not(.active){display:none}.mmh-search-result-v140{display:flex;align-items:center;gap:8px;width:100%;min-height:36px}.mmh-search-result-copy-v140{display:grid}';
  for(const [lang,query,expected] of [['en','future assets','Future Assets'],['zh','未来资产','未来资产'],['my','အနာဂတ်ပိုင်ဆိုင်မှု','အနာဂတ်ပိုင်ဆိုင်မှု']]){
   const mobile=lang==='my',context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1280,height:768},isMobile:mobile,hasTouch:mobile});
   try{
    const page=await context.newPage(),setup=seed+`
    localStorage.setItem('mmhvault_language_v3363',${JSON.stringify(lang)});
    window.routes=[];window.details=[];window.notices=0;window.support=0;
    window.setPage=id=>{mmhPageSwitchEpochR164++;document.querySelectorAll('.page').forEach(p=>p.classList.toggle('active',p.id===id));window.routes.push(id);window.dispatchEvent(new CustomEvent('mmhvault:page-visible',{detail:{page:id}}))};
    window.showTxTab=()=>{};window.mmhOpenAccountDetailV830=id=>window.details.push(id);window.openTransactionDetailV800=id=>window.details.push(id);window.mmhOpenSupportV1518=()=>window.support++;
    window.switchOwner=()=>{currentSessionUser={id:'owner-b'};sessionEpoch++;window.dispatchEvent(new Event('mmhvault:config-owner-changed'))};
    document.getElementById('mmhTopBellV500').onclick=()=>window.notices++;
    `;
    const html=`<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head><body class="mmh-workspace-active"><div class="mmh-global-search-v500"><input type="search" id="mmhGlobalSearchV500"></div><button id="mmhTopBellV500">Bell</button>${ids.map(id=>`<section class="page${id==='dashboard'?' active':''}" id="${id}">${id==='transactions'?'<input id="txSearch">':''}</section>`).join('')}<script>${setup}</script><script>(()=>{const $=id=>document.getElementById(id);${top}})()</script><script>${code}</script></body></html>`;
    await context.route('**/*',r=>r.request().url().startsWith('https://search-fixture.test/')?r.fulfill({contentType:'text/html; charset=utf-8',body:html}):r.abort());
    await page.goto('https://search-fixture.test/');assert.equal(await page.evaluate(()=>document.characterSet),'UTF-8');
    const toggle=page.locator('#wvSearchToggleV2'),input=page.locator('#mmhGlobalSearchV500'),results=page.locator('#mmhGlobalSearchResultsV140'),buttons=results.locator('[role=option]');
    const search=async q=>{if(!await input.isVisible())await toggle.click();await input.fill(q);await results.waitFor({state:'visible'});};
    await search(query);assert.equal(await buttons.first().locator('b').textContent(),expected);
    if(mobile)await buttons.first().tap();else await input.press('Enter');
    assert.equal(await page.evaluate(()=>routes.at(-1)),'forecast');
    await search('AI assistant');const routeCount=await page.evaluate(()=>routes.length);await input.press('Enter');assert.equal(await page.evaluate(()=>routes.length),routeCount);assert.equal(await page.evaluate(()=>support),0);
    await input.press('ArrowDown');assert.ok(await input.getAttribute('aria-activedescendant'));await input.press('Enter');await page.waitForFunction(()=>document.getElementById('txSearch').value==='AI assistant');
    await search('reports');await input.press('ArrowDown');await input.fill('budget');assert.equal(await input.getAttribute('aria-activedescendant'),null);
    await input.evaluate(el=>el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true})));assert.equal(await page.evaluate(()=>routes.at(-1)),'transactions');
    await input.press('Escape');assert.equal(await results.isVisible(),false);
    await search('customer service');await buttons.first().click();await page.waitForFunction(()=>support===1);assert.equal(await page.evaluate(()=>routes.at(-1)),'settings');
    await search('Fixture wallet');await input.press('Enter');await page.evaluate(()=>setPage('dashboard'));await page.waitForTimeout(175);assert.equal(await page.evaluate(()=>details.length),0);
    await search('Fixture dining');await input.press('Enter');await page.waitForFunction(()=>details.includes(10));
    await search('Fixture wallet');await input.press('Enter');await page.evaluate(()=>switchOwner());await page.waitForTimeout(170);assert.deepEqual(await page.evaluate(()=>details),[10]);
    await search('Fixture wallet');
    // On owner change without a verified config there is no private lookup option.
    assert.equal(await buttons.count(),0);assert.equal(await input.getAttribute('aria-expanded'),'true');
    console.log('PASS R174 isolated '+lang+' '+(mobile?'mobile':'desktop')+' search keyboard/touch, no misrouting, IME, owner and route guards');
   }finally{await context.close()}
  }
 }finally{await browser.close()}
}

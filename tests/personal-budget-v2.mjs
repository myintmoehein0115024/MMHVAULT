import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {projectIndependentBudgetB29} from '../js/mmhvault-budget-b29-r2-independent-currency.mjs';
import {budgetCurrencyIconB25,buildBudgetPreviewB25} from '../js/mmhvault-budget-b25-preview.mjs';
import {createIndependentCurrencyDraftB29,mountIndependentCurrencyB29} from '../js/mmhvault-budget-b29-r6-currency-ui-candidate.mjs';
import './personal-budget-r169-local.mjs';
import './personal-r172-excel-unit.mjs';
import './personal-r172-excel-lazy.mjs';
import './personal-r173-current-nav.mjs';
import './personal-r174-global-search.mjs';
import './personal-r175-picker-history.mjs';
import './personal-r176-settings-combo-scope.mjs';
import './personal-r177-legacy-history-decoration.mjs';
import './personal-r178-dialog-geometry.mjs';
import './personal-r179-dashboard-ticker.mjs';
const app=readFileSync('app.html','utf8');
const start=app.indexOf('<section class="page" id="budget"'),end=app.indexOf('<section class="page" id="goals"',start);
assert.ok(start>=0&&end>start);
const markup=app.slice(start,end).trim();
assert.match(app,/sharedIds=\["budgetCurrencyV110"/);
assert.match(app,/if\(!ok\|\|user\(\)\?\.id!==owner\|\|state\.month!==targetMonth\|\|state\.request!==request\|\|state\.persistedToken!==expectedToken\|\|state\.currencyDraft\|\|state\.saveBusy\)return/,'stale currency preference receipt must retain all current guards');
assert.match(app,/if\(page\?\.dataset\.b28Build==='candidate'\)\{page\.querySelector\('\.budget-quick-v147'\)\?\.remove\(\);return\}/,'current renderer removes old quick review instead of mounting it');
const css=[...app.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>|<link\b[^>]*href=["']([^"']+)["'][^>]*>/gi)].flatMap(m=>{
 if(m[1])return [m[1]];
 const file=m[2].split('?')[0].replace(/^\.\//,'');
 return /^css\/mmhvault-.*\.css$/.test(file)&&existsSync(file)?[readFileSync(file,'utf8')]:[];
});
assert.ok(css.some(s=>s.includes('Personal V2.0.62')));
const browser=await chromium.launch();
const copy=app.match(/const budgetCopyV262=Object\.freeze\(\{[\s\S]*?\n\}\);\nfunction budgetCopyTextV262[\s\S]*?\n\}\n/);
assert.ok(copy,'actual Budget translation source');
const translator=new Function(copy[0]+';return budgetCopyTextV262;')();
const fixtureEl={closest:s=>s==='#budget'?{}:null},categoryEl={closest:s=>s==='#budget'||s.includes('.budget-category-name-v110>span')?{}:null};
for(const lang of ['en','zh','my']){
 for(const base of ['No category limit','QUICK REVIEW','Category limits: ฿ 23,000.00','145.92% used · ฿ 10,331.11 over budget','Budget exceeded by ฿ 10,331.11. Review this month’s individual spending or adjust the plan.','2 expense records could not be converted because an exchange rate is unavailable.']){
 const t=translator(base,fixtureEl,lang);if(lang==='en')assert.equal(t,base);else assert.notEqual(t,base);
 if(base.includes('฿')){
  const amounts=s=>s.match(/฿ \d[\d,]*\.\d{2}(?!\d)/g)||[];
  assert.ok(amounts(base).length>0,'fixture contains a formatted amount');
  assert.deepEqual(amounts(t),amounts(base),`${lang}: ${base}`);
 }
 }
 assert.equal(translator('Spent',categoryEl,lang),'Spent','member category name preserved');
 assert.equal(translator('Spent',{closest:()=>null},lang),'Spent','other pages untouched');
}
try{
 // Run the actual app text/attribute engine in Chromium, without booting auth,
 // finance services or the unrelated Invest/Transactions translation surfaces.
 const actual=(start,end)=>{
  const a=app.indexOf(start),b=app.indexOf(end,a+start.length);
  assert.ok(a>=0&&b>a,start);return app.slice(a,b);
 };
 const engine=copy[0]+actual('const goalCopyV263=','const mmhI18nTextStateV135=new WeakMap();')+actual('function translateAttributes(root){','function translateDynamicText(base){')+actual('const mmhI18nTextStateV135=new WeakMap();','window.mmhI18nTextV135=')+actual('function walk(root){','function syncLanguageChoices()');
 const switchPage=await browser.newPage();
 try{
  await switchPage.route('**/*',r=>r.abort());
  await switchPage.setContent('<section id="budget" aria-label="Budget"><h2>Monthly Budget</h2><label>Month<input aria-label="Budget month"></label><div id="progress">145.92% used · ฿ 10,331.11 over budget</div><div class="budget-category-name-v110"><span>Spent</span></div><div class="budget-category-meta-v110"><span>Spent <b>฿ 1,607.00</b></span></div></section>');
  const results=await switchPage.evaluate(({engine})=>{
   const run=new Function(engine+`
    let lang='en';
    const investCopySurfaceV236=()=>false,txUiSurfaceV2=()=>false;
    const root=document.querySelector('#budget'),progress=root.querySelector('#progress');
    const read=()=>({title:root.querySelector('h2').textContent,label:root.getAttribute('aria-label'),month:root.querySelector('input').getAttribute('aria-label'),progress:progress.textContent,category:root.querySelector('.budget-category-name-v110 span').textContent,amount:root.querySelector('.budget-category-meta-v110 b').textContent});
    const states=[];
    for(const next of ['en','zh','my','en']){lang=next;translateRoot(root);states.push(read());}
    lang='zh';translateRoot(root);progress.firstChild.nodeValue='80.00% used · ฿ 4,500.00 remaining';translateRoot(root);states.push(read());
    lang='my';translateRoot(root);states.push(read());
    lang='en';translateRoot(root);states.push(read());
    return states;`);
   return run();
  },{engine});
  assert.equal(results.length,7);
  for(const [index,lang] of ['en','zh','my','en','zh','my','en'].entries()){
   const state=results[index],base=index<4?'145.92% used · ฿ 10,331.11 over budget':'80.00% used · ฿ 4,500.00 remaining';
   assert.deepEqual(state,{title:translator('Monthly Budget',fixtureEl,lang),label:translator('Budget',fixtureEl,lang),month:translator('Budget month',fixtureEl,lang),progress:translator(base,fixtureEl,lang),category:'Spent',amount:'฿ 1,607.00'},`language switch ${index} ${lang}`);
  }
  console.log('PASS isolated Budget actual translation-engine switch and dynamic refresh: 7 states');
 }finally{await switchPage.close();}
 // Current B28/B29 explicitly hides the legacy KPI strip and quick review.
 // Exercise actual production B29 renderer with verified, synthetic leaf rollup; no auth, API or save dispatch.
 const scope={owner:'11111111-1111-4111-8111-111111111111',token:'22222222-2222-4222-8222-222222222222',month:'2027-01',categoryRevision:1,accountingCurrency:'THB'};
 const eids={type:'expense',transaction:'expense-tx',category:'transport'},pids={type:'personal',transaction:'personal-tx',category:'food'};
 const key=(ids,child)=>JSON.stringify([ids.type,ids.transaction,ids.category,...(child===undefined?[]:[child])]);
 const expenseId=key(eids,'taxi'),personalId=key(pids);
 const leaf=(id,name,amountMinor)=>({id,name,amountMinor,archived:false,editable:true,children:[]});
 const rollup={status:'preview-ready',writeEnabled:false,monthlyMinor:2250000,review:[],groups:[
  {group:'Expense',amountMinor:2000000,rows:[{id:key(eids),name:'Transport',amountMinor:2000000,archived:false,editable:false,children:[leaf(expenseId,'Taxi',2000000)]}]},
  {group:'Personal',amountMinor:250000,rows:[leaf(personalId,'Food',250000)]}
 ]};
 const projection={owner:scope.owner,revision:1,month:scope.month,currency:'THB',income:45000,spent:32831.11,groups:[
  {group:'Expense',spent:30100,rows:[{spent:30100,roots:[{ids:eids,spent:30100,children:[{id:'taxi',spent:30100,children:[]}]}]}]},
  {group:'Personal',spent:2731.11,rows:[{spent:2731.11,roots:[{ids:pids,spent:2731.11,children:[]}]}]}
 ]};
 const input={scope,rollup,projection,codes:['THB','USD'],rates:{THB:35}};
 const source=[projectIndependentBudgetB29,budgetCurrencyIconB25,buildBudgetPreviewB25,createIndependentCurrencyDraftB29,mountIndependentCurrencyB29].map(fn=>fn.toString()).join('\n');
 const sample=createIndependentCurrencyDraftB29({...input,current:()=>true,locale:'en'});
 assert.ok(sample,'actual current B29 draft accepts synthetic leaf projection');
 assert.equal(sample.read().view.monthly.budget,22500);assert.equal(sample.read().view.monthly.spent,32831.11);
 assert.equal(sample.read().view.monthly.remaining,22500-32831.11);assert.equal(sample.read().writeEnabled,false);
 sample.dispose();
 for(const width of [320,393,768,1440])for(const lang of ['en','zh','my'])for(const light of [false,true]){
  const page=await browser.newPage({viewport:{width,height:844}});
  await page.route('**/*',r=>r.abort());
  try{
   // Match production standards mode and initial stylesheet cascade. The old
   // fragment omitted the doctype (BackCompat) and injected styles one at a time.
   const styles=css.map(content=>'<style>'+content+'</style>').join('');
   await page.setContent('<!DOCTYPE html><html lang="'+lang+'"><head>'+styles+'</head><body class="mmh-workspace-active '+(light?'light':'')+'"><main class="wrap">'+markup.replace('class="page" id="budget"','class="page active" id="budget"')+'</main></body></html>');
   assert.equal(await page.evaluate(()=>document.compatMode),'CSS1Compat');
   const mounted=await page.evaluate(({source,input,lang})=>{
    const root=document.querySelector('#budget'),host=root.querySelector('#mmhBudgetB28Host');
    const run=new Function('input','lang','host',source+`
     const draft=createIndependentCurrencyDraftB29({...input,current:()=>true,locale:lang});
     if(!draft)return false;
     const translate=(en,zh,my)=>lang==='zh'?(zh??en):lang==='my'?(my??en):en;
     let groupConfig={version:1,groups:[{id:'personal',name:null},{id:'fixed',name:null},{id:'family',name:null}],assignments:{}};
     const groupPreferences={read:()=>groupConfig,write:next=>{groupConfig=next;return true}};
     const ui=mountIndependentCurrencyB29({host,draft,translate,externalDisplay:true,showCandidateNotice:false,groupPreferences});
     window.fixtureB29={draft,ui};return !!ui;`);
    return run(input,lang,host);
   },{source,input,lang});
   assert.equal(mounted,true,'actual B29 UI mounted');
   // Measure settled layout, not the intermediate font/paint frame. No fixed sleeps,
   // no retries and no relaxed overflow bounds.
   await page.evaluate(async()=>{await document.fonts.ready;await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))});
   const result=await page.evaluate(()=>{
    const root=document.querySelector('#budget'),host=root.querySelector('#mmhBudgetB28Host'),rect=e=>e.getBoundingClientRect();
    const wrap=host.querySelector('.b25-table-wrap'),metrics=[...host.querySelectorAll('.b25-stats>div')];
    const available=e=>{const r=rect(e);return r.width>0&&r.height>0};
    const boundary=rect(host);
    const protruding=[...host.querySelectorAll('*')].filter(e=>{const r=rect(e);return r.width>0&&r.height>0&&(!e.closest('.b25-table-wrap')||e===wrap)&&(r.right>boundary.right+2||r.left<boundary.left-2||e.scrollWidth-e.clientWidth>2&&getComputedStyle(e).overflowX==='visible')}).map(e=>{const r=rect(e),style=getComputedStyle(e);return {tag:e.tagName,className:String(e.className),width:r.width,left:r.left,right:r.right,clientWidth:e.clientWidth,scrollWidth:e.scrollWidth,overflowX:style.overflowX,font:style.fontFamily}}).slice(0,15);
    const geometry=[host,host.querySelector('.b25-preview'),host.querySelector('.b25-group'),wrap,wrap.querySelector('table')].map(e=>{const r=rect(e),c=getComputedStyle(e);return {className:e.className,width:r.width,clientWidth:e.clientWidth,scrollWidth:e.scrollWidth,overflowX:c.overflowX,position:c.position,boxSizing:c.boxSizing}});
    return {viewport:innerWidth,compatMode:document.compatMode,fontStatus:document.fonts.status,geometry,root:rect(root).width,overflow:root.scrollWidth-root.clientWidth,host:rect(host).width,hostOverflow:host.scrollWidth-host.clientWidth,protruding,summary:available(host.querySelector('.b25-summary')),metrics:metrics.map(e=>available(e)),table:available(wrap),tableScroll:wrap.scrollWidth-wrap.clientWidth,tableContained:rect(wrap).right<=rect(host).right+2,
     legacy:getComputedStyle(root.querySelector('.budget-kpis-v110')).display,quickCount:root.querySelectorAll('.budget-quick-v147').length,legacyCards:root.querySelectorAll('.budget-kpi-v110').length,rows:host.querySelectorAll('.b25-row').length,inputs:host.querySelectorAll('.b25-input').length,title:host.querySelector('.b25-summary h2').textContent,writeEnabled:window.fixtureB29.draft.read().writeEnabled};
   });
   assert.ok(result.root>0&&result.overflow<=2&&result.host>0&&result.hostOverflow<=2&&result.tableContained,JSON.stringify(result));
   assert.equal(result.summary,true);assert.equal(result.metrics.length,6);assert.ok(result.metrics.every(Boolean),JSON.stringify(result));
   assert.ok(result.table);assert.equal(result.rows,3);assert.equal(result.inputs,2);assert.equal(result.legacyCards,4);
   assert.equal(result.legacy,'none','obsolete cards stay hidden');assert.equal(result.quickCount,0,'obsolete quick links are not mounted');
   assert.ok(result.title.startsWith({en:'Monthly Budget',zh:'月度预算',my:'လစဉ် ဘတ်ဂျက်'}[lang]));assert.equal(result.writeEnabled,false);
   const toggle=page.locator('.b25-toggle');await toggle.click();assert.equal(await page.locator('.b25-row').count(),2);await toggle.click();assert.equal(await page.locator('.b25-row').count(),3);
   // Read-only parent total; real leaf input changes only the isolated draft, never persistence.
   const field=page.locator('tr[data-b25-node]').filter({hasText:'Taxi'}).locator('.b25-input');
   await field.fill('21000');
   const edited=await page.evaluate(()=>({monthly:window.fixtureB29.draft.read().view.monthly.budget,dirty:window.fixtureB29.draft.read().dirty,writeEnabled:window.fixtureB29.draft.read().writeEnabled}));
   assert.deepEqual(edited,{monthly:23500,dirty:true,writeEnabled:false});
   assert.ok(await page.locator('.b169-draft-hint').isVisible());assert.equal(await page.locator('.b169-edit-total strong').textContent(),await page.evaluate(()=>window.fixtureB29.draft.read().view.monthly.amountText));
   // R170 group manager must be a bounded V2 modal in every viewport/locale/theme.
   const manager=page.locator('.b170-manage'),dialog=page.locator('.b170-group-dialog');
   // JSON array IDs contain quotes; use explicit DOM-escaped selectors.
   const byNode=(cls,id)=>dialog.locator(cls+'[data-node="'+id.replaceAll('\\','\\\\').replaceAll('"','\\"')+'"]');
   await manager.click();assert.equal(await dialog.evaluate(e=>e.open),true);
   assert.equal(await dialog.locator('select').count(),0,'no OS-native dropdowns in group manager');
   const geom=await dialog.evaluate(e=>{const r=e.getBoundingClientRect(),c=e.querySelector('.b170-dialog-content'),tree=e.querySelector('.b170-tree');return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,w:innerWidth,h:innerHeight,dialog:e.scrollWidth-e.clientWidth,content:c.scrollWidth-c.clientWidth,tree:tree.scrollWidth-tree.clientWidth}});
   assert.ok(geom.left>=-1&&geom.right<=geom.w+1&&geom.top>=-1&&geom.bottom<=geom.h+1&&geom.dialog<=2&&geom.content<=2&&geom.tree<=2,JSON.stringify(geom));
   assert.equal(await dialog.locator('.b170-dialog-footer button').last().isDisabled(),true);
   // R171: actual computed V2 palette; header/footer no longer inherit black
   // legacy chrome and controls no longer inherit global gradients.
   const chrome=await dialog.evaluate(e=>{
    const css=el=>{const c=getComputedStyle(el);return {bg:c.backgroundColor,image:c.backgroundImage,color:c.color}};
    const input=e.querySelector('.b170-tree-checkbox input'),mark=input.nextElementSibling;
    return {panel:css(e),head:css(e.querySelector('.b170-dialog-head')),foot:css(e.querySelector('.b170-dialog-footer')),search:css(e.querySelector('.b170-search')),action:css(e.querySelector('.b170-dialog-footer .primary')),add:css(e.querySelector('.b170-name-row .btn')),clear:css(e.querySelector('.b170-close')),input:{opacity:getComputedStyle(input).opacity,type:input.type,aria:input.getAttribute('aria-label')},mark:{hidden:mark.getAttribute('aria-hidden'),pointer:getComputedStyle(mark).pointerEvents,bg:getComputedStyle(mark).backgroundColor,width:mark.getBoundingClientRect().width}};
   });
   assert.equal(chrome.panel.bg,chrome.head.bg);assert.equal(chrome.panel.bg,chrome.foot.bg);
   for(const k of ['panel','head','foot','search','action','add','clear'])assert.equal(chrome[k].image,'none',k+' must be neutral');
   assert.equal(chrome.action.bg,chrome.search.bg,'disabled assignment uses raised surface, not gold');
   assert.equal(chrome.panel.bg,light?'rgb(255, 255, 255)':'rgb(28, 37, 49)');
   assert.equal(chrome.input.type,'checkbox');assert.equal(chrome.input.opacity,'0');assert.ok(chrome.input.aria);
   assert.equal(chrome.mark.hidden,'true');assert.equal(chrome.mark.pointer,'none');assert.equal(chrome.mark.width,18);assert.equal(chrome.mark.bg,chrome.search.bg);

   if(width===393&&!light){
    const parent=byNode('input',key(eids)),child=byNode('input',expenseId),food=byNode('input',personalId);
    await byNode('button',key(eids)).click();await parent.check();assert.equal(await child.isChecked(),true);
    await child.uncheck();assert.equal(await parent.isChecked(),false);await child.check();await food.check();
    const markStyle=await child.evaluate(e=>{const v=e.nextElementSibling,c=getComputedStyle(v);return {bg:c.backgroundColor,content:getComputedStyle(v,'::after').content}});
    assert.notEqual(markStyle.bg,chrome.mark.bg);assert.equal(markStyle.content,'""','checked box paints its tick');

    const search=dialog.locator('input[type=search]');await search.fill('Taxi');assert.equal(await food.count(),0);assert.equal(await child.isChecked(),true);
    await search.fill('');assert.equal(await food.isChecked(),true);
    await dialog.locator('.b170-group-choice[data-group=fixed]').click();const enabled=await dialog.locator('.b170-dialog-footer button').last().evaluate(e=>{const c=getComputedStyle(e);return {disabled:e.disabled,bg:c.backgroundColor,image:c.backgroundImage}});
    assert.equal(enabled.disabled,false);assert.equal(enabled.bg,markStyle.bg);assert.equal(enabled.image,'none');
    await dialog.locator('.b170-dialog-footer button').last().click();assert.equal(await dialog.evaluate(e=>e.open),false);
    const expectedAll=await page.evaluate(()=>window.fixtureB29.draft.read().view.formatAmount(23500).replace(/ THB$/,''));assert.equal(await page.locator('.b169-group-card[data-group=fixed] strong').textContent(),expectedAll);
    const badge=page.locator('tr[data-b25-node]').filter({hasText:'Food'}).locator('.b170-row-group');assert.equal(await badge.getAttribute('data-group'),'fixed');
    await badge.click();assert.equal(await food.isChecked(),true);await dialog.locator('.b170-group-choice[data-group=personal]').click();await dialog.locator('.b170-dialog-footer button').last().click();
    const expected=await page.evaluate(()=>window.fixtureB29.draft.read().view.formatAmount(21000).replace(/ THB$/,''));assert.equal(await page.locator('.b169-group-card[data-group=fixed] strong').textContent(),expected);assert.equal(await badge.getAttribute('data-group'),'personal');
    await badge.click();await dialog.locator('.b170-name-row input').fill('Travel');await dialog.locator('.b170-name-row button').click();assert.equal(await page.locator('.b169-group-card').count(),5);assert.equal(await dialog.locator('.b170-group-choice[data-group=custom-1]').getAttribute('aria-pressed'),'true');
    await dialog.locator('.b170-dialog-footer button').last().click();assert.equal(await badge.getAttribute('data-group'),'custom-1');
    await badge.click();await dialog.locator('.b170-group-choice[data-group=family]').click();await page.keyboard.press('Escape');assert.equal(await badge.getAttribute('data-group'),'custom-1','cancel must not assign');
    await manager.click();await dialog.locator('.b170-custom-row button').click();assert.equal(await page.locator('.b169-group-card').count(),5,'remove requires confirmation');await dialog.locator('.b170-custom-row button').click();
    assert.equal(await page.locator('.b169-group-card').count(),4);assert.equal(await badge.getAttribute('data-group'),'');assert.equal(await page.evaluate(()=>window.fixtureB29.draft.read().view.monthly.budget),23500);
   }else{await page.keyboard.press('Escape');assert.equal(await dialog.evaluate(e=>e.open),false)}
   console.log('PASS isolated current B29 Budget fixture',width,lang,light?'light':'dark');
  }finally{await page.close()}
 }
 // Actual page adapter, draft cache, UI model and browser storage in a fully intercepted origin.
 // The transport and saved snapshot are synthetic; no actual authentication, network or save.
 const integration=await browser.newPage({viewport:{width:768,height:844}});
 try{
  const allowed=new Set(['mmhvault-budget-b29-r21-page-candidate.mjs','mmhvault-budget-b29-r6-currency-ui-candidate.mjs','mmhvault-budget-b29-r2-independent-currency.mjs','mmhvault-budget-b25-preview.mjs','mmhvault-budget-b24-leaf-rollup-candidate.mjs','mmhvault-budget-r169-local.mjs']);
  await integration.route('**/*',async route=>{const u=new URL(route.request().url());if(u.origin!=='https://budget-fixture.test')return route.abort();if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!DOCTYPE html><html><body><select id="currency"><option>THB</option><option>USD</option></select><div id="host"></div></body></html>'});const leaf=u.pathname.split('/').pop();if(u.pathname.startsWith('/js/')&&allowed.has(leaf))return route.fulfill({contentType:'text/javascript',body:readFileSync('js/'+leaf,'utf8')});return route.abort()});
  const mount=async token=>{await integration.evaluate(async({input,token,expenseId})=>{
   const p=structuredClone(input.projection);p.status='set';p.groups[0].rows[0].name='Transport';p.groups[1].rows[0].name='Food';for(const g of p.groups)for(const row of g.rows)for(const root of row.roots){root.archived=false;for(const child of root.children){child.archived=false;child.name='Taxi'}}
   const budget={user_id:p.owner,budget_month:p.month+'-01',currency:p.currency,budget_write_token:token,budget_expected_token:null,budget_rollup_mode:'leaf-rollup-v1',monthly_amount:20000,category_budgets:{Transport:20000},personal_category_budgets:{Food:2500},m004_child_budget:{version:1,owner:p.owner,month:p.month,currency:p.currency,parentToken:token,categoryRevision:p.revision,revision:1,allocations:{[expenseId]:2000000}},budget_originals_b29:null};
   const {mountBudgetPageB29}=await import('/js/mmhvault-budget-b29-r21-page-candidate.mjs');const host=document.querySelector('#host'),displayPicker=document.querySelector('#currency');
   window.mountR169=()=>mountBudgetPageB29({host,controller:{readPreview:()=>({projection:p,budget,current:()=>true}),dispose(){}},transport:{read:async()=>({status:'ready',row:budget}),dispose(){},cancel(){}},current:()=>true,scope:()=>({owner:p.owner,month:p.month,currency:p.currency}),displayPicker,codes:input.codes,displayRates:()=>input.rates,readSavedRates:()=>{throw Error('No save allowed')},initialDisplay:localStorage.getItem('fixtureCurrency'),onDisplayChange:(next,explicit)=>{if(explicit)localStorage.setItem('fixtureCurrency',next)}});
   window.pageR169=window.mountR169();
  },{input,token,expenseId});await integration.locator('.b25-input').first().waitFor()};
  await integration.goto('https://budget-fixture.test/');await mount(scope.token);await integration.locator('.b25-input').first().fill('21000');
  assert.equal(await integration.evaluate(()=>window.pageR169.previewCurrency('USD')),true);assert.equal(await integration.locator('#currency').inputValue(),'USD');
  await integration.evaluate(()=>window.pageR169.dispose());await integration.reload();await mount(scope.token);
  assert.equal(await integration.locator('.b25-input').first().inputValue(),'21000');assert.equal(await integration.locator('#currency').inputValue(),'USD');assert.ok(await integration.locator('.b169-draft-hint').isVisible());
  await integration.evaluate(()=>window.pageR169.dispose());await mount('44444444-4444-4444-8444-444444444444');assert.equal(await integration.locator('.b25-input').first().inputValue(),'20000');assert.equal(await integration.locator('#currency').inputValue(),'USD');assert.equal(await integration.locator('.b169-draft-hint').isVisible(),false);
  console.log('PASS R169 actual page mount and reload with session draft, remembered display currency and stale-token isolation');
 }finally{await integration.close()}
}finally{await browser.close()}

import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const app=readFileSync(new URL('../app.html',import.meta.url),'utf8');
const code=app.match(/<script id="mmhvault-responsive-navigation-v570-script">([\s\S]*?)<\/script>/)?.[1];
const style=app.match(/<style id="mmhvault-planning-nav-current-r173">([\s\S]*?)<\/style>/)?.[1];
assert.ok(code&&style);
new vm.Script(code);
// Run the exact production sync helper in a small DOM model as an offline unit test.
const start=code.indexOf('  const planningCurrentLabelsR173='),end=code.indexOf('  function currentPage()',start);
const a=code.indexOf('  function syncPageButtons('),b=code.indexOf('  function setViewImmediate(',a);
assert.ok(start>=0&&end>start&&a>=0&&b>a);
let lang='en',created=0;
function button(page){
  let hint=null,active=false,attrs=new Map();
  const copy={querySelector:()=>hint,append(h){hint=h;h.remove=()=>{hint=null}}};
  return {dataset:{morePage:page},classList:{toggle:(_,v)=>active=v},getAttribute:k=>attrs.get(k)||null,hasAttribute:k=>attrs.has(k),setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k),querySelector:()=>copy,state:()=>({active,current:attrs.get('aria-current')||null,hint:hint?.textContent||''})};
}
const forecast=button('forecast'),market=button('exchange'),scope={querySelectorAll:()=>[forecast,market]};
const ctx=vm.createContext({localStorage:{getItem:()=>lang},document:{createElement:()=>{created++;return {textContent:''}}}});
vm.runInContext('const extraPages=new Set(["budget","goals","recurring"]);'+code.slice(start,end)+code.slice(a,b)+';this.sync=syncPageButtons;',ctx);
ctx.sync(scope,'budget');assert.deepEqual(forecast.state(),{active:true,current:null,hint:'Current: Budget'});
ctx.sync(scope,'budget');assert.equal(created,1,'same current page must retain hint node');
lang='zh';ctx.sync(scope,'goals');assert.equal(forecast.state().hint,'当前：财务目标');assert.equal(created,1);
lang='my';ctx.sync(scope,'recurring');assert.equal(forecast.state().hint,'လက်ရှိ: ပုံမှန်ငွေပေးချေမှု');
ctx.sync(scope,'forecast');assert.deepEqual(forecast.state(),{active:true,current:'page',hint:''});
ctx.sync(scope,'exchange');assert.deepEqual(forecast.state(),{active:false,current:null,hint:''});assert.equal(market.state().current,'page');
ctx.sync(scope,'dashboard');assert.equal(market.state().current,null);
assert.ok(code.includes("new URLSearchParams(location.search).get('ios-layout-check')==='1'"));
assert.ok(app.includes("window.addEventListener('mmh:ios-layout-diagnostic'")&&app.includes('if(taps===5)'));
console.log('PASS R173 unit: exact route aria-current, three-locale parent hint, no duplicate hint, stale reset, retained iOS diagnostic opt-in');
if(!process.argv.includes('--unit-only')){
  const {chromium}=await import('playwright');
  const browser=await chromium.launch();
  try{
    const ids=['dashboard','accounts-page','transactions','invest','cashflow-analyze','exchange','forecast','budget','goals','recurring','settings'];
    const setup=`localStorage.setItem('mmhvault_language_v3363',LANG);window.navTargets=[];window.diagnosticCount=0;window.addEventListener('mmh:ios-layout-diagnostic',()=>window.diagnosticCount++);const db={rpc:async()=>({data:false,error:null}),auth:{onAuthStateChange(){}}};window.present=id=>{document.querySelectorAll('.page').forEach(p=>p.classList.toggle('active',p.id===id));window.dispatchEvent(new CustomEvent('mmhvault:page-presented-r165',{detail:{page:id}}));window.dispatchEvent(new CustomEvent('mmhvault:page-visible',{detail:{page:id}}));};window.setPage=id=>{window.navTargets.push(id);window.present(id)};`;
    const baseCss='#moreNavMenu:not(.open),[hidden]{display:none!important}.page:not(.active){display:none}body{font:14px sans-serif}button{font:inherit}#wvRailMore,#moreNavMenu{width:210px}button[data-more-page]{max-width:100%;white-space:normal}';
    for(const mode of ['desktop','mobile'])for(const locale of ['en','zh','my']){
      const context=await browser.newContext({viewport:mode==='desktop'?{width:1366,height:768}:{width:390,height:844},isMobile:mode==='mobile',hasTouch:mode==='mobile'});
      const page=await context.newPage();
      const html=`<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${baseCss}\n${style}</style></head><body class="mmh-workspace-active"><header id="header"><span id="headerDisplayName">Fixture</span></header><nav id="bottomNav"><button id="moreNavButton" aria-expanded="false">More</button></nav><div id="moreNavMenu"></div><main>${ids.map(i=>`<section id="${i}" class="page${i==='budget'?' active':''}"></section>`).join('')}</main><script>${setup.replace('LANG',JSON.stringify(locale))}\n${code}</script></body></html>`;
      await context.route('**/*',r=>r.request().url().startsWith('https://nav-fixture.test/')?r.fulfill({contentType:'text/html; charset=utf-8',body:html}):r.abort());
      await page.goto('https://nav-fixture.test/');
      assert.equal(await page.evaluate(()=>document.characterSet),'UTF-8');
      const more=page.locator('#moreNavButton'),root=page.locator(mode==='desktop'?'#wvRailMore':'#moreNavMenu');
      if(mode==='mobile')await more.click();
      const parent=root.locator('[data-more-page="forecast"]'),hint=parent.locator('.mmh-nav-current-subpage-r173');
      const expected={en:['Current: Budget','Current: Goals','Current: Recurring'],zh:['当前：预算','当前：财务目标','当前：周期记录'],my:['လက်ရှိ: ဘတ်ဂျက်','လက်ရှိ: ရည်မှန်းချက်များ','လက်ရှိ: ပုံမှန်ငွေပေးချေမှု']}[locale];
      assert.equal(await hint.textContent(),expected[0]);assert.ok(await hint.isVisible());assert.equal(await parent.getAttribute('aria-current'),null);assert.equal(await more.getAttribute('aria-current'),null);
      assert.equal(await page.locator('#mmhIOSLayoutDiagnosticV2117').count(),0,'normal menu has no diagnostic');
      await page.evaluate(()=>window.present('goals'));assert.equal(await hint.textContent(),expected[1]);
      await page.evaluate(()=>window.present('recurring'));assert.equal(await hint.textContent(),expected[2]);assert.equal(await hint.count(),1);
      await parent.click();assert.deepEqual(await page.evaluate(()=>window.navTargets),['forecast']);assert.equal(await hint.count(),0);assert.equal(await parent.getAttribute('aria-current'),'page');
      if(mode==='mobile')await more.click();
      // Route and language changes must clear/recreate only the current child hint.
      await page.evaluate(()=>window.present('exchange'));assert.equal(await parent.getAttribute('aria-current'),null);assert.equal(await root.locator('[data-more-page="exchange"]').getAttribute('aria-current'),'page');
      await page.evaluate(()=>window.present('budget'));assert.equal(await hint.textContent(),expected[0]);
      await page.evaluate(()=>{localStorage.setItem('mmhvault_language_v3363','zh');window.dispatchEvent(new Event('mmhvault-language-change'))});
      assert.equal(await hint.textContent(),'当前：预算');assert.equal(await hint.count(),1);
      await page.evaluate(()=>window.present('dashboard'));assert.equal(await hint.count(),0);assert.equal(await parent.getAttribute('aria-current'),null);
      if(mode==='mobile'){
        await page.goto('https://nav-fixture.test/?ios-layout-check=1');await page.locator('#moreNavButton').click();
        const diagnostic=page.locator('#mmhIOSLayoutDiagnosticV2117');assert.equal(await diagnostic.count(),1);await diagnostic.click();assert.equal(await page.evaluate(()=>window.diagnosticCount),1);
      }
      await context.close();
    }
    console.log('PASS R173 isolated Chromium: desktop/mobile three locales, real responsive nav script, current subpage label, route/locale transitions, parent click, diagnostic opt-in');
  }finally{await browser.close()}
}

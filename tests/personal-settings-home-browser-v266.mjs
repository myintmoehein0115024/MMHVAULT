import '../market-history-candidate/currency-latest-worker.test.mjs';
import '../market-history-candidate/currency-only-probe-worker.test.mjs';
import '../market-history-candidate/currency-latest-only.test.mjs';
import '../market-history-candidate/staging-identity-qa-run-gate.test.mjs';
import '../market-history-candidate/staging-identity-qa-runner.test.mjs';
import '../market-history-candidate/personal-market-auth.test.mjs';
import '../market-history-candidate/personal-market-supabase-identity.test.mjs';
import './personal-gold-accuracy-v2102.mjs';
import './personal-exchange-reference-v2100.mjs';
// V2.0.66 isolated Settings overview cascade QA; synthetic profile only, no production requests.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium,webkit} from 'playwright';
const app=readFileSync(new URL('../app.html',import.meta.url),'utf8');
const external=readFileSync(new URL('../css/mmhvault-settings-life-p928.css',import.meta.url),'utf8');
const final=app.match(/<style id="mmhvault-personal-settings-home-v266">([\s\S]*?)<\/style>/)?.[1];
const grouping=app.match(/<script id="mmhvault-settings-template-groups-v7">([\s\S]*?)<\/script>/)?.[1];
assert(final&&grouping,'actual new CSS and legacy grouping script required');
const install=app.match(/<script id="mmhvault-settings-control-feedback-v4">([\s\S]*?)<\/script>/)?.[1];assert(install,'actual install dialog script');
const css=[...app.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>|<link\b[^>]*href="css\/mmhvault-settings-life-p928\.css[^"]*"[^>]*>/gi)].map(m=>'<style>'+(m[1]??external)+'</style>').join('');
const items=[['general','General','⚙'],['security','Password &amp; devices','⌑'],['icon','App icon','▣'],['data','Data &amp; backup','⇩']];
const buttons=items.map(([id,title,icon])=>'<button type="button" class="st-nav" aria-controls="stPage_'+id+'"><span class="st-icon" aria-hidden="true">'+icon+'</span><span class="st-nav-name">'+title+'</span><span class="st-chevron" aria-hidden="true">›</span></button>').join('');
const stats=['Day streak','Days recorded','Transactions'].map((x,i)=>'<div><b>'+[19,91,271][i]+'</b><small>'+x+'</small></div>').join('');
const html='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+css+'</head><body class="mmh-workspace-active"><main class="wrap"><section id="settings" class="page active"><h1>Settings</h1><div id="stSettingsHomeV3" class="st-home"><div id="settingsPanelAccountV371"><div class="panel"><div class="toolbar"><h2>My profile</h2><button class="btn danger">Logout</button></div><div class="account-center-v375"><div class="account-center-card-v375"><div class="account-center-head-v375"><div class="account-center-avatar-v375">MF</div><div><div class="account-center-name-v375">Sample profile</div><div class="account-center-email-v375">sample-long-address@example.invalid</div></div></div><div class="st-stats">'+stats+'</div><button class="st-nav st-profile-link">Edit profile</button></div></div></div></div><nav class="st-home-menu">'+buttons+'</nav></div>'+items.map(([id])=>'<section id="stPage_'+id+'" class="st-page" hidden>'+(id==='general'?'<div class="st-group"><div class="st-rows"><label class="st-row"><span class="st-icon">$</span><span>Default display currency</span><select><option>USD</option></select></label><label class="st-row"><span class="st-icon">Aa</span><span>Font style</span><select><option>System</option></select></label><div id="stFontPreviewV265">Balance · Income · Expenses</div><p id="stFontNoteV265">Font note</p><p id="stFontStatusV265" role="status"></p></div></div>':'Mock detail')+'</section>').join('')+'</section></main></body></html>';
const engine=process.env.MMH_SETTINGS_BROWSER||'chromium';
assert(['chromium','webkit'].includes(engine));
const browser=await (engine==='webkit'?webkit:chromium).launch({headless:true});
try{
 const context=await browser.newContext({viewport:{width:1500,height:900}});
 const origin='https://mmh-settings-layout.invalid';
 await context.route('**/*',route=>{const url=new URL(route.request().url());if(url.href===origin+'/')return route.fulfill({status:200,contentType:'text/html',body:html});if(url.origin===origin&&(/^\/images\/mmhvault-install-(ios|ipad|android-chrome|desktop)-v271\.webp$/.test(url.pathname)||url.pathname==='/images/mmhvault-v2-auth-mark.webp'))return route.fulfill({status:200,contentType:'image/webp',body:readFileSync(new URL('..'+url.pathname,import.meta.url))});return route.abort()});
 const page=await context.newPage();
 await page.goto(origin+'/');
 await page.addScriptTag({content:install});
 await page.addScriptTag({content:grouping});
 await page.evaluate(()=>{const last=document.querySelector('.st-template-group:last-child');for(const [cls,text] of [['fb-nav','Feedback center'],['st-nav cs-entry-v1518','Live support']]){const b=document.createElement('button');b.className=cls;b.textContent=text;last.append(b)}});
 assert.equal(await page.locator('.st-template-group').count(),3);
 assert.equal(await page.locator('#settings>h1').isVisible(),false,'duplicate page title suppressed');
 assert.equal(await page.locator('.st-template-legacy-support-v268').isVisible(),false);
 assert.equal(await page.locator('.st-home-menu [aria-controls="stPage_icon"]').count(),0);
 assert.equal(await page.locator('#stPage_general [aria-controls="stPage_icon"]').count(),0);
 assert.equal(await page.locator('#stPage_general #stAppIconGuideV270').count(),1);
 assert.deepEqual(await page.locator('.st-template-group:nth-child(2) [aria-controls]').evaluateAll(es=>es.map(e=>e.getAttribute('aria-controls'))),['stPage_security','stPage_data']);
 let cases=0;
 for(const width of [360,760,1100,1500]){
  await page.setViewportSize({width,height:900});
  for(const light of [false,true]){
   await page.evaluate(light=>document.body.classList.toggle('light',light),light);
   for(const lang of ['en','zh','my']){
    await page.evaluate(lang=>{localStorage.setItem('mmhvault_language_v3363',lang);document.documentElement.lang=lang;dispatchEvent(new Event('mmhvault-language-change'))},lang);
    const result=await page.evaluate(()=>{
     const home=document.getElementById('stSettingsHomeV3'),menu=home.querySelector('.st-home-menu'),profile=home.querySelector('#settingsPanelAccountV371>.panel');
     const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom}};
     const hidden=[...menu.querySelectorAll('.fb-nav,.cs-entry-v1518')].map(e=>getComputedStyle(e).display);
     const entries=[...menu.querySelectorAll('.st-nav[aria-controls]')].map(e=>({rect:rect(e),display:getComputedStyle(e).display,overflow:e.scrollWidth-e.clientWidth}));
     const groups=[...menu.querySelectorAll('.st-template-group')].filter(e=>getComputedStyle(e).display!=='none').map(rect);
     return {home:rect(home),menu:rect(menu),profile:rect(profile),hidden,entries,groups,heading:menu.querySelector('h3').textContent,columns:getComputedStyle(menu).gridTemplateColumns.split(' ').length};
    });
    const label=[width,light,lang].join('/');
    assert.deepEqual(result.hidden,['none','none'],label+' duplicate support hidden');
    assert.equal(result.entries.length,3,label);
    assert.equal(result.groups.length,2,label+' two visible groups');
    assert.ok(result.entries.every(x=>x.display!=='none'&&x.rect.w>0&&x.rect.h>=44&&x.overflow<=2),label+' three available home entries, no overflow');
    assert.ok(Math.abs(result.profile.x-result.menu.x)<=2&&Math.abs(result.profile.right-result.menu.right)<=2,label+' profile and menu align');
    assert.ok(result.groups.every(x=>x.h>0&&x.h<260&&x.x>=result.menu.x-2&&x.right<=result.menu.right+2),label+' compact groups');
    assert.equal(result.columns,1,label+' unified single settings card');
    assert.equal(result.heading,{en:'Preferences',zh:'偏好设置',my:'စိတ်ကြိုက်ဆက်တင်များ'}[lang],label+' actual group translation');
    assert.equal(await page.locator('#stPage_general .st-app-icon-row-v270 .st-nav-name').textContent(),{en:'App icon',zh:'应用图标',my:'အက်ပ်အိုင်ကွန်'}[lang]);
    await page.evaluate(()=>{document.getElementById('stSettingsHomeV3').hidden=true;document.getElementById('settings').classList.add('st-in-subpage');document.getElementById('stPage_general').hidden=false});
    const nested=page.locator('#stPage_general .st-app-icon-row-v270');
    assert.equal(await nested.isVisible(),true,label+' icon link visible in General');
    assert.equal(await nested.evaluate(e=>e.parentElement.classList.contains('st-rows')),true,label+' integrated into the existing General rows');
    assert.ok(await nested.evaluate(e=>e.getBoundingClientRect().height>=44&&e.scrollWidth-e.clientWidth<=2),label+' icon row fits');
    assert.equal(await page.locator('#stFontPreviewV265').isVisible(),false,label+' font sample hidden');
    assert.equal(await page.locator('#stPage_general .st-rows>.st-row').count(),3,label+' exactly three rows');
    assert.equal(await page.locator('#stFontNoteV265').evaluate(e=>e.parentElement.classList.contains('st-group')),true,label+' font note outside rows');
    const selectChecks=await page.locator('#stPage_general .st-rows>.st-row>select').evaluateAll(es=>es.map(e=>{const cs=getComputedStyle(e),r=e.getBoundingClientRect();return {w:r.width,h:r.height,right:r.right,rowRight:e.parentElement.getBoundingClientRect().right,scheme:cs.colorScheme,image:cs.backgroundImage,appearance:cs.appearance,options:[...e.options].map(o=>o.value)}}));
    assert.equal(selectChecks.length,2,label+' original native dropdowns');
    assert.ok(selectChecks.every(x=>x.h>=44&&x.w>0&&x.right<=x.rowRight+1&&x.scheme===(light?'light':'dark')&&x.image==='none'&&['auto','menulist','menulist-button'].includes(x.appearance)&&x.options.length),label+' V2 native dropdown appearance: '+JSON.stringify(selectChecks));
    assert.ok(Math.abs(selectChecks[0].w-selectChecks[1].w)<=1,label+' stable equal General dropdown widths');
    const logo=page.locator('#stAppIconGuideV270'),guide=page.locator('#stInstallGuideV5');
    assert.equal(await logo.locator('img').getAttribute('src'),'./images/mmhvault-v2-auth-mark.webp');
    await logo.click();assert.equal(await guide.evaluate(e=>e.open),true,label+' opens guide directly');
    assert.equal(await page.locator('#stPage_general').isVisible(),true,label+' General remains active');
    assert.equal(await guide.locator('#stInstallDeviceV5').isVisible(),false,label+' no device list in direct guide');
    assert.equal(await guide.locator('.st-install-brand-v271').getAttribute('src'),'./images/mmhvault-v2-auth-mark.webp');
    assert.equal(await page.locator('#stPage_icon').isVisible(),false,label+' no legacy icon navigation');
    await page.locator('#stInstallCloseV265').click();await page.waitForFunction(()=>document.activeElement?.id==='stAppIconGuideV270');
    await page.evaluate(()=>{document.getElementById('stPage_general').hidden=true;document.getElementById('settings').classList.remove('st-in-subpage');document.getElementById('stSettingsHomeV3').hidden=false});
    cases++;
   }
  }
 }
 await page.evaluate(()=>{document.getElementById('stSettingsHomeV3').hidden=true;document.getElementById('settings').classList.add('st-in-subpage');document.getElementById('stPage_general').hidden=false;localStorage.setItem('mmhvault_language_v3363','en')});
 const deviceCases=[["Mozilla iPhone Safari/605.1",1,"ios"],["Mozilla iPhone CriOS/130 Safari/605.1",1,"ios-other"],["Mozilla iPad Safari/605.1",5,"ipad"],["Mozilla Macintosh Safari/605.1",5,"ipad"],["Mozilla iPad CriOS/130 Safari/605.1",5,"ipad-other"],["Mozilla Macintosh Safari/605.1",0,"desktop-safari"],["Mozilla Windows Chrome/130.0 Safari/537.36",0,"desktop-chrome"],["Mozilla Windows Chrome/130.0 Safari/537.36 Edg/130.0",0,"desktop-edge"],["Mozilla Windows Firefox/130.0",0,"desktop"],["Mozilla Android Mobile Chrome/130.0 Safari/537.36",5,"android-chrome"],["Mozilla Android Mobile Firefox/130.0",5,"android-firefox"],["Mozilla Android Mobile SamsungBrowser/26 Chrome/130",5,"android-other"],["Mozilla Android Chrome/130.0 Safari/537.36",5,"android-tablet-chrome"],["Mozilla Android Tablet Firefox/130.0",5,"android-tablet-firefox"],["Mozilla Android Tablet SamsungBrowser/26 Chrome/130",5,"android-tablet-other"],["Mozilla Tablet Firefox/130",5,"tablet-other"]];
 for(const [ua,touch,device] of deviceCases){
  await page.evaluate(([ua,touch])=>{Object.defineProperty(navigator,'userAgent',{configurable:true,value:ua});Object.defineProperty(navigator,'maxTouchPoints',{configurable:true,value:touch})},[ua,touch]);
  await page.locator('#stAppIconGuideV270').click();
  const g=page.locator('#stInstallGuideV5');
  assert.equal(await g.locator('#stInstallDeviceV5').inputValue(),device,'detected '+device);
  assert.equal(await g.locator('#stInstallDeviceV5').isVisible(),false);
  assert.equal(await g.locator('.st-detected-device-v271').count(),1);
  const art=({"ios":"ios","ios-other":"ios","ipad":"ipad","ipad-other":"ipad","android-chrome":"android-chrome","android-firefox":"android-chrome","android-other":"android-chrome","android-tablet-chrome":"ipad","android-tablet-firefox":"ipad","android-tablet-other":"ipad","tablet-other":"ipad","desktop":"desktop","desktop-chrome":"desktop","desktop-edge":"desktop","desktop-safari":"desktop"})[device];
  const picture=g.locator('.st-install-art-image-v271');
  assert.equal(await picture.count(),art?1:0,'only device-appropriate artwork');
  if(art){assert.equal(await picture.getAttribute('src'),'./images/mmhvault-install-'+art+'-v271.webp');await picture.evaluate(img=>img.decode())}
  if(device==='desktop-safari')assert.match(await g.locator('ol').innerText(),/Add to Dock/);
  if(device==='android-tablet-firefox'||device==='android-firefox')assert.match(await g.locator('ol').innerText(),/Choose Install or Add to Home screen/);
  if(device.startsWith('android-tablet-'))assert.doesNotMatch(await g.locator('ol').innerText(),/Share icon|Safari/);
  await g.locator('#stInstallCloseV265').click();await page.waitForFunction(()=>document.activeElement?.id==='stAppIconGuideV270');
 }
 console.log('PASS: V2.0.71 direct guide automatic device detection, '+deviceCases.length+' simulated UA cases');
 await page.evaluate(()=>document.getElementById('stPage_general').hidden=true);
 await page.evaluate(()=>document.getElementById('stSettingsHomeV3').hidden=true);
 assert.equal(await page.locator('#stSettingsHomeV3').isVisible(),false,'detail navigation must keep overview hidden');
 console.log('PASS: V2.0.70 Settings overview and direct logo guide, '+cases+' '+engine+' cases, synthetic profile, duplicate entries hidden, compact grid and translations');

 // V2.0.72: exercise actual new control script and shared currency renderer.
 const combo=app.match(/<script id="mmhvault-personal-settings-combo-v272-js">([\s\S]*?)<\/script>/)?.[1];
 const avatarBind=app.match(/for\(const id of \['accountAvatarV372','accountDisplayNameV372'\]\)\{[^\n]+\}/)?.[0];
 const renderer=app.slice(app.indexOf('const flagMap={USD:'),app.indexOf('function setupDisplayPickerV3('));
 assert(combo&&avatarBind&&renderer.includes('window.MMHCurrencyPickerV3=Object.freeze'),'actual runtime sources');
 await page.evaluate(()=>{const root=document.getElementById('settings');root.classList.remove('st-in-subpage');document.getElementById('stSettingsHomeV3').hidden=false;
  document.querySelector('.account-center-avatar-v375').id='accountAvatarV372';document.querySelector('.account-center-name-v375').id='accountDisplayNameV372';
  const [currency,font]=document.querySelectorAll('#stPage_general select');currency.id='stPref_currency';font.id='stPref_fontV265';
  currency.replaceChildren(...'USD THB MMK CNY AMD JPY KRW KPW HKD MOP TWD MNT BND IDR KHR LAK MYR PHP SGD VND INR EUR AUD'.split(' ').map(v=>new Option(v,v)));
  font.replaceChildren(...[['system','System'],['modern','Modern'],['elegant','Elegant'],['minimal','Minimal'],['digital','Digital'],['soft','Soft'],['bold','Bold']].map(([v,t])=>new Option(t,v)));
  window.fixtureChanges=[];for(const s of [currency,font])s.addEventListener('change',()=>window.fixtureChanges.push([s.id,s.value]));
  window.fixtureProfile=[];window.mmhOpenSettingsSectionV3=(id,trigger)=>window.fixtureProfile.push([id,trigger.id]);
 });
 await page.addScriptTag({content:'(()=>{const $=id=>document.getElementById(id);'+avatarBind+'})();'});
 await page.addScriptTag({content:'(()=>{const MMHVAULT_CONFIG={accounts:[]};'+renderer+'})();'});
 await page.addScriptTag({content:combo});
 let comboCases=0;
 for(const width of [360,760,1100,1500]){
  await page.setViewportSize({width,height:width===360?640:900});
  for(const light of [false,true])for(const lang of ['en','zh','my']){
   await page.evaluate(([light,lang])=>{document.body.classList.toggle('light',light);document.documentElement.lang=lang;localStorage.setItem('mmhvault_language_v3363',lang);dispatchEvent(new Event('mmhvault-language-change'))},[light,lang]);
   const avatar=page.locator('#accountAvatarV372');
   const layout=await avatar.evaluate(e=>{const a=e.getBoundingClientRect(),n=document.getElementById('accountDisplayNameV372').getBoundingClientRect(),card=e.closest('.account-center-card-v375').getBoundingClientRect();return {center:Math.abs(a.x+a.width/2-card.x-card.width/2),nameCenter:Math.abs(n.x+n.width/2-card.x-card.width/2),stack:a.bottom<=n.top+1,size:a.width,height:a.height}});
   assert.ok(layout.center<=2&&layout.nameCenter<=2&&layout.stack&&layout.size>=72&&Math.abs(layout.size-layout.height)<=1,JSON.stringify({engine,width,lang,layout}));
   assert.equal(await page.locator('.st-profile-link').isVisible(),false);
   await avatar.click();assert.deepEqual(await page.evaluate(()=>window.fixtureProfile.at(-1)),['profile','accountAvatarV372']);
   await avatar.focus();await page.keyboard.press('Enter');assert.deepEqual(await page.evaluate(()=>window.fixtureProfile.at(-1)),['profile','accountAvatarV372']);
   await page.evaluate(()=>{document.getElementById('stSettingsHomeV3').hidden=true;document.getElementById('settings').classList.add('st-in-subpage');document.getElementById('stPage_general').hidden=false;document.getElementById('stPref_currency').value='USD';document.getElementById('stPref_fontV265').value='system';window.mmhRefreshSettingsCombosV272()});
   const buttons=page.locator('#stPage_general .st-combo-trigger-v272'),currency=buttons.nth(0),font=buttons.nth(1),dialog=page.locator('#stComboV272');
   assert.equal(await buttons.count(),2);assert.equal(await page.locator('#stPref_currency').isVisible(),false);assert.equal(await page.locator('#stPref_fontV265').isVisible(),false);
   const dims=await buttons.evaluateAll(es=>es.map(e=>{const r=e.getBoundingClientRect();return {w:r.width,h:r.height,overflow:r.right-e.parentElement.getBoundingClientRect().right}}));
   assert.ok(dims.every(d=>d.h>=44&&d.w>0&&d.overflow<=1)&&Math.abs(dims[0].w-dims[1].w)<=1,JSON.stringify(dims));
   await currency.click();assert.equal(await dialog.evaluate(e=>e.open),true);
   const box=await dialog.evaluate(e=>{const r=e.getBoundingClientRect();return {w:r.width,h:r.height,fits:r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1}});
   assert.ok(box.fits&&box.w<=360&&box.h<=480,JSON.stringify(box));
   const search=dialog.locator('#stComboSearchV272');await search.fill('JPY');
   assert.equal(await dialog.locator('button[data-ap-currency]').count(),1);await dialog.locator('button[data-ap-currency="JPY"]').click();
   await dialog.waitFor({state:'hidden'});assert.equal(await page.locator('#stPref_currency').inputValue(),'JPY');
   assert.deepEqual(await page.evaluate(()=>window.fixtureChanges.at(-1)),['stPref_currency','JPY']);
   await page.waitForFunction(()=>document.activeElement?.classList.contains('st-combo-trigger-v272'));
   assert.match(await currency.innerText(),/JPY/);
   await font.click();assert.equal(await search.isVisible(),false);assert.equal(await dialog.locator('button[data-st-choice-v272]').count(),7);
   await dialog.locator('button[data-st-choice-v272="modern"]').click();await dialog.waitFor({state:'hidden'});
   assert.equal(await page.locator('#stPref_fontV265').inputValue(),'modern');assert.deepEqual(await page.evaluate(()=>window.fixtureChanges.at(-1)),['stPref_fontV265','modern']);
   await font.click();await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
   await page.waitForFunction(()=>document.activeElement?.classList.contains('st-combo-trigger-v272'));
   // A choice opened for a previous owner must not write after owner change.
   for(const button of [currency,font]){
    await button.click();
    const blocked=await dialog.evaluate(d=>{const choice=[...d.querySelectorAll('button[data-ap-currency],button[data-st-choice-v272]')].find(b=>b.getAttribute('aria-pressed')!=='true');if(!choice)throw Error('missing alternate option');const count=window.fixtureChanges.length;window.dispatchEvent(new Event('mmhvault:config-owner-changed'));choice.click();return {open:d.open,unchanged:window.fixtureChanges.length===count}});
    assert.deepEqual(blocked,{open:false,unchanged:true});
    await dialog.waitFor({state:'hidden'});await page.waitForFunction(()=>document.activeElement?.classList.contains('st-combo-trigger-v272'));
   }
   await page.evaluate(()=>{document.getElementById('stPref_fontV265').disabled=true});
   assert.equal(await font.isDisabled(),true);
   await page.evaluate(()=>{document.getElementById('stPref_fontV265').disabled=false;document.getElementById('stPage_general').hidden=true;document.getElementById('settings').classList.remove('st-in-subpage');document.getElementById('stSettingsHomeV3').hidden=false});
   comboCases++;
  }
 }
 console.log('PASS: V2.0.72 actual centered identity, avatar routing hook, searchable shared currency menu, font menu and existing change event bridge; '+comboCases+' '+engine+' cases (synthetic profile/preferences)');
 // Actual welcome markup, scoped CSS and existing handlers, isolated from authenticated data.
 const welcome=app.match(/<div aria-hidden="true" class="getting-started-backdrop" id="gettingStarted">[\s\S]*?(?=<main class="wrap">)/)?.[0];
 const welcomeHandlers=app.match(/let gettingStartedStep=0;[\s\S]*?window\.myFinanceGsBack=gsBack;/)?.[0];
 assert.ok(welcome&&welcomeHandlers&&app.includes('id="mmh-personal-welcome-v273"'));
 const safeArea=readFileSync(new URL('../css/mmhvault-dialog-safe-area-p959.css',import.meta.url),'utf8');
 await page.setContent('<!doctype html><html lang="en"><head>'+css+'<style>'+safeArea+'</style>'+app.match(/<style id="mmh-personal-welcome-v273">[\s\S]*?<\/style>/)[0]+'</head><body class="mmh-workspace-active">'+welcome+'</body></html>');
 await page.addScriptTag({content:'const $=id=>document.getElementById(id);let currentSessionUser={id:"fixture-welcome"};'+welcomeHandlers+'window.fixtureWelcomeOpen=()=>openGettingStarted(currentSessionUser);'});
 const welcomeLogo=readFileSync(new URL('../images/mmhvault-v2-auth-mark.webp',import.meta.url));
 assert.equal(await page.locator('#gettingStarted .gs-logo-img').getAttribute('src'),'images/mmhvault-v2-auth-mark.webp');
 await page.locator('#gettingStarted .gs-logo-img').evaluate(async(e,base64)=>{e.src='data:image/webp;base64,'+base64;await e.decode()},welcomeLogo.toString('base64'));
 let welcomeCases=0;
 for(const [width,height] of [[320,480],[390,844],[768,500],[1440,900]])for(const light of [false,true])for(const lang of ['en','zh','my']){
  await page.setViewportSize({width,height});
  await page.evaluate(([light,lang])=>{document.body.classList.toggle('light',light);document.documentElement.lang=lang;localStorage.setItem('mmhvault_language_v3363',lang);localStorage.removeItem('myfinance_getting_started_done_fixture-welcome');window.fixtureWelcomeOpen()},[light,lang]);
  const root=page.locator('#gettingStarted'),card=root.locator('.getting-started-card');
  const words={en:['Welcome to MMHVAULT','Skip','Next','Get Started'],zh:['欢迎使用 MMHVAULT','跳过','下一步','开始使用'],my:['MMHVAULT မှ ကြိုဆိုပါသည်','ကျော်ရန်','ရှေ့သို့','စတင်ရန်']}[lang];
  const skip=root.locator('.gs-actions .right button:not(.primary)');
  assert.equal(await skip.count(),1);assert.equal(await skip.innerText(),words[1]);
  assert.equal(await root.locator('#gsTitle').innerText(),words[0]);
  assert.ok(await root.locator('.gs-logo-img').evaluate(e=>e.complete&&e.naturalWidth>0&&e.naturalHeight>0));
  assert.equal(await root.locator('[data-gs-copy-v273]').count(),18);
  for(let step=0;step<3;step++){
   assert.equal(await root.locator('.gs-step.active').getAttribute('data-gs-step'),String(step));
   assert.equal(await root.locator('.gs-dot.active').count(),step+1);
   assert.equal(await root.locator('#gsNextBtn').innerText(),words[step===2?3:2]);
   const checkLayout=await root.locator('.gs-step.active .gs-check [data-gs-copy-v273]').evaluateAll(es=>es.every(e=>e.clientWidth>40&&e.scrollWidth<=e.clientWidth+1&&getComputedStyle(e).flexGrow==='1'));
   assert.ok(checkLayout,JSON.stringify({width,light,lang,step}));
   const geometry=await card.evaluate(e=>{const r=e.getBoundingClientRect();return {fits:r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1,bg:getComputedStyle(e).backgroundColor}});
   assert.ok(geometry.fits,JSON.stringify({width,height,light,step,geometry}));assert.equal(geometry.bg,light?'rgb(255, 255, 255)':'rgb(17, 17, 18)');
   if(step===1){await root.locator('#gsBackBtn').click();assert.equal(await root.locator('.gs-step.active').getAttribute('data-gs-step'),'0');await root.locator('#gsNextBtn').click();}
   await root.locator('#gsNextBtn').click();
  }
  assert.equal(await root.isVisible(),false);
  await page.evaluate(()=>window.fixtureWelcomeOpen());assert.equal(await root.isVisible(),false);
  await page.evaluate(()=>{localStorage.removeItem('myfinance_getting_started_done_fixture-welcome');window.fixtureWelcomeOpen()});
  await skip.click();assert.equal(await root.isVisible(),false);
  welcomeCases++;
 }
 console.log('PASS: V2.0.73 welcome actual markup/CSS and existing step handlers; '+welcomeCases+' '+engine+' cases (synthetic owner, no production)');

 // Market UI only: actual new markup, style and script; existing FX controls are isolated fixture nodes.
 const marketMarkup=app.match(/<div id="mmhMarketShellV273"[\s\S]*?(?=<div class="ex-template-head">)/)?.[0];
 const marketStyle=app.match(/<style id="mmh-personal-market-v273">[\s\S]*?<\/style>/)?.[0];
 const marketScript=app.match(/<script id="mmh-personal-market-v273-js">([\s\S]*?)<\/script>/)?.[1];
 assert.ok(marketMarkup&&marketStyle&&marketScript);
 assert.doesNotMatch(marketScript,/\b(?:fetch|XMLHttpRequest|setInterval|supabase)\b/);
 await page.setContent('<!doctype html><html lang="en"><head>'+css+marketStyle+'</head><body class="mmh-workspace-active"><section id="exchange" class="page active">'+marketMarkup+'<div class="ex-template-head">Legacy</div><div id="exCurrencyCardsV7">Existing rates</div><div id="mmhExchangeV2StagingRoot" hidden>Existing V2</div><div class="panel exchange-converter-panel">Converter</div><div class="panel ex-rate-editor">Editor</div><section id="exAsiaSummaryV130">Asia</section><section id="exAsiaV10" hidden>Asia detail</section></section></body></html>');
 // Mount the actual module's style after the shell, matching runtime injection order.
 const fxModule=readFileSync(new URL('../exchange-v2/exchange-v2-ui-v1.mjs',import.meta.url),'utf8');
 const fxCss=fxModule.match(/const CSS=`([\s\S]*?)`;/)?.[1];assert.ok(fxCss);
 await page.addStyleTag({content:fxCss});
 await page.addScriptTag({content:marketScript});
 let marketCases=0;
 for(const width of [320,390,768,1440])for(const light of [false,true])for(const lang of ['en','zh','my']){
  await page.setViewportSize({width,height:800});
  await page.evaluate(([light,lang])=>{document.body.classList.toggle('light',light);document.documentElement.lang=lang;localStorage.setItem('mmhvault_language_v3363',lang);dispatchEvent(new Event('mmhvault-language-change'))},[light,lang]);
  const root=page.locator('#exchange'),shell=root.locator('#mmhMarketShellV273'),nav=shell.locator('nav');
  const expected={en:'Market',zh:'市场',my:'ဈေးကွက်'}[lang];
  assert.equal(await shell.locator('h1').innerText(),expected);
  for(const view of ['overview','exchange','gold','crypto','oil']){
   await nav.locator('[data-mv-view="'+view+'"]').click();
   assert.equal(await root.getAttribute('data-mv273'),view);
   assert.equal(await nav.locator('[aria-pressed=true]').count(),1);
   assert.equal(await root.locator('.exchange-converter-panel').isVisible(),view==='exchange');
   assert.equal(await root.locator('.ex-rate-editor').isVisible(),view==='exchange');
   const fx=root.locator('#mmhExchangeV2StagingRoot');
   assert.equal(await fx.getAttribute('hidden'),'');
   // Existing production loader can explicitly force its mounted root visible.
   await fx.evaluate(e=>{e.hidden=false;e.dataset.exchangeV2Mounted='yes';e.dataset.unifiedAccounting='yes';e.classList.add('fxv2')});
   assert.equal(await fx.isVisible(),view==='exchange');
   await fx.evaluate(e=>{e.hidden=true;delete e.dataset.exchangeV2Mounted;delete e.dataset.unifiedAccounting;e.classList.remove('fxv2')});
   for(const name of ['overview','gold','crypto','oil'])assert.equal(await shell.locator('[data-mv-panel="'+name+'"]').isVisible(),view===name);
   const dims=await shell.evaluate(e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,width:innerWidth,overflow:[...e.querySelectorAll('.mv273-card')].filter(n=>n.getClientRects().length).some(n=>n.scrollWidth>n.clientWidth+1)}});
   assert.ok(dims.left>=-1&&dims.right<=dims.width+1&&!dims.overflow,JSON.stringify({width,light,lang,view,dims}));
  }
  await nav.locator('[data-mv-view="overview"]').click();
  await shell.locator('[data-mv-panel="overview"] button[data-mv-view="gold"]').click();
  assert.equal(await root.getAttribute('data-mv273'),'gold');
  assert.equal(await shell.locator('[data-mv-panel="gold"] .mv273-quote b').allTextContents().then(xs=>xs.every(x=>x==='—')),true);
  // Actual native detail dialogs; rotate coverage across all nine reference instruments.
  const detail=shell.locator('#mmhMarketDetailV273');
  const detailCopy={en:['Price history','Historical data is not available in this view.','Close'],zh:['历史价格','此界面暂未接入历史行情。','关闭'],my:['ဈေးနှုန်းမှတ်တမ်း','ဤမြင်ကွင်းတွင် သမိုင်းဝင်ဈေးနှုန်းဒေတာ မရရှိသေးပါ။','ပိတ်ရန်']}[lang];
  for(const [view,keys] of [['gold',['xau','localgold']],['crypto',['btc','eth','sol']],['oil',['ron92','ron95','diesel','edible']]]){
   await nav.locator('[data-mv-view="'+view+'"]').click();
   const key=keys[marketCases%keys.length],trigger=shell.locator('[data-mv-detail="'+key+'"]');
   await trigger.click();await detail.waitFor({state:'visible'});
   assert.equal(await detail.evaluate(e=>e.open),true);
   assert.equal(await detail.locator('[data-mv-copy="history"]').innerText(),detailCopy[0]);
   assert.equal(await detail.locator('[data-mv-copy="nohistory"]').innerText(),detailCopy[1]);
   assert.equal(await detail.locator('.mv273-detail-current strong').innerText(),'—');
   assert.equal(await detail.locator('.mv273-detail-head button').getAttribute('aria-label'),detailCopy[2]);
   assert.ok((await detail.locator('h2').innerText()).length>0);
   assert.equal(await detail.locator('canvas,svg').count(),0);
   const bounds=await detail.evaluate(e=>{const r=e.getBoundingClientRect();return {fits:r.left>=-1&&r.right<=innerWidth+1&&r.top>=-1&&r.bottom<=innerHeight+1,overflow:e.scrollWidth>e.clientWidth+1}});
   assert.ok(bounds.fits&&!bounds.overflow,JSON.stringify({width,lang,view,bounds}));
   if(view==='gold')await page.keyboard.press('Escape');
   else if(view==='crypto')await detail.locator('.mv273-detail-foot button').click();
   else await page.evaluate(()=>window.dispatchEvent(new Event('mmhvault:config-owner-changed')));
   await detail.waitFor({state:'hidden'});
   await page.waitForFunction(key=>document.activeElement?.dataset.mvDetail===key,key);
  }
  marketCases++;
 }
 console.log('PASS: V2.0.73 Market layout, five views, three languages, preserved FX fixture, native reference details and no synthetic prices; '+marketCases+' '+engine+' cases (isolated DOM)');

 // V2.0.74: mount the actual production Market presentation module alongside the older template.
 const mountedMarket=readFileSync(new URL('../js/mmhvault-market-workspace-v2.js',import.meta.url),'utf8');
 await page.setContent('<!doctype html><html lang="en"><head>'+css+marketStyle+'</head><body class="mmh-workspace-active"><section id="exchange" class="page active">'+marketMarkup+'<div class="ex-template-head">Legacy hero</div><div id="exCurrencyCardsV7" class="ex-currency-cards">Existing rates</div><div id="mmhExchangeV2StagingRoot" hidden>Existing V2</div><div class="panel exchange-converter-panel">Converter</div><div class="panel ex-rate-editor">Editor</div><section id="exAsiaSummaryV130">Asia</section><section id="exAsiaV10" hidden>Asia detail</section></section></body></html>');
 await page.addScriptTag({content:marketScript});
 await page.evaluate(()=>{if(typeof currentSessionUser==='undefined')window.currentSessionUser={id:'fixture-market-a'};else currentSessionUser={id:'fixture-market-a'};localStorage.setItem('mmhvault_settings_display_v2_fixture-market-a',JSON.stringify({currency:'MMK'}));localStorage.removeItem('mmhvault_market_base_v276_fixture-market-a')});
 await page.addScriptTag({content:'(()=>{const MMHVAULT_CONFIG={accounts:[]};'+renderer+'})();'});
 await page.addScriptTag({content:mountedMarket});
 await page.addStyleTag({content:fxCss});
 await page.locator('#exchange[data-market-v2-mounted=yes]').waitFor();
 // Reproduce the desktop sidebar offset, absent from the isolated workspace fixture.
 await page.addStyleTag({content:'@media(min-width:1024px){#exchange.page.active{margin-left:220px!important;width:calc(100% - 220px)!important;box-sizing:border-box!important}}'});
 let mountedCases=0;
 for(const width of [320,390,430,768,1024,1440])for(const light of [false,true])for(const lang of ['en','zh','my']){
  await page.setViewportSize({width,height:800});
  await page.evaluate(([light,lang])=>{document.body.classList.toggle('light',light);document.documentElement.lang=lang;localStorage.setItem('mmhvault_language_v3363',lang);dispatchEvent(new Event('mmhvault-language-change'))},[light,lang]);
  const root=page.locator('#exchange'),nav=root.locator('.mv2-nav'),panel=root.locator('.mv2-surface');
  assert.equal(await nav.locator('button').count(),5);
  assert.equal(await root.locator('.ex-template-head').isVisible(),false);
  assert.equal(await root.locator('#mmhMarketShellV273').isVisible(),false);
  for(const [kind,count] of [['all',4],['currency',4],['gold',4],['crypto',4],['oil',6]]){
   await nav.locator('[data-mv2-section="'+kind+'"]').click();
   assert.equal(await nav.locator('[aria-selected=true]').count(),1);assert.ok(await nav.evaluate(e=>[...e.querySelectorAll('button[aria-selected=false]')].every(b=>getComputedStyle(b).backgroundColor==='rgba(0, 0, 0, 0)')));
   assert.equal(await root.getAttribute('data-market-view'),'market');
   assert.equal(await root.locator('.exchange-converter-panel').isVisible(),false);
   assert.equal(await root.getAttribute('data-gold-workspace'),kind==='gold'?'yes':'no');assert.equal(await root.getAttribute('data-crypto-workspace'),kind==='crypto'?'yes':'no');assert.equal(await panel.locator('.mv288-crypto-toolbar').isVisible(),kind==='crypto');
   assert.equal(await panel.locator('.mv283-gold-toolbar').isVisible(),kind==='gold');assert.equal(await panel.locator('.mv284-gold-ticker').count(),0);assert.equal(await panel.locator('.mv277-toolbar').isVisible(),kind==='currency','hidden Exchange toolbar must not reappear at mobile widths');assert.equal(await panel.locator('.mv292-energy-toolbar').isVisible(),kind==='oil');
   if(kind==='currency'){
    const board=panel.locator('.mv275-board'),ticker=panel.locator('.mv275-ticker'),dialog=panel.locator('.mv275-history-dialog');
    assert.ok(await board.isVisible());assert.ok(await ticker.isVisible());
    const mobileFx=await panel.locator('.mv277-toolbar').evaluate(e=>{const r=e.getBoundingClientRect(),h=e.querySelector('h2').getBoundingClientRect(),t=e.querySelector('time').getBoundingClientRect(),a=e.querySelector('.mv277-actions').getBoundingClientRect();return {fits:h.width>=80&&t.height<=48&&r.height<=180&&h.left>=r.left-1&&a.right<=r.right+1,height:r.height,titleWidth:h.width,timeHeight:t.height}});assert.ok(mobileFx.fits,JSON.stringify({width,light,lang,mobileFx}));if(width<=850){const compact=await panel.locator('.mv277-toolbar').evaluate(e=>{const s=e.querySelector('.mv2-search').getBoundingClientRect(),buttons=[...e.querySelectorAll('.mv277-actions>button')].filter(b=>!b.hidden&&getComputedStyle(b).display!=='none').map(b=>b.getBoundingClientRect()),r=e.getBoundingClientRect();return {sameRow:buttons.length===4&&buttons.every(b=>Math.abs(b.top-s.top)<=2&&b.right<=r.right+1),searchWidth:s.width,height:r.height}});assert.ok(compact.sameRow&&compact.searchWidth>=48&&compact.height<=115,JSON.stringify({width,lang,light,compact}));}
    const scrollGeometry=await board.evaluate(e=>{const h=e.closest('.mv275-board-host'),s=getComputedStyle(h),cells=[...e.querySelectorAll('tbody th,tbody td')],r=h.getBoundingClientRect(),last=e.querySelector('tbody tr:last-child').getBoundingClientRect();return {maxHeight:s.maxHeight,overscroll:s.getPropertyValue('overscroll-behavior-y'),overflow:s.overflowY,clientHeight:h.clientHeight,scrollHeight:h.scrollHeight,lastBottom:last.bottom,hostBottom:r.bottom,cellColors:[...new Set(cells.map(x=>getComputedStyle(x).backgroundColor))]}});assert.ok(scrollGeometry.maxHeight==='none'&&(!scrollGeometry.overscroll||scrollGeometry.overscroll==='auto')&&['clip','visible'].includes(scrollGeometry.overflow)&&scrollGeometry.scrollHeight<=scrollGeometry.clientHeight+2&&scrollGeometry.lastBottom<=scrollGeometry.hostBottom+1&&scrollGeometry.cellColors.every(x=>x==='rgba(0, 0, 0, 0)'||x==='transparent'),JSON.stringify({width,light,lang,kind,scrollGeometry}));

    const identity=await board.locator('tbody tr').first().locator('.mv275-fx-name').evaluate(e=>{const f=e.querySelector('.mv275-flag'),t=e.querySelector('strong'),u=e.querySelector('small'),b=f.getBoundingClientRect(),a=t.getBoundingClientRect(),s=getComputedStyle(f);return {badge:b.width>=26&&b.height>=30&&s.borderRadius!=='0px'&&s.backgroundColor!=='rgba(0, 0, 0, 0)',nameFits:a.left>=b.right-1,codeBelow:u.getBoundingClientRect().top>=a.bottom-1}});assert.ok(identity.badge&&identity.nameFits&&identity.codeBelow,JSON.stringify({width,light,lang,identity}));
    for(const flag of await ticker.locator('.mv281-ticker-flag').all()){const g=await flag.evaluate(e=>{const s=getComputedStyle(e),r=e.getBoundingClientRect();return {radius:s.borderRadius,w:r.width,h:r.height}});assert.ok(g.radius==='50%'&&g.w>=24&&g.h>=24)}
    assert.equal(await panel.locator('.mv274-category-cards').isVisible(),false);
    assert.equal(await panel.locator('.mv274-category-extra').isVisible(),false);
    assert.equal(await panel.locator('.mv2-back').isVisible(),false);
    assert.deepEqual(await board.locator('tbody tr').evaluateAll(rs=>rs.map(r=>r.dataset.fxCode)),['USD','THB','CNY','EUR','SGD','MYR','JPY','GBP']);const fxPager=panel.locator('[data-market-pager=currency]');assert.ok(await fxPager.locator('[data-market-page="-1"]').isDisabled());await fxPager.locator('[data-market-page="1"]').click();assert.deepEqual(await board.locator('tbody tr').evaluateAll(rs=>rs.map(r=>r.dataset.fxCode)),['KRW','AED','TWD','AUD','NZD','CAD','HKD','INR']);await fxPager.locator('[data-market-page="-1"]').click();assert.equal(await board.locator('tbody tr').count(),8);
    assert.ok((await board.locator('tbody td:not(:last-child)').allTextContents()).every(x=>x==='—'));assert.equal(await board.locator('thead th').count(),5);assert.equal(await board.locator('tbody tr:last-child td:last-child [data-watch-star]').count(),1);assert.equal(await board.locator('.mv275-fx-name button').count(),0);assert.ok(await panel.locator('.mv277-toolbar .mv277-actions').evaluate(e=>e.lastElementChild.classList.contains('mv290-fx-watch')));assert.ok(await panel.locator('.mv277-fx-active').evaluate(e=>{const h=e.querySelector('.mv277-toolbar'),b=e.querySelector('.mv275-board-host'),a=h.getBoundingClientRect(),r=b.getBoundingClientRect();return r.top-a.bottom>=6&&Math.abs(a.left-r.left)<=2&&Math.abs(a.right-r.right)<=2&&getComputedStyle(h).borderBottomLeftRadius==='12px'&&getComputedStyle(b).borderTopLeftRadius==='12px'}));
    const fits=await board.evaluate(e=>{const r=e.getBoundingClientRect();return r.left>=-1&&r.right<=innerWidth+1});assert.ok(fits,JSON.stringify({width,light,lang}));
    assert.equal(await ticker.locator('button').count(),0);assert.equal(await ticker.locator('.mv275-ticker-head').count(),0);assert.equal(await panel.locator('.mv277-toolbar .mv274-convert').count(),1);assert.ok(await panel.locator('.mv277-toolbar .mv281-saved').isVisible());
    assert.equal(await ticker.locator('.mv275-track').evaluate(e=>getComputedStyle(e).animationPlayState),'running');
    const base=panel.locator('.mv277-toolbar .mv277-base-trigger'),picker=panel.locator('.mv277-toolbar .mv277-picker');assert.equal(await base.count(),1);assert.equal(await picker.count(),1);assert.equal(await board.getAttribute('data-fx-choice'),'GLOBAL');assert.equal(await board.getAttribute('data-fx-base'),'MMK');
    assert.equal(await panel.locator('.mv277-toolbar .mv2-search').isVisible(),true);await base.click();await picker.waitFor({state:'visible'});assert.equal(await picker.evaluate(e=>e.tagName),'DIV');assert.ok(await picker.evaluate(e=>{const a=e.getBoundingClientRect(),b=document.getElementById('exchange').getBoundingClientRect();return a.left>=b.left-1&&a.right<=b.right+1&&a.left>=0&&a.right<=innerWidth+1}),'base picker must stay inside workspace');assert.equal(await picker.locator('.ap-currency-section-v2').count(),2,'actual shared renderer must not fall back');assert.equal(await picker.locator('button[data-ap-currency=THB]>span').count(),2);assert.equal(await picker.evaluate(e=>{const l=e.querySelector('.ap-currency-list-v2'),rows=[...l.querySelectorAll('button')].slice(0,4).map(b=>b.getBoundingClientRect());return getComputedStyle(l).display==='grid'&&rows.every((b,i)=>!i||b.top>=rows[i-1].bottom-1)&&rows.every(b=>b.width<=l.clientWidth+1)}),true,'one nonoverlapping full-width row per currency');assert.equal(await picker.locator('[data-ap-currency=KPW]').count(),1);await picker.locator('input').fill('THB');assert.equal(await picker.locator('[data-ap-currency=THB]').count(),1);await picker.locator('[data-ap-currency=THB]').click();await picker.waitFor({state:'hidden'});assert.equal(await board.getAttribute('data-fx-base'),'THB');assert.equal(await board.locator('tr[data-fx-code=THB]').count(),0);assert.equal(await board.locator('tr[data-fx-code=MMK]').count(),0);assert.ok(await panel.locator('[data-market-pager=currency] [data-market-page="1"]').isEnabled());
    // V2.0.100: current quote comes from one synthetic, timestamped reference snapshot.
    if(width===390){
     const previous=await page.evaluate(()=>{const key='mmhvault-public-asia-fx-v10',old=localStorage.getItem(key),now=Math.floor(Date.now()/1000);localStorage.setItem(key,JSON.stringify({result:'success',base_code:'USD',time_last_update_unix:now-60,time_next_update_unix:now+3600,rates:{USD:1,THB:30,JPY:150}}));return old});
     try{
      await board.locator('[data-fx-trend=USD]').click();await dialog.waitFor({state:'visible'});
      const ref=dialog.locator('.mv2100-fx-reference');assert.equal(await ref.count(),1);
      assert.ok((await ref.locator('strong').textContent()).startsWith('1 USD = '));assert.match(await ref.locator('strong').textContent(),/ THB$/);
      assert.ok(await ref.locator('time').evaluate(e=>Number.isFinite(Date.parse(e.dateTime))&&Date.parse(e.dateTime)<=Date.now()));
      assert.equal(await dialog.locator('svg,canvas').count(),0);assert.equal(await dialog.locator('tbody tr td').count(),1);
      assert.equal(await board.getAttribute('data-fx-base'),'THB');assert.ok((await board.locator('tbody td:not(:last-child)').allTextContents()).every(x=>x==='—'));
      await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
      await page.evaluate(()=>{const key='mmhvault-public-asia-fx-v10',x=JSON.parse(localStorage.getItem(key));x.time_next_update_unix=Math.floor(Date.now()/1000)-1;localStorage.setItem(key,JSON.stringify(x))});
      await board.locator('[data-fx-trend=USD]').click();await dialog.waitFor({state:'visible'});assert.equal(await dialog.locator('.mv2100-fx-reference').count(),0);await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
     }finally{await page.evaluate(v=>{const key='mmhvault-public-asia-fx-v10';if(v===null)localStorage.removeItem(key);else localStorage.setItem(key,v)},previous)}
    }
    await page.evaluate(()=>{localStorage.setItem('mmhvault_settings_display_v2_fixture-market-a',JSON.stringify({currency:'JPY'}));dispatchEvent(new Event('mmhvault:data-loaded'))});assert.equal(await board.getAttribute('data-fx-base'),'THB');assert.equal(await board.getAttribute('data-fx-choice'),'THB');
    await page.evaluate(()=>{currentSessionUser={id:'fixture-market-b'};localStorage.setItem('mmhvault_settings_display_v2_fixture-market-b',JSON.stringify({currency:'SGD'}));dispatchEvent(new Event('mmhvault:config-owner-changed'))});assert.equal(await board.getAttribute('data-fx-base'),'SGD');assert.equal(await board.getAttribute('data-fx-choice'),'GLOBAL');
    await page.evaluate(()=>{currentSessionUser={id:'fixture-market-a'};dispatchEvent(new Event('mmhvault:config-owner-changed'))});assert.equal(await board.getAttribute('data-fx-choice'),'THB');
    await base.click();await picker.waitFor({state:'visible'});await picker.locator('[data-ap-currency=GLOBAL]').click();await picker.waitFor({state:'hidden'});assert.equal(await board.getAttribute('data-fx-base'),'JPY');
    await page.evaluate(()=>{localStorage.setItem('mmhvault_settings_display_v2_fixture-market-a',JSON.stringify({currency:'MMK'}));dispatchEvent(new Event('mmhvault:data-loaded'))});assert.equal(await board.getAttribute('data-fx-base'),'MMK');
    const trend=board.locator('[data-fx-trend=USD]');assert.equal(await trend.locator('svg').count(),1);await trend.click();assert.ok(await dialog.isVisible());
    assert.equal(await dialog.locator('svg,canvas').count(),0);
    assert.equal(await dialog.locator('tbody tr').count(),1);
    const d=await dialog.evaluate(e=>{const r=e.getBoundingClientRect();return r.left>=-1&&r.right<=innerWidth+1&&r.height<=innerHeight});assert.ok(d);
    assert.ok(await dialog.evaluate(e=>{const head=e.querySelector('header'),a=head.querySelector('h2').getBoundingClientRect(),b=head.querySelector('button').getBoundingClientRect();return getComputedStyle(head).display==='grid'&&a.right<=b.left+1&&b.width>=34&&b.height>=34&&getComputedStyle(e.querySelector('table')).tableLayout==='fixed'}));
    assert.ok(await board.locator('.mv275-trend').first().evaluate(e=>{const s=getComputedStyle(e),r=e.getBoundingClientRect();return ['grid','inline-grid'].includes(s.display)&&s.alignItems==='center'&&s.justifyItems==='center'&&r.width>=24&&r.height>=24}));
    await dialog.locator('header button').click();assert.equal(await dialog.isVisible(),false);
    await page.waitForFunction(()=>document.activeElement?.dataset.fxTrend==='USD');
    await board.locator('[data-fx-trend=THB]').click();await dialog.waitFor({state:'visible'});await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
    await page.waitForFunction(()=>document.activeElement?.dataset.fxTrend==='THB');
    await board.locator('[data-fx-trend=CNY]').click();await dialog.waitFor({state:'visible'});await page.evaluate(()=>dispatchEvent(new Event('mmhvault:config-owner-changed')));await dialog.waitFor({state:'hidden'});
    const search=panel.locator('.mv277-toolbar .mv2-search');assert.ok(await search.isVisible());assert.equal(await search.evaluate(e=>getComputedStyle(e).position),'static');assert.ok(await search.evaluate(e=>{const r=e.getBoundingClientRect(),h=e.closest('.mv277-toolbar').getBoundingClientRect();return r.left>=h.left-1&&r.right<=h.right+1&&r.top>=h.top-1&&r.bottom<=h.bottom+1}));await search.fill('THB');assert.deepEqual(await board.locator('tbody tr').evaluateAll(rs=>rs.map(r=>r.dataset.fxCode)),['THB']);await search.press('Escape');assert.equal(await search.isVisible(),true);assert.equal(await search.inputValue(),'');const fxWatch=panel.locator('.mv290-fx-watch');assert.ok(await fxWatch.isVisible());await fxWatch.click();assert.equal(await fxWatch.getAttribute('aria-pressed'),'true');await fxWatch.click();assert.equal(await fxWatch.getAttribute('aria-pressed'),'false');await base.click();await picker.waitFor({state:'visible'});await page.keyboard.press('Escape');await picker.waitFor({state:'hidden'});
    continue;
   }
   if(kind==='crypto'){
    const board=panel.locator('.mv289-crypto-board'),ticker=panel.locator('.mv289-crypto-ticker'),pager=panel.locator('[data-market-pager=crypto]');assert.equal(await panel.locator('.mv274-category-cards').isVisible(),false);assert.equal(await board.locator('tbody tr[data-crypto-code]').count(),8);assert.equal(await board.locator('img.mv289-coin-logo').count(),8);assert.equal(await panel.locator('.mv288-crypto-toolbar .mv2-search').getAttribute('placeholder'),({en:'Search coin',zh:'搜索币种',my:'ဒင်္ဂါး ရှာရန်'})[lang]);if(width<=850){const compact=await panel.locator('.mv288-crypto-toolbar').evaluate(e=>{const s=e.querySelector('.mv2-search').getBoundingClientRect(),b=e.querySelector('.mv289-crypto-watch').getBoundingClientRect(),h=e.querySelector('h2').getBoundingClientRect(),r=e.getBoundingClientRect();return {sameRow:Math.abs(s.top-b.top)<=2&&s.right<=b.left+1&&h.bottom<=s.top+1&&b.right<=r.right+1,height:r.height}});assert.ok(compact.sameRow&&compact.height<=115,JSON.stringify({width,lang,light,compact}));}assert.equal(await ticker.locator('img.mv289-coin-logo').count(),16);assert.ok(await pager.locator('[data-market-page="-1"]').isDisabled());assert.ok(await pager.locator('[data-market-page="1"]').isEnabled());await pager.locator('[data-market-page="1"]').click();assert.equal(await board.locator('tbody tr[data-crypto-code]').count(),8);assert.equal(await board.locator('tbody tr[data-crypto-code]').first().getAttribute('data-crypto-code'),'ADA');await pager.locator('[data-market-page="-1"]').click();assert.equal(await board.locator('tbody tr[data-crypto-code]').first().getAttribute('data-crypto-code'),'BTC');assert.ok(await panel.locator('.mv288-crypto-toolbar').evaluate(e=>{const a=e.getBoundingClientRect(),s=e.querySelector('.mv2-search').getBoundingClientRect(),b=e.querySelector('.mv289-crypto-watch').getBoundingClientRect();return a.height>=47&&s.height>=33&&s.height<=35&&b.height>=33&&b.height<=35&&getComputedStyle(e).borderBottomLeftRadius==='12px'}));
    const scrollGeometry=await board.evaluate(e=>{const h=e.closest('.mv275-board-host'),s=getComputedStyle(h),cells=[...e.querySelectorAll('tbody th,tbody td')],r=h.getBoundingClientRect(),last=e.querySelector('tbody tr:last-child').getBoundingClientRect();return {maxHeight:s.maxHeight,overscroll:s.getPropertyValue('overscroll-behavior-y'),overflow:s.overflowY,clientHeight:h.clientHeight,scrollHeight:h.scrollHeight,lastBottom:last.bottom,hostBottom:r.bottom,cellColors:[...new Set(cells.map(x=>getComputedStyle(x).backgroundColor))]}});assert.ok(scrollGeometry.maxHeight==='none'&&(!scrollGeometry.overscroll||scrollGeometry.overscroll==='auto')&&['clip','visible'].includes(scrollGeometry.overflow)&&scrollGeometry.scrollHeight<=scrollGeometry.clientHeight+2&&scrollGeometry.lastBottom<=scrollGeometry.hostBottom+1&&scrollGeometry.cellColors.every(x=>x==='rgba(0, 0, 0, 0)'||x==='transparent'),JSON.stringify({width,light,lang,kind,scrollGeometry}));
    const layout=await root.evaluate(e=>{const nav=e.querySelector('.mv2-nav'),head=e.querySelector('.mv288-crypto-toolbar'),board=e.querySelector('.mv289-crypto-board'),a=nav.getBoundingClientRect(),b=head.getBoundingClientRect(),d=board.getBoundingClientRect(),probe=document.createElement('div');probe.style.backgroundColor='var(--uv-card)';e.append(probe);const card=getComputedStyle(probe).backgroundColor;probe.style.backgroundColor='var(--uv-bg)';const canvas=getComputedStyle(probe).backgroundColor;probe.remove();return {fits:Math.abs(a.left-b.left)<=2&&Math.abs(a.right-b.right)<=2&&Math.abs(b.left-d.left)<=3&&Math.abs(b.right-d.right)<=3,theme:getComputedStyle(head).backgroundColor===card&&getComputedStyle(e).backgroundColor===canvas,noOverflow:board.scrollWidth<=board.clientWidth+2}});
    assert.ok(layout.fits&&layout.theme&&layout.noOverflow,JSON.stringify({width,light,lang,layout}));await board.locator('[data-instrument-id="crypto:BTC"]').click();assert.equal(await root.getAttribute('data-market-detail'),'instrument');assert.ok(await panel.locator('.mv288-crypto-toolbar .mv2-back').isVisible());assert.equal(await panel.locator('.mv2-history svg').count(),0);await panel.locator('.mv288-crypto-toolbar .mv2-back').click();assert.equal(await root.getAttribute('data-market-detail'),'category');continue;
   }
   const cards=kind==='all'?panel.locator(':scope > .mv2-grid'):panel.locator('.mv274-category-cards');
   assert.equal(await cards.locator('.mv2-card').count(),count);
   const dims=await cards.evaluate(e=>{const r=e.getBoundingClientRect();return {fits:r.left>=-1&&r.right<=innerWidth+1,columns:getComputedStyle(e).gridTemplateColumns.split(' ').length}});
   assert.ok(dims.fits,JSON.stringify({width,light,lang,kind,dims}));
   assert.equal(dims.columns,width<=850?2:4);
   if(kind==='gold'){
    const layout=await root.evaluate(e=>{const nav=e.querySelector('.mv2-nav'),head=e.querySelector('.mv283-gold-toolbar'),cards=e.querySelector('.mv274-category-cards'),title=head.querySelector('h2'),actions=head.querySelector('.mv284-gold-actions'),base=actions.querySelector('.mv284-gold-base'),convert=actions.querySelector('.mv284-gold-convert'),updated=head.querySelector('.mv284-gold-updated'),a=nav.getBoundingClientRect(),b=head.getBoundingClientRect(),d=cards.getBoundingClientRect(),t=title.getBoundingClientRect(),k=actions.getBoundingClientRect(),z=updated.getBoundingClientRect(),probe=document.createElement('div');probe.style.backgroundColor='var(--uv-card)';e.append(probe);const card=getComputedStyle(probe).backgroundColor;probe.style.backgroundColor='var(--uv-bg)';const canvas=getComputedStyle(probe).backgroundColor;probe.remove();return {fits:Math.abs(a.left-b.left)<=2&&Math.abs(a.right-b.right)<=2&&Math.abs(b.left-d.left)<=2&&Math.abs(b.right-d.right)<=2,header:t.right<=k.left+1&&k.height>=34&&!!base.getAttribute('aria-label')&&!!convert.getAttribute('aria-label')&&Array.from(head.querySelectorAll('.mv2-back')).every(x=>getComputedStyle(x).display==='none')&&z.right<=k.left+1&&z.top>=b.top-1&&z.bottom<=b.bottom+1&&!!updated.textContent.trim()&&convert.textContent.trim().length>1,theme:getComputedStyle(head).backgroundColor===card&&getComputedStyle(e).backgroundColor===canvas&&getComputedStyle(cards.firstElementChild).backgroundColor===card,colors:{expectedCard:card,expectedCanvas:canvas,header:getComputedStyle(head).backgroundColor,canvas:getComputedStyle(e).backgroundColor,firstCard:getComputedStyle(cards.firstElementChild).backgroundColor,nav:getComputedStyle(nav).backgroundColor,selected:getComputedStyle(nav.querySelector('[aria-selected=true]')).backgroundColor}}});
    assert.ok(layout.fits&&layout.header&&layout.theme,JSON.stringify({width,light,lang,layout}));
    assert.equal(await panel.locator('.mv275-ticker').isVisible(),false);assert.ok(await panel.locator('.mv284-gold-updated').isVisible());
    assert.equal(await panel.locator('.mv285-gold-identity').count(),4);
    const purity=panel.locator('.mv285-purity-table');assert.equal(await purity.locator('thead th').count(),3);assert.equal(await purity.locator('tbody tr').count(),4);assert.deepEqual(await purity.locator('tbody td').allTextContents(),Array(8).fill('—'));
    assert.ok(await purity.evaluate(e=>{const a=e.getBoundingClientRect();return [...e.querySelectorAll('th,td')].every(n=>{const b=n.getBoundingClientRect();return b.left>=a.left-1&&b.right<=a.right+1})}));
    const original=await panel.locator('.mv283-gold-toolbar').boundingBox();await panel.locator('.mv284-gold-convert').click();const converted=root.locator('.mv280-convert-head>.mv283-gold-toolbar');assert.ok(await converted.isVisible());const next=await converted.boundingBox();assert.ok(Math.abs(original.x-next.x)<=2&&Math.abs(original.width-next.width)<=2,JSON.stringify({width,light,lang,original,next}));assert.ok(await converted.locator('.mv285-gold-home').isVisible());assert.ok(await converted.locator('.mv285-gold-return').isVisible());const calc=root.locator('.mv286-gold-calc');assert.ok(await calc.isVisible());const cb=await calc.boundingBox();assert.ok(Math.abs(cb.x-next.x)<=2&&Math.abs(cb.width-next.width)<=2);assert.ok(await calc.evaluate(e=>e.scrollWidth<=e.clientWidth+2));await converted.locator('.mv285-gold-return').click();assert.equal(await root.getAttribute('data-gold-converting'),'no');
    assert.deepEqual(await cards.locator('.mv2-value').allTextContents().then(v=>v.slice(1)),['—','—','—']);
   }
   assert.equal(await panel.locator('.mv294-overview-head').count(),0);
   if(kind==='all'){
    assert.equal(await panel.locator('.mv274-snapshot-row').count(),5);assert.equal(await panel.locator('.mv294-snapshot-line').count(),14);assert.deepEqual(await panel.locator('.mv274-snapshot-row[data-kind=oil] .mv294-snapshot-line strong').allTextContents(),Array(6).fill('—'));
    assert.equal(await panel.locator('.mv274-snapshot-row button,.mv274-snapshot-row a').count(),0);assert.equal(await panel.locator('.mv294-snapshot-line .mv2103-identity').count(),14);
     const layout=await root.evaluate(e=>{const n=e.querySelector('.mv2-nav').getBoundingClientRect(),g=e.querySelector('.mv274-snapshot-rows'),a=g.getBoundingClientRect();return {aligned:Math.abs(n.left-a.left)<=2&&Math.abs(n.right-a.right)<=2,groups:[...g.children].every(x=>{const b=x.getBoundingClientRect();return b.left>=a.left-1&&b.right<=a.right+1&&x.scrollWidth<=x.clientWidth+2})}});
     assert.ok(layout.aligned&&layout.groups,JSON.stringify({width,light,lang,layout}));assert.equal(await panel.locator('.mv294-reference').isVisible(),false);
     await panel.locator('.mv274-snapshot-row').first().click();assert.equal(await root.getAttribute('data-market-detail'),'overview');
     await nav.locator('[data-mv2-section=currency]').click();const reference=panel.locator('.mv294-reference');assert.ok(await reference.isVisible());assert.equal(await reference.locator('.mv2-row').count(),11);assert.equal(await reference.locator('.mv2103-identity').count(),11);assert.equal(await reference.locator('.mv2-row').first().isVisible(),false);await reference.locator('summary').click();assert.ok(await reference.locator('.mv2-row').first().isVisible());assert.ok(await reference.evaluate(e=>e.scrollWidth<=e.clientWidth+2));await reference.locator('summary').click();await nav.locator('[data-mv2-section=all]').click();
   }
   if(kind==='oil'){assert.equal(await root.getAttribute('data-energy-workspace'),'yes');assert.ok(await panel.locator('.mv292-energy-toolbar').isVisible());assert.equal(await panel.locator('.mv274-energy-group').count(),2);assert.equal(await cards.locator('[data-energy-detail]').count(),6);assert.equal(await cards.locator('.mv293-energy-icon svg').count(),6);assert.deepEqual(await cards.locator('.mv2-value').allTextContents(),Array(6).fill('—'));assert.equal(await panel.locator('.mv274-category-extra').isVisible(),false);assert.deepEqual(await panel.locator('.mv274-energy-group .mv2-detail-row>span:last-child').allTextContents(),Array(6).fill('—'));assert.ok(await root.evaluate(e=>{const n=e.querySelector('.mv2-nav').getBoundingClientRect(),h=e.querySelector('.mv292-energy-toolbar').getBoundingClientRect(),g=e.querySelector('.mv2-detail-rows').getBoundingClientRect();return Math.abs(n.left-h.left)<=2&&Math.abs(n.right-h.right)<=2&&Math.abs(h.left-g.left)<=2&&Math.abs(h.right-g.right)<=2}));}
  }
  await nav.locator('[data-mv2-section="currency"]').click();
  await root.locator('.mv274-convert').click();
  assert.equal(await root.getAttribute('data-market-view'),'convert');
  assert.equal(await panel.isVisible(),false);
  assert.equal(await root.locator('.exchange-converter-panel').isVisible(),true);
  const convertHead=root.locator('.mv280-convert-head');assert.ok(await convertHead.isVisible());assert.ok(await convertHead.locator('.mv275-ticker').isVisible());assert.ok(await convertHead.locator('.mv277-toolbar h2').isVisible());assert.equal(await convertHead.locator('.mv277-icon').isVisible(),false);assert.equal(await convertHead.locator('.mv277-base-trigger').isVisible(),false);assert.ok(await convertHead.locator('.mv274-convert').isVisible());
  await root.locator('.mv274-convert').click();
  assert.equal(await panel.isVisible(),true);
  await nav.locator('[data-mv2-section="gold"]').click();
  await panel.locator('.mv274-category-cards button').first().click();
  assert.equal(await root.getAttribute('data-market-detail'),'instrument');
  assert.equal(await panel.locator('.mv2-history svg').count(),0);
  assert.ok(await panel.locator('.mv2-history').isVisible());
  assert.ok(await panel.locator('.mv283-gold-toolbar').isVisible());
  assert.ok(await panel.locator('.mv283-gold-toolbar .mv2-back:not(.mv285-gold-return)').isVisible(),'Gold detail back must be restored after Exchange tab');await panel.locator('.mv283-gold-toolbar .mv2-back:not(.mv285-gold-return)').click();assert.equal(await root.getAttribute('data-market-detail'),'category');assert.ok(await panel.locator('.mv274-category-cards').isVisible());
  await nav.locator('[data-mv2-section=all]').click();assert.equal(await root.getAttribute('data-gold-workspace'),'no');assert.equal(await panel.locator('.mv283-gold-toolbar').isVisible(),false);
  mountedCases++;
 }
 // Crypto reference layout: synthetic quotes only, verified source units and no invented zero.
 await page.setViewportSize({width:390,height:800});
 await page.evaluate(()=>{document.documentElement.lang='en';localStorage.setItem('mmhvault_language_v3363','en');window.livePrices={BTC:{price:100,change:2.5},ETH:{price:20,change:-1.25},BNB:{price:3,change:0}};window.cryptoQuoteStatusV1={source:'Live · Binance public feed',updatedAt:Date.now()-1000,available:true};dispatchEvent(new Event('mmhvault:market-updated'))});
 const cryptoRoot=page.locator('#exchange');await cryptoRoot.locator('[data-mv2-section=crypto]').click();const cryptoBoard=cryptoRoot.locator('.mv289-crypto-board'),coinRow=code=>cryptoBoard.locator('tr[data-crypto-code="'+code+'"]');assert.match(await coinRow('BTC').locator('td').first().textContent(),/100 USDT/);assert.equal(await coinRow('BTC').locator('.mv289-change').textContent(),'↑ 2.50%');assert.equal(await coinRow('ETH').locator('.mv289-change').textContent(),'↓ 1.25%');assert.equal(await coinRow('BNB').locator('.mv289-change').count(),0);assert.equal(await coinRow('SOL').locator('td').first().textContent(),'—');assert.ok(await cryptoRoot.locator('.mv289-crypto-updated').getAttribute('datetime'));
 await cryptoBoard.locator('img').evaluateAll(imgs=>Promise.all(imgs.map(img=>img.decode())));assert.ok(await cryptoBoard.locator('img').evaluateAll(imgs=>imgs.every(img=>img.naturalWidth>0&&img.getAttribute('src').startsWith('data:image/svg+xml,'))));
 const cryptoSearch=cryptoRoot.locator('.mv2-detail .mv2-search');assert.equal(await cryptoSearch.count(),1);await cryptoSearch.fill('Ethereum');assert.equal(await cryptoBoard.locator('tr[data-crypto-code]').count(),2);await cryptoRoot.locator('[data-instrument-id="crypto:ETH"]').click();assert.match(await cryptoRoot.locator('.mv2-quote-price').textContent(),/20 USDT/);await cryptoRoot.locator('.mv288-crypto-toolbar .mv2-back').click();await cryptoSearch.fill('');
 const watchToggle=cryptoRoot.locator('.mv288-crypto-toolbar .mv289-crypto-watch');await watchToggle.click();assert.equal(await watchToggle.getAttribute('aria-pressed'),'true');await watchToggle.click();assert.equal(await watchToggle.getAttribute('aria-pressed'),'false');assert.equal(await cryptoBoard.locator('tr[data-crypto-code]').count(),8);
 await page.evaluate(()=>{window.cryptoQuoteStatusV1={source:'Fallback feed',updatedAt:Date.now()-1000,available:true};dispatchEvent(new Event('mmhvault:market-updated'))});assert.match(await coinRow('BTC').locator('td').first().textContent(),/100 USD/);
 await page.evaluate(()=>{delete window.livePrices;delete window.cryptoQuoteStatusV1;dispatchEvent(new Event('mmhvault:market-updated'))});assert.equal(await coinRow('BTC').locator('td').first().textContent(),'—');assert.equal(await cryptoRoot.locator('.mv289-crypto-updated').getAttribute('datetime'),null);
 // V2.0.94: run the actual existing producer in a fully mocked, network-free harness.
 
 // V2.0.96 actual poll scheduler in a deterministic, network-free clock harness.
 const pollStart=app.indexOf('let mmhvaultMarketPollV322=null'),pollEnd=app.indexOf('resumeMarketPollingV1522(false);',pollStart);assert.ok(pollStart>=0&&pollEnd>pollStart);
 let pollClock=1000000,pollId=0,pollActive='exchange',pollHidden=false,pollCrypto=0,pollGold=0,pollShared=true;const pendingPoll=new Map();
 const pollHarness=new Function('document','Date','setTimeout','clearTimeout','fetchCryptoPrices','fetchGoldPrice','mmhSharedReferenceRequestedV296',app.slice(pollStart,pollEnd)+';return {resume:resumeMarketPollingV1522,stop:stopMarketPollingV1522}');
 const poll=pollHarness({get visibilityState(){return pollHidden?'hidden':'visible'},getElementById:id=>({classList:{contains:k=>k==='active'&&id===pollActive}})},{now:()=>pollClock},(fn,delay)=>{pendingPoll.set(++pollId,{fn,delay});return pollId},id=>pendingPoll.delete(id),()=>pollCrypto++,()=>pollGold++,()=>pollShared);
 const advancePoll=()=>{assert.equal(pendingPoll.size,1);const [id,task]=[...pendingPoll][0];pendingPoll.delete(id);pollClock+=task.delay;task.fn()};
 poll.resume(false);poll.resume(true);assert.equal(pendingPoll.size,1);assert.equal(pollCrypto,0);advancePoll();assert.equal(pollCrypto,1);assert.equal(pollGold,0);poll.resume(true);assert.equal(pollCrypto,1);advancePoll();assert.equal(pollCrypto,2);assert.equal(pollGold,0);pollActive='invest';poll.resume(true);assert.equal(pollCrypto,2);assert.equal(pollGold,1);advancePoll();assert.equal(pollCrypto,3);assert.equal(pollGold,2);pollHidden=true;poll.resume(true);assert.equal(pendingPoll.size,0);pollClock+=180000;pollHidden=false;pollActive='exchange';poll.resume(true);assert.equal(pollCrypto,4);assert.equal(pollGold,2);pollActive='transactions';poll.resume(true);assert.equal(pendingPoll.size,0);
 console.log('PASS: V2.0.96 actual single poll scheduler, 60s Crypto Market cadence, no added Gold calls, no hidden/unrelated page polling');


 // Disabled shared mode must retain the released Dashboard/Invest polling scope and cadence.
 pollShared=false;pollActive='exchange';const beforeLegacy=[pollCrypto,pollGold];
 poll.resume(true);assert.equal(pendingPoll.size,0);pollClock+=180000;poll.resume(true);assert.equal(pendingPoll.size,0);assert.deepEqual([pollCrypto,pollGold],beforeLegacy);
 pollActive='dashboard';poll.resume(true);assert.deepEqual([pollCrypto,pollGold],beforeLegacy.map(x=>x+1));assert.equal(pendingPoll.size,1);
 advancePoll();assert.deepEqual([pollCrypto,pollGold],beforeLegacy.map(x=>x+2));
 pollActive='invest';pollClock+=55000;poll.resume(true);assert.deepEqual([pollCrypto,pollGold],beforeLegacy.map(x=>x+3));
 pollActive='exchange';poll.resume(true);assert.equal(pendingPoll.size,0);
 console.log('PASS: disabled shared mode preserves legacy Dashboard/Invest scheduler and does not extend Market polling');
 
 const producerStart=app.indexOf('let marketCryptoTickerV294=null;'),producerEnd=app.indexOf('function renderCryptoPrices(){',producerStart);assert.ok(producerStart>=0&&producerEnd>producerStart);
 const producer=app.slice(producerStart,producerEnd),calls=[],events=[],clock=Date.now();
 const makeRow=(symbol,lastPrice,priceChangePercent,closeTime=clock-500,count=1)=>({symbol,lastPrice,priceChangePercent,closeTime,count});
 const sourceRows=[makeRow('BTCUSDT','100','2.5'),makeRow('ETHUSDT','20','-1.25'),makeRow('BNBUSDT','3','0'),makeRow('USDCUSDT','0.9999','0'),makeRow('AVAXUSDT','6.25','-1'),makeRow('TONUSDT','0.9',null),makeRow('ICPUSDT','3.4','1',clock-180000),makeRow('SOLUSDT','0','1'),makeRow('XRPUSDT','0.9','1',clock+180000),makeRow('DOGEUSDT','0.1','1',clock-500,0),makeRow('ADAUSDT','0.14','1'),makeRow('ADAUSDT','0.15','2'),makeRow('USDTUSDT','1','0'),makeRow('PEPEUSDT','0.000001',''),makeRow('NOTINCATALOGUSDT','1','1'),makeRow('BTCUSD','999','2')];
 const harness=new Function('fetch','window','CustomEvent','marketStatus','invAsset','document','renderCryptoPrices','updateInvestFields','renderDashboard','renderInvest','console','let livePrices={},cryptoQuoteStatusV1={};'+producer+';return {run:fetchCryptoPrices,get:()=>({snapshot:marketCryptoTickerV294,prices:livePrices,status:cryptoQuoteStatusV1})}');
 const fake=harness(async(url,opts)=>{calls.push({url,opts});return {ok:true,json:async()=>sourceRows}}, {dispatchEvent:e=>events.push(e.type)},function(type){this.type=type},{textContent:''},{value:'Gold'},{getElementById:()=>null},()=>{},()=>{},()=>{},()=>{},{warn(){}});
 await fake.run();const result=fake.get();assert.equal(calls.length,1);assert.ok(calls[0].url.endsWith('/api/v3/ticker/24hr'));assert.equal(events.filter(e=>e==='mmhvault:market-updated').length,1);assert.deepEqual(Object.keys(result.prices),['BTC','ETH','SOL','BNB','XRP','DOGE','ADA','TRX']);assert.equal(result.prices.AVAX,undefined);assert.equal(result.prices.BTC.price,100);assert.ok(Object.isFrozen(result.snapshot)&&Object.isFrozen(result.snapshot.rows)&&Object.isFrozen(result.snapshot.rows[0]));assert.equal(result.snapshot.rows.some(r=>r.symbol==='BTCUSD'),false);
 
 const limitedCalls=[],limitedEvents=[];const limitedFake=harness(async(url)=>{limitedCalls.push(url);return {ok:false,status:429,headers:{get:()=> '120'}}},{dispatchEvent:e=>limitedEvents.push(e.type)},function(type){this.type=type},{textContent:''},{value:'Gold'},{getElementById:()=>null},()=>{},()=>{},()=>{},()=>{},{warn(){}});await limitedFake.run();await limitedFake.run();assert.equal(limitedCalls.length,1);assert.equal(limitedFake.get().status.available,false);assert.equal(limitedEvents.length,1);
 let releaseFetch;const concurrentCalls=[];const concurrentFake=harness(async(url)=>{concurrentCalls.push(url);await new Promise(resolve=>{releaseFetch=resolve});return {ok:true,json:async()=>sourceRows}},{dispatchEvent:()=>{}},function(type){this.type=type},{textContent:''},{value:'Gold'},{getElementById:()=>null},()=>{},()=>{},()=>{},()=>{},{warn(){}});const firstFetch=concurrentFake.run();await concurrentFake.run();assert.equal(concurrentCalls.length,1);releaseFetch();await firstFetch;console.log('PASS: V2.0.96 rate-limit backoff avoids mirror/fallback retry, concurrent request guard');
 // Both legacy quote consumers share one ticker reader; no live provider request.
 const readerStart=app.indexOf('function createMarketTickerReaderV296('),readerEnd=app.indexOf('\nconst readMarketTickerV296=',readerStart);
 assert.ok(readerStart>=0&&readerEnd>readerStart);
 const createReader=new Function(app.slice(readerStart,readerEnd)+';return createMarketTickerReaderV296')();
 let readerClock=100000,readerCalls=0,releaseReader;
 const shared=createReader(async()=>{readerCalls++;await new Promise(resolve=>{releaseReader=resolve});return {ok:true,json:async()=>[{symbol:'TESTUSDT',lastPrice:'1',quoteVolume:'10'}]}},()=>readerClock);
 const readA=shared(),readB=shared();assert.equal(readA,readB);assert.equal(readerCalls,1);releaseReader();
 const packet=await readA;assert.equal(await shared(),packet);assert.equal(readerCalls,1);assert.equal(packet.receivedAt,readerClock);assert.equal(packet.rows[0].quoteVolume,'10');assert.ok(Object.isFrozen(packet.rows[0]));
 readerClock+=60000;const refreshed=shared();assert.equal(readerCalls,2);releaseReader();await refreshed;
 let rateCalls=0;const blocked=createReader(async()=>{rateCalls++;return {ok:false,status:429,headers:{get:()=> '120'}}},()=>readerClock);
 await assert.rejects(blocked(),e=>e.marketLimited===true);await assert.rejects(blocked(),e=>e.marketLimited===true);assert.equal(rateCalls,1);
 let failureCalls=0;const failed=createReader(async()=>{failureCalls++;throw Error('fixture unavailable')},()=>readerClock);
 await assert.rejects(failed(),/fixture unavailable/);await assert.rejects(failed(),/fixture unavailable/);assert.equal(failureCalls,3);
 assert.equal(app.split('https://data-api.binance.vision/api/v3/ticker/24hr').length-1,1);
 assert.equal(app.split('await readMarketTickerV296()').length-1,2);
 console.log('PASS: two public ticker consumers share in-flight and cached data; no duplicate rate-limit retry');

 // Enabled transport is a synthetic copy of the release-disabled producer, never a live configuration change.
 const sharedSwitch='const MMH_CRYPTO_SHARED_SOURCE_V296=null;';
 assert.equal(producer.split(sharedSwitch).length,2);
 const enabledProducer=producer.replace(sharedSwitch,'const MMH_CRYPTO_SHARED_SOURCE_V296="fixture";');
 const enabledHarness=new Function('fetch','window','CustomEvent','marketStatus','invAsset','document','renderCryptoPrices','updateInvestFields','renderDashboard','renderInvest','console','let livePrices={BTC:{price:77,change:1}},cryptoQuoteStatusV1={available:true,updatedAt:123,source:"old"};'+enabledProducer+';return {run:fetchCryptoPrices,read:readMarketTickerV296,set:r=>{mmhSharedMarketReaderV296=r},get:()=>({prices:livePrices,status:cryptoQuoteStatusV1,snapshot:marketCryptoTickerV294})}');
 let directCalls=0,sharedEvents=0,adapterRefreshes=0;
 const gated=enabledHarness(async()=>{directCalls++;throw Error('Unexpected network')},{dispatchEvent:()=>sharedEvents++},function(type){this.type=type},{textContent:''},{value:'Crypto'},{getElementById:()=>null},()=>{},()=>{},()=>{},()=>{},{warn(){}});
 await assert.rejects(gated.read(),/Shared reference unavailable/);
 gated.set({enabled:false,refresh:async()=>{},getPacket:()=>null});
 await assert.rejects(gated.read(),/Shared reference unavailable/);
 let sharedPacket={source:'other',unit:'USDT',rows:[{symbol:'BTCUSDT',lastPrice:'100'}]};
 gated.set({enabled:true,refresh:async()=>adapterRefreshes++,getPacket:()=>sharedPacket});
 await assert.rejects(gated.read(),/Shared reference unavailable/);
 sharedPacket={...sharedPacket,source:'fixture',unit:'USD'};
 await assert.rejects(gated.read(),/Shared reference unavailable/);
 sharedPacket={...sharedPacket,unit:'USDT',rows:[]};
 await assert.rejects(gated.read(),/Shared reference unavailable/);
 sharedPacket={...sharedPacket,rows:[{symbol:'BTCUSDT',lastPrice:'100'}]};
 assert.equal(await gated.read(),sharedPacket);
 const previousValuations=gated.get().prices;
 await gated.run();
 assert.equal(gated.get().prices,previousValuations);
 assert.equal(gated.get().prices.BTC.price,77);
 assert.equal(gated.get().status.available,false);
 assert.equal(gated.get().status.updatedAt,123);
 assert.equal(gated.get().snapshot,null);
 assert.equal(sharedEvents,1);
 assert.equal(directCalls,0);
 assert.equal(adapterRefreshes,4);
 console.log('PASS: V2.0.96 enabled shared transport fails closed, rejects wrong source/unit, preserves prior USD valuations without direct provider requests');
 await page.evaluate(({snapshot,prices,status})=>{window.marketCryptoTickerV294=snapshot;window.livePrices=prices;window.cryptoQuoteStatusV1=status;dispatchEvent(new Event('mmhvault:market-updated'))},result);
 assert.match(await coinRow('BTC').locator('td').first().textContent(),/100 USDT/);assert.equal(await coinRow('BNB').locator('.mv289-change').textContent(),'0.00%');assert.match(await coinRow('USDC').locator('td').first().textContent(),/0.9999 USDT/);assert.equal(await coinRow('USDT').locator('td').first().textContent(),'—');assert.equal(await coinRow('SOL').locator('td').first().textContent(),'—');assert.equal(await coinRow('XRP').locator('td').first().textContent(),'—');assert.equal(await coinRow('DOGE').locator('td').first().textContent(),'—');
 for(const [code,value,change,stale] of [['AVAX','6.25 USDT','↓ 1.00%',false],['TON','0.9 USDT',null,false],['ICP','3.4 USDT','↑ 1.00%',true],['PEPE','0.000001 USDT',null,false]]){await cryptoSearch.fill(code);const row=coinRow(code);assert.ok((await row.locator('td').first().textContent()).includes(value));assert.equal(await row.locator('.mv289-stale').count(),0);assert.equal(await row.locator('td').first().getAttribute('data-quote-status'),stale?'stale':'available');if(stale)assert.ok(await row.locator('td').first().getAttribute('title'));if(change===null)assert.equal(await row.locator('.mv289-change').count(),0);else assert.equal(await row.locator('.mv289-change').textContent(),change)}
 await cryptoSearch.fill('ADA');assert.equal(await coinRow('ADA').locator('td').first().textContent(),'—');
 await page.evaluate(()=>{window.cryptoQuoteStatusV1={source:'Fallback feed',updatedAt:Date.now(),available:true};dispatchEvent(new Event('mmhvault:market-updated'))});await cryptoSearch.fill('BTC');assert.match(await coinRow('BTC').locator('td').first().textContent(),/100 USD/);await cryptoSearch.fill('AVAX');assert.match(await coinRow('AVAX').locator('td').first().textContent(),/6.25 USDT/);assert.equal(await coinRow('AVAX').locator('.mv289-stale').count(),0);assert.equal(await coinRow('AVAX').locator('td').first().getAttribute('data-quote-status'),'stale');const cryptoStamp=cryptoRoot.locator('.mv289-crypto-updated');assert.doesNotMatch(await cryptoStamp.textContent(),/stale/i);assert.equal(await cryptoStamp.getAttribute('data-quote-status'),'stale');assert.match(await cryptoStamp.getAttribute('title'),/stale/i);assert.match(await cryptoStamp.getAttribute('aria-label'),/stale/i);
 await cryptoSearch.fill('AVAX');await coinRow('AVAX').locator('[data-crypto-trend=AVAX]').click();const observed=cryptoRoot.locator('.mv275-history-dialog');assert.match(await observed.locator('.mv295-crypto-quote strong').textContent(),/6.25 USDT/);assert.match(await observed.locator('.mv295-crypto-record tbody').textContent(),/6.25 USDT/);assert.match(await observed.locator('.mv295-crypto-status').textContent(),/stale/i);assert.match(await observed.locator('.mv295-crypto-quote span').textContent(),/Reported 24h change/);assert.equal(await observed.locator('.mv2-history-ranges button:disabled').count(),0);assert.equal(await observed.locator('.mv2-history-ranges button[aria-pressed=true]').textContent(),'24H');for(const label of ['7D','30D','24H']){await observed.getByRole('button',{name:label,exact:true}).click();assert.equal(await observed.locator('.mv2-history-ranges button[aria-pressed=true]').textContent(),label);assert.match(await observed.locator('.mv296-crypto-empty').textContent(),new RegExp('^'+label+' · '));assert.equal(await observed.locator('.mv296-history-records').getAttribute('data-range'),label);assert.match(await observed.locator('.mv296-history-records p').textContent(),new RegExp('^'+label+' · '));assert.equal(await observed.locator('svg,canvas').count(),0);assert.match(await observed.locator('.mv295-crypto-record tbody').textContent(),/6.25 USDT/);}assert.equal(await observed.locator('svg,canvas').count(),0);await page.keyboard.press('Escape');await observed.waitFor({state:'hidden'});
 const moving=cryptoRoot.locator('.mv289-crypto-ticker .mv275-scroll'),track=moving.locator('.mv275-track');await moving.hover();assert.equal(await track.evaluate(e=>getComputedStyle(e).animationPlayState),'running');assert.ok(await track.evaluate(e=>parseFloat(getComputedStyle(e).animationDuration)>=60));await moving.click({position:{x:5,y:5}});await moving.focus();assert.equal(await track.evaluate(e=>getComputedStyle(e).animationPlayState),'running');
 await page.evaluate(()=>{delete window.marketCryptoTickerV294;delete window.livePrices;delete window.cryptoQuoteStatusV1;dispatchEvent(new Event('mmhvault:market-updated'))});await cryptoSearch.fill('');
 console.log('PASS: V2.0.94 actual producer in mocked one-request harness, separate unchanged eight-coin accounting map, native multi-coin display, exact pairs, zero versus missing, invalid/duplicate guards, stale and USD fallback semantics; no external requests');
 const cryptoPager=cryptoRoot.locator('[data-market-pager=crypto]'),nextCrypto=cryptoPager.locator('[data-market-page="1"]');const coinCodes=[];let logoCount=0;for(let i=0;i<7;i++){const rows=cryptoBoard.locator('tbody tr[data-crypto-code]');const chunk=await rows.evaluateAll(rs=>rs.map(r=>r.dataset.cryptoCode));assert.equal(chunk.length,i===6?2:8);coinCodes.push(...chunk);await rows.locator('img').evaluateAll(imgs=>Promise.all(imgs.map(img=>img.decode())));logoCount+=await rows.locator('img').count();if(i<6)await nextCrypto.click()}assert.equal(new Set(coinCodes).size,50);assert.equal(logoCount,30);assert.ok(await nextCrypto.isDisabled());assert.ok(coinCodes.includes('TON')&&coinCodes.includes('ICP')&&coinCodes.includes('USDT'));
 await cryptoSearch.fill('BTC');const trend=cryptoBoard.locator('[data-crypto-trend=BTC]');await trend.click();const trendDialog=cryptoRoot.locator('.mv275-history-dialog');assert.ok(await trendDialog.isVisible());assert.equal(await cryptoRoot.getAttribute('data-market-detail'),'category');assert.equal(await trendDialog.locator('svg,canvas').count(),0);assert.equal(await trendDialog.locator('.mv2-history-ranges button:disabled').count(),0);await trendDialog.getByRole('button',{name:'30D',exact:true}).click();assert.equal(await trendDialog.locator('.mv2-history-ranges button[aria-pressed=true]').textContent(),'30D');assert.match(await trendDialog.locator('.mv296-crypto-empty').textContent(),/^30D · /);assert.equal(await trendDialog.locator('svg,canvas').count(),0);assert.equal(await trendDialog.locator('.mv295-crypto-record tbody').textContent(),'———');assert.equal(await trendDialog.locator('.mv296-history-records').getAttribute('data-range'),'30D');await page.keyboard.press('Escape');await trendDialog.waitFor({state:'hidden'});assert.ok(await trend.evaluate(e=>e===document.activeElement));await cryptoSearch.fill('');
 await cryptoRoot.locator('[data-mv2-section=currency]').click();const pagedFx=cryptoRoot.locator('.mv275-board'),pagerFx=cryptoRoot.locator('[data-market-pager=currency]'),nextFx=pagerFx.locator('[data-market-page="1"]');const codes=[];for(let i=0;i<30;i++){const chunk=await pagedFx.locator('tbody tr').evaluateAll(rs=>rs.map(r=>r.dataset.fxCode));assert.ok(chunk.length>0&&chunk.length<=8);codes.push(...chunk);if(await nextFx.isDisabled())break;await nextFx.click()}assert.equal(new Set(codes).size,codes.length);assert.deepEqual(codes.slice(0,21),['USD','THB','CNY','EUR','SGD','MYR','JPY','GBP','KRW','AED','TWD','AUD','NZD','CAD','HKD','INR','MOP','PHP','KHR','VND','LAK']);assert.ok(codes.includes('KPW')&&codes.includes('XCD'));console.log('PASS: V2.0.89 50-coin catalogue across seven pages, 30 decoded logos, Crypto history modal, FX inline search and watch filter, native quote safety, responsive frame and all Exchange pages without duplicates');
 // V2.0.92: reproduce owner screenshot viewport and direct repeated tab transitions.
 await page.setViewportSize({width:440,height:956});
 for(const kind of ['currency','crypto','currency','crypto','oil']){await cryptoRoot.locator('[data-mv2-section="'+kind+'"]').click();assert.equal(await cryptoRoot.locator('.mv277-toolbar').isVisible(),kind==='currency');assert.equal(await cryptoRoot.locator('.mv288-crypto-toolbar').isVisible(),kind==='crypto');assert.equal(await cryptoRoot.locator('.mv292-energy-toolbar').isVisible(),kind==='oil');if(kind!=='oil')assert.equal(await cryptoRoot.locator('.mv275-board tbody tr').count(),8)}
 const energyCard=cryptoRoot.locator('[data-energy-detail=ron92]'),energyDialog=cryptoRoot.locator('.mv275-history-dialog');await energyCard.click();assert.ok(await energyDialog.isVisible());assert.deepEqual(await energyDialog.locator('.mv293-energy-detail strong').allTextContents(),['—','—','—']);assert.equal(await energyDialog.locator('.mv275-empty-chart svg,canvas').count(),0);await page.keyboard.press('Escape');await energyDialog.waitFor({state:'hidden'});await page.waitForFunction(()=>document.activeElement?.dataset.energyDetail==='ron92');
 console.log('PASS: V2.0.92 isolated toolbars across direct mobile switches, single-row search/actions and Energy read-only detail dialog');
 // V2.0.91: real wheel over a row in an isolated constrained outer page scroller.
 await page.setViewportSize({width:440,height:520});
 await page.evaluate(()=>{const root=document.getElementById('exchange');const host=document.createElement('div');host.id='mv292-scroll-fixture';host.style.cssText='height:400px;overflow-y:auto;overscroll-behavior:auto;position:relative';root.before(host);host.append(root);const style=document.createElement('style');style.id='mv292-scroll-fixture-style';style.textContent='#mv292-scroll-fixture #exchange.page.active{height:auto!important;max-height:none!important;overflow:visible!important;position:static!important;margin:0!important;width:100%!important}';document.head.append(style)});
 for(const kind of ['currency','crypto']){await cryptoRoot.locator('[data-mv2-section="'+kind+'"]').click();const host=page.locator('#mv292-scroll-fixture');await host.evaluate(e=>e.scrollTop=0);const board=cryptoRoot.locator('.mv275-board');assert.equal(await board.locator('tbody tr').count(),8);const row=board.locator('tbody tr').first();await row.hover();const before=await host.evaluate(e=>e.scrollTop);await page.mouse.wheel(0,280);await page.waitForFunction(n=>document.getElementById('mv292-scroll-fixture').scrollTop>n,before);assert.equal(await board.locator('tbody tr').count(),8);assert.ok(await board.locator('tbody tr').last().evaluate(e=>e.getBoundingClientRect().height>0));}
 await page.evaluate(()=>{const host=document.getElementById('mv292-scroll-fixture');host.before(document.getElementById('exchange'));host.remove();document.getElementById('mv292-scroll-fixture-style').remove()});
 console.log('PASS: V2.0.91 responsive FX header, neutral table cells and active tab, real wheel over FX/Crypto rows in outer scroll fixture, eight rows, Energy V2 frame and unavailable quote guards');
 // Gold selection: owner-scoped display preference, verified cache only, no production data.
 await page.setViewportSize({width:390,height:800});
 await page.evaluate(()=>{document.documentElement.lang='en';localStorage.setItem('mmhvault_language_v3363','en');localStorage.removeItem('mmhvault_market_gold_display_v284_fixture-market-a');localStorage.removeItem('mmhvault_market_gold_display_v284_fixture-market-b');currentSessionUser={id:'fixture-market-a'};dispatchEvent(new Event('mmhvault:config-owner-changed'))});
 await page.locator('#exchange [data-mv2-section=gold]').click();
 const goldRoot=page.locator('#exchange'),goldBase=goldRoot.locator('.mv284-gold-base'),goldPicker=goldRoot.locator('.mv284-gold-picker'),goldQuote=goldRoot.locator('[data-gold-quote=international]');
 for(const id of ['gold:local24','gold:local23','gold:kyattha']){
 await goldRoot.locator('[data-gold-detail="'+id+'"]').click();assert.equal(await goldRoot.getAttribute('data-market-detail'),'instrument');assert.equal(await goldRoot.locator('.mv287-gold-local strong').textContent(),'—');assert.match(await goldRoot.locator('.mv287-gold-local small').textContent(),/Data not connected/);assert.equal(await goldRoot.locator('.mv2-detail-rows [data-watch-star]').count(),0);assert.equal(await goldRoot.locator('.mv2-history svg').count(),0);assert.ok(await goldRoot.locator('.mv2-history').isVisible());await goldRoot.locator('.mv283-gold-toolbar .mv2-back').click();assert.equal(await goldRoot.getAttribute('data-market-detail'),'category');
 }
 const originalPrice=await goldQuote.locator('.mv2-value').textContent();
 const quoteTime=Date.now()-60000;await page.evaluate(t=>{window.goldMarketState={spotUSD:2000,updatedAt:t,source:'fixture-gold',stale:false};dispatchEvent(new Event('mmhvault:market-updated'))},quoteTime);
 const updated=goldRoot.locator('.mv284-gold-updated');assert.equal(await updated.getAttribute('datetime'),new Date(quoteTime).toISOString());assert.match(await updated.getAttribute('title'),/fixture-gold/);assert.equal(await goldRoot.locator('.mv284-gold-convert').textContent(),'Convert');
 const nativePrice=await goldQuote.locator('.mv2-value').textContent();assert.match(nativePrice,/2,000/);
 await page.evaluate(()=>{window.goldMarketState={spotUSD:2000,updatedAt:Date.now()-1800000,source:'fixture-gold',stale:true};dispatchEvent(new Event('mmhvault:market-updated'))});assert.doesNotMatch(await updated.textContent(),/stale/i);assert.equal(await updated.getAttribute('data-quote-status'),'stale');assert.match(await updated.getAttribute('title'),/stale/i);assert.match(await updated.getAttribute('aria-label'),/stale/i);
 await page.evaluate(t=>{window.goldMarketState={spotUSD:2000,updatedAt:t,source:'fixture-gold',stale:false};dispatchEvent(new Event('mmhvault:market-updated'))},quoteTime);

 await goldBase.click();await goldPicker.waitFor({state:'visible'});assert.ok(await goldPicker.locator('.ap-currency-section-v2').count());assert.ok(await goldPicker.evaluate(e=>{const a=e.getBoundingClientRect(),b=document.getElementById('exchange').getBoundingClientRect();return a.left>=b.left-1&&a.right<=b.right+1&&a.right<=innerWidth+1}));
 await goldPicker.locator('input').fill('THB');await goldPicker.locator('[data-ap-currency=THB]').click();await goldPicker.waitFor({state:'hidden'});assert.match(await goldBase.textContent(),/THB/);assert.equal(await goldQuote.locator('.mv2-value').textContent(),nativePrice);assert.match(await goldQuote.locator('.mv284-gold-reference').textContent(),/THB/);
 // Use a synthetic, valid USD cache to verify reference multiplication, then expire it.
 const cacheBefore=await page.evaluate(()=>localStorage.getItem('mmhvault-public-asia-fx-v10'));
 await page.evaluate(()=>{const now=Math.floor(Date.now()/1000);localStorage.setItem('mmhvault-public-asia-fx-v10',JSON.stringify({result:'success',base_code:'USD',rates:{USD:1,THB:35,MMK:5000},time_last_update_unix:now-60,time_next_update_unix:now+3600}));dispatchEvent(new Event('mmhvault:market-updated'))});
 assert.match(await goldQuote.locator('.mv284-gold-reference').textContent(),/Reference conversion.*70,000 THB/);assert.equal(await goldQuote.locator('.mv2-value').textContent(),nativePrice);
 await page.evaluate(()=>{const cache=JSON.parse(localStorage.getItem('mmhvault-public-asia-fx-v10'));cache.time_next_update_unix=Math.floor(Date.now()/1000)-1;localStorage.setItem('mmhvault-public-asia-fx-v10',JSON.stringify(cache));dispatchEvent(new Event('mmhvault:market-updated'))});
 assert.match(await goldQuote.locator('.mv284-gold-reference').textContent(),/No verified reference conversion.*THB/);
 await page.evaluate(raw=>{if(raw===null)localStorage.removeItem('mmhvault-public-asia-fx-v10');else localStorage.setItem('mmhvault-public-asia-fx-v10',raw);dispatchEvent(new Event('mmhvault:market-updated'))},cacheBefore);
 assert.equal(await page.evaluate(()=>localStorage.getItem('mmhvault_market_base_v276_fixture-market-a')),null);
 await goldBase.click();await goldPicker.waitFor({state:'visible'});await page.evaluate(()=>{currentSessionUser={id:'fixture-market-b'};dispatchEvent(new Event('mmhvault:config-owner-changed'))});await goldPicker.waitFor({state:'hidden'});assert.match(await goldBase.textContent(),/SGD/);
 await page.evaluate(()=>{currentSessionUser={id:'fixture-market-a'};dispatchEvent(new Event('mmhvault:config-owner-changed'))});assert.match(await goldBase.textContent(),/THB/);
 await goldBase.click();await goldPicker.waitFor({state:'visible'});await goldPicker.locator('[data-ap-currency=MMK]').click();assert.match(await goldQuote.locator('.mv284-gold-reference').textContent(),/No verified reference conversion.*MMK/);assert.equal(await goldQuote.locator('.mv2-value').textContent(),nativePrice);
 for(const exit of ['.mv285-gold-home','.mv285-gold-return']){
  await goldRoot.locator('.mv284-gold-convert').click();assert.equal(await goldRoot.getAttribute('data-market-view'),'convert');assert.equal(await goldRoot.getAttribute('data-gold-workspace'),'yes');assert.equal(await goldRoot.getAttribute('data-gold-converting'),'yes');
  const convertHeader=goldRoot.locator('.mv280-convert-head');assert.equal(await convertHeader.locator('.mv285-gold-home').textContent(),'Gold');assert.equal(await convertHeader.locator('.mv275-ticker:visible').count(),0);assert.equal(await convertHeader.locator('.mv281-saved:visible').count(),0);assert.equal(await convertHeader.locator('.mv285-gold-return').textContent(),'←');
  assert.equal(await goldRoot.locator('[data-mv2-section=gold]').getAttribute('aria-selected'),'true');
  await convertHeader.locator(exit).click();assert.equal(await goldRoot.getAttribute('data-market-view'),'market');assert.equal(await goldRoot.getAttribute('data-gold-workspace'),'yes');assert.equal(await goldRoot.getAttribute('data-gold-converting'),'no');assert.ok(await goldRoot.locator('.mv284-gold-convert').isVisible());
 }
 await page.evaluate(()=>{delete window.goldMarketState;dispatchEvent(new Event('mmhvault:market-updated'))});assert.equal(await updated.getAttribute('datetime'),null);assert.match(await updated.textContent(),/—/);
 await goldRoot.locator('[data-mv2-section=gold]').click();assert.equal(await goldRoot.getAttribute('data-gold-workspace'),'yes');await goldRoot.locator('[data-mv2-section=currency]').click();
 console.log('PASS: V2.0.84 Gold no ticker, true update time, text Convert, both Gold return paths, independent currency and native quote');console.log('PASS: V2.0.85 Gold same home/Convert toolbar bounds across responsive matrix, identity badges and aligned missing purity table');
 // Mount the real converter UI with a synthetic session, never production data.
 const converterModule=readFileSync(new URL('../exchange-v2/exchange-v2-ui-v1.mjs',import.meta.url),'utf8').replace(/^import .*$/gm,'').replaceAll('export function ','function ');
 const mockConverter=`const ASIA_CURRENCIES_V1=[{code:'USD',en:'US Dollar',zh:'美元',flag:'🇺🇸'},{code:'MMK',en:'Myanmar Kyat',zh:'缅元',flag:'🇲🇲'},{code:'THB',en:'Thai Baht',zh:'泰铢',flag:'🇹🇭'},{code:'JPY',en:'Japanese Yen',zh:'日元',flag:'🇯🇵'}];const canonicalPairV1=x=>x;window.__fxFixture={owner:'fixture-converter',pairs:[],writes:[]};const createExchangeV2SessionV1=()=>({state:()=>({status:'ready',user_id:window.__fxFixture.owner,pairs:window.__fxFixture.pairs.filter(p=>p.user_id===window.__fxFixture.owner)}),quote:()=>({available:false,reason:'missing'}),refresh:async()=>{},clear:()=>{},add:async args=>{const p={...args,user_id:window.__fxFixture.owner,version:1,source:'manual'};window.__fxFixture.writes.push(p);window.__fxFixture.pairs.push(p)}});`;
 await page.addScriptTag({content:mockConverter+converterModule+";window.mountFixtureConverter=mountExchangeV2V1;"});
 await page.evaluate(()=>{const root=document.getElementById('mmhExchangeV2StagingRoot');root.replaceChildren();delete root.dataset.exchangeV2Mounted;window.fixtureConverter=window.mountFixtureConverter({root,db:{},integrated:true});root.hidden=false});
 // Confirm the actual integrated converter (not only the legacy placeholder) opens within Gold.
 await goldRoot.locator('[data-mv2-section=gold]').click();await goldRoot.locator('.mv284-gold-convert').click();
 const goldFx=goldRoot.locator('.mv286-gold-calc');assert.ok(await goldFx.isVisible());assert.equal(await goldRoot.locator('#mmhExchangeV2StagingRoot').isVisible(),false);assert.equal(await goldRoot.locator('.exchange-converter-panel').isVisible(),false);
 assert.ok(await goldFx.evaluate(e=>{const a=e.closest('#exchange').querySelector('.mv283-gold-toolbar').getBoundingClientRect(),b=e.getBoundingClientRect();return Math.abs(a.left-b.left)<=2&&Math.abs(a.right-b.right)<=2}));
 // Independent Gold calculator uses only synthetic native spot fixture; local prices unavailable.
 const gc=k=>goldFx.locator('[data-gold-calc="'+k+'"]'),gm=k=>goldFx.locator('[data-gold-measure="'+k+'"]');
 assert.deepEqual(await gc('type').locator('option').allTextContents(),['16 Pe Ye','15 Pe Ye','New 16 Pe Ye','New 15 Pe Ye','World gold (USD)']);assert.equal(await gc('unit').locator('option').count(),5);
 const gp=key=>goldFx.locator('[data-gold-picker="'+key+'"]'),gmnu=key=>goldFx.locator('#mv287-gc-'+key);
 const chooseGold=async(key,value)=>{await gp(key).click();await gmnu(key).waitFor({state:'visible'});assert.equal(await gp(key).getAttribute('aria-expanded'),'true');assert.ok(await gmnu(key).evaluate(e=>{const a=e.getBoundingClientRect(),b=document.getElementById('exchange').getBoundingClientRect();return a.left>=b.left-1&&a.right<=b.right+1&&a.right<=innerWidth+1&&a.top>=-1&&a.bottom<=innerHeight+1}));await gmnu(key).locator('[data-gold-option="'+value+'"]').click();assert.equal(await gp(key).getAttribute('aria-expanded'),'false');assert.equal(await gc(key).inputValue(),value)};
 assert.equal(await gc('type').isVisible(),false);assert.equal(await gc('unit').isVisible(),false);await gp('type').click();await page.keyboard.press('Escape');assert.equal(await gp('type').getAttribute('aria-expanded'),'false');assert.ok(await gp('type').evaluate(e=>e===document.activeElement));
 await chooseGold('type','16');await chooseGold('unit','kyattha');await goldFx.locator('input[data-gold-calc=weight]').fill('1');
 assert.equal(await gm('pae').textContent(),'16');assert.equal(await gm('yway').textContent(),'128');assert.equal(await gm('gram').textContent(),'16.588533');assert.match(await goldFx.locator('p.mv286-note').textContent(),/not verified local standard/);await chooseGold('type','new16');assert.equal(await gm('gram').textContent(),'16.329325');assert.match(await goldFx.locator('p.mv286-note').textContent(),/Official weight standard/);await chooseGold('type','new15');assert.equal(await gm('gram').textContent(),'16.329325');assert.equal(await gc('result').textContent(),'—');assert.ok(await gc('sell').isDisabled());assert.ok(await gc('buy').isDisabled());assert.ok(await gc('mid').isDisabled());
 await goldFx.locator('button[data-gold-calc=budget]').click();await goldFx.locator('input[data-gold-calc=budget]').fill('1000000');assert.equal(await gc('result').textContent(),'—');assert.equal(await gm('kyattha').textContent(),'—');
 const t=Date.now()-60000;await page.evaluate(t=>{window.goldMarketState={spotUSD:2000,updatedAt:t,source:'fixture-gold',stale:false};dispatchEvent(new Event('mmhvault:market-updated'))},t);
 await chooseGold('type','world');assert.match(await gc('price').textContent(),/2,000 USD/);assert.equal(await gc('time').getAttribute('datetime'),new Date(t).toISOString());assert.equal(await gc('spot').getAttribute('aria-pressed'),'true');await goldFx.locator('input[data-gold-calc=budget]').fill('2000');assert.equal(await gm('ounce').textContent(),'1');
 await goldFx.locator('button[data-gold-calc=weight]').click();await chooseGold('unit','ounce');await goldFx.locator('input[data-gold-calc=weight]').fill('2');assert.equal(await gc('result').textContent(),'4,000 USD');
 await goldFx.locator('input[data-gold-calc=weight]').fill('-1');assert.equal(await gc('result').textContent(),'—');assert.equal(await gm('ounce').textContent(),'—');
 await goldFx.locator('input[data-gold-calc=weight]').fill('1');await page.evaluate(()=>{window.goldMarketState={spotUSD:2000,updatedAt:Date.now()-1800000,source:'fixture-gold',stale:true};dispatchEvent(new Event('mmhvault:market-updated'))});assert.equal(await gc('result').textContent(),'—');assert.equal(await gm('ounce').textContent(),'1');
 await page.evaluate(()=>{delete window.goldMarketState;dispatchEvent(new Event('mmhvault:market-updated'))});
 await goldRoot.locator('.mv280-convert-head .mv285-gold-home').click();assert.equal(await goldRoot.getAttribute('data-gold-workspace'),'yes');assert.equal(await goldFx.isVisible(),false);await goldRoot.locator('[data-mv2-section=currency]').click();
 console.log('PASS: V2.0.85 independent Gold calculator, five types and units, weight/budget modes, missing local and stale spot safeguards, no shared converter visible');console.log('PASS: V2.0.86 all local Gold details, honest unavailable data, V2 picker menu bounds, selection and Escape focus');
 for(const width of [320,390,768,1440])for(const light of [false,true])for(const lang of ['en','zh','my']){
  await page.setViewportSize({width,height:800});
  await page.evaluate(([light,lang])=>{document.body.classList.toggle('light',light);document.documentElement.lang=lang;localStorage.setItem('mmhvault_language_v3363',lang);dispatchEvent(new Event('mmhvault-language-change'))},[light,lang]);
  const root=page.locator('#exchange'),fx=root.locator('#mmhExchangeV2StagingRoot');
  await root.locator('[data-mv2-section=currency]').click();if(await root.getAttribute('data-market-view')!=='convert')await root.locator('.mv274-convert').click();
  assert.equal(await root.getAttribute('data-exchange-subview'),'convert');
  const aligned=()=>fx.evaluate(e=>{const a=e.closest('#exchange').querySelector('.mv280-convert-head').getBoundingClientRect(),p=[...e.querySelectorAll('.fxv2-grid>.fxv2-panel')].find(x=>getComputedStyle(x).display!=='none'),b=p.getBoundingClientRect();return {ok:Math.abs(a.left-b.left)<=2&&Math.abs(a.right-b.right)<=2,header:[a.left,a.right],panel:[b.left,b.right]}});
  const converterWidth=await aligned();assert.ok(converterWidth.ok,JSON.stringify({width,light,lang,converterWidth}));
  assert.ok(await fx.locator('.fxv2-panel').first().isVisible());assert.equal(await fx.locator('.fxv2-panel').nth(1).isVisible(),false);
  assert.ok(await fx.evaluate(e=>{const a=e.querySelector('[data-v2-amount]').getBoundingClientRect(),b=e.querySelector('[data-v2-pick=from]').getBoundingClientRect();return a.bottom<=b.top+1&&e.querySelector('[data-v2-pair-names]').textContent.includes('→')}));
  assert.equal(await fx.locator('[data-v2-mode]:disabled').count(),4);assert.ok((await fx.locator('[data-v2-mode-note]').textContent()).trim().length>0);assert.equal(await fx.locator('[data-v2-value]').textContent(),'—');
  const from=fx.locator('[data-v2-pick=from]'),menu=fx.locator('.fxv2-inline-picker');await from.click();await menu.waitFor({state:'visible'});assert.equal(await menu.evaluate(e=>e.tagName),'DIV');assert.ok(await menu.evaluate(e=>{const a=e.getBoundingClientRect(),b=document.getElementById('exchange').getBoundingClientRect();return a.left>=b.left-1&&a.right<=b.right+1&&a.left>=0&&a.right<=innerWidth+1}),'converter picker must stay inside workspace');assert.ok(await menu.locator('.ap-currency-section-v2').count(),'actual shared converter renderer');assert.equal(await menu.locator('[data-ap-currency=THB]>span').count(),2);
  await menu.locator('input').fill('THB');await menu.locator('[data-ap-currency=THB]').click();await menu.waitFor({state:'hidden'});assert.match(await from.textContent(),/THB/);
  await root.locator('.mv281-saved').click();assert.equal(await root.getAttribute('data-exchange-subview'),'saved');assert.equal(await fx.locator('.fxv2-panel').first().isVisible(),false);assert.ok(await fx.locator('.fxv2-panel').nth(1).isVisible());const savedWidth=await aligned();assert.ok(savedWidth.ok,JSON.stringify({width,light,lang,savedWidth}));const editor=fx.locator('dialog');await editor.waitFor({state:'visible'});assert.equal(await editor.getAttribute('data-inline-add'),'yes');assert.equal(await fx.locator('[data-v2-list]').isVisible(),false);await editor.locator('[data-v2-pick=quote]').click();await menu.waitFor({state:'visible'});assert.equal(await editor.locator('.fxv2-inline-picker').count(),1);assert.ok(await menu.evaluate(e=>{const a=e.getBoundingClientRect(),b=e.closest('dialog').getBoundingClientRect();return a.left>=b.left-1&&a.right<=b.right+1}),'editor picker must stay inside dialog');await menu.locator('input').fill('JPY');await menu.locator('[data-ap-currency=JPY]').click();assert.match(await editor.locator('[data-v2-pick=quote]').textContent(),/JPY/);await editor.locator('[data-v2-action=cancel]').last().click();await editor.waitFor({state:'hidden'});assert.ok(await fx.locator('[data-v2-list]').isVisible());await fx.locator('[data-v2-action=add]').click();await editor.waitFor({state:'visible'});assert.equal(await editor.getAttribute('data-inline-add'),'yes');
  await root.locator('.mv274-convert').click();assert.equal(await root.getAttribute('data-exchange-subview'),'convert');await editor.waitFor({state:'hidden'});await root.locator('.mv277-toolbar .mv281-fx-home').click();assert.equal(await root.getAttribute('data-market-view'),'market');
 }
 // Synthetic-only add, duplicate and owner-transition checks; no cloud writes.
 await page.setViewportSize({width:390,height:800});const root=page.locator('#exchange'),fx=root.locator('#mmhExchangeV2StagingRoot'),editor=fx.locator('dialog');
 await root.locator('[data-mv2-section=currency]').click();await root.locator('.mv281-saved').click();await editor.waitFor({state:'visible'});
 await editor.locator('[data-v2-rate]').fill('0');await editor.locator('[data-v2-action=save]').click();assert.equal(await page.evaluate(()=>window.__fxFixture.writes.length),0);assert.ok((await editor.locator('[data-v2-editor-status]').textContent()).trim());
 await editor.locator('[data-v2-rate]').fill('10');await editor.locator('[data-v2-action=save]').click();await editor.waitFor({state:'hidden'});assert.equal(await page.evaluate(()=>window.__fxFixture.writes.length),1);assert.equal(await fx.locator('.fxv2-item').count(),1);
 await fx.locator('[data-v2-action=add]').click();await editor.waitFor({state:'visible'});await editor.locator('[data-v2-rate]').fill('11');await editor.locator('[data-v2-action=save]').click();assert.equal(await page.evaluate(()=>window.__fxFixture.writes.length),1);assert.ok((await editor.locator('[data-v2-editor-status]').textContent()).trim());
 await editor.locator('[data-v2-rate]').fill('123');await page.evaluate(()=>{window.__fxFixture.owner='fixture-converter-b';dispatchEvent(new Event('mmhvault:config-owner-changed'))});await editor.waitFor({state:'visible'});assert.equal(await editor.locator('[data-v2-rate]').inputValue(),'');assert.equal(await page.evaluate(()=>window.__fxFixture.writes.length),1);assert.equal(await fx.locator('.fxv2-item').count(),0);
 await root.locator('.mv277-toolbar .mv281-fx-home').click();
 // Reproduce the old outer black workspace independently of the inner card.
 await page.evaluate(()=>{const root=document.getElementById('exchange'),main=document.createElement('main');main.className='wrap';root.before(main);main.append(root);const old=document.createElement('style');old.textContent='html body.mmh-workspace-active:not(.auth-page-active) main.wrap.wrap.wrap.wrap.wrap.wrap.wrap{background:#0a0a0a!important;background-image:linear-gradient(#111,#000)!important}';document.head.append(old)});
 for(const light of [false,true]){await page.evaluate(light=>document.body.classList.toggle('light',light),light);await root.locator('[data-mv2-section=currency]').click();const canvas=await page.evaluate(()=>{const main=document.querySelector('main.wrap'),root=document.getElementById('exchange'),probe=document.createElement('div');probe.style.backgroundColor='var(--uv-bg,#19212e)';document.body.append(probe);const expected=getComputedStyle(probe).backgroundColor;probe.remove();return {expected,main:getComputedStyle(main).backgroundColor,body:getComputedStyle(document.body).backgroundColor,page:getComputedStyle(root).backgroundColor,image:getComputedStyle(main).backgroundImage}});assert.ok(canvas.main===canvas.expected&&canvas.body===canvas.expected&&canvas.page===canvas.expected&&canvas.image==='none',JSON.stringify({light,canvas}));}
 for(const light of [false,true]){await page.evaluate(light=>document.body.classList.toggle('light',light),light);await root.locator('[data-mv2-section=gold]').click();const canvas=await page.evaluate(()=>{const main=document.querySelector('main.wrap'),root=document.getElementById('exchange'),probe=document.createElement('div');probe.style.backgroundColor='var(--uv-bg,#19212e)';document.body.append(probe);const expected=getComputedStyle(probe).backgroundColor;probe.remove();return {expected,main:getComputedStyle(main).backgroundColor,body:getComputedStyle(document.body).backgroundColor,page:getComputedStyle(root).backgroundColor,image:getComputedStyle(main).backgroundImage}});assert.ok(canvas.main===canvas.expected&&canvas.body===canvas.expected&&canvas.page===canvas.expected&&canvas.image==='none',JSON.stringify({light,canvas}));}
 for(const light of [false,true])for(const width of [440,1440]){await page.setViewportSize({width,height:956});await page.evaluate(light=>document.body.classList.toggle('light',light),light);for(const kind of ['oil','all','crypto','currency','gold']){await root.locator('[data-mv2-section="'+kind+'"]').click();const canvas=await page.evaluate(()=>{const m=document.querySelector('main.wrap'),e=document.getElementById('exchange'),p=document.createElement('div');p.style.backgroundColor='var(--uv-bg)';document.body.append(p);const expected=getComputedStyle(p).backgroundColor;p.style.backgroundColor='var(--uv-card)';const card=getComputedStyle(p).backgroundColor;p.remove();return {expected,card,main:getComputedStyle(m).backgroundColor,body:getComputedStyle(document.body).backgroundColor,page:getComputedStyle(e).backgroundColor,nav:getComputedStyle(e.querySelector('.mv2-nav')).backgroundColor,image:getComputedStyle(m).backgroundImage,pseudo:getComputedStyle(m,'::after').content}});assert.ok(canvas.main===canvas.expected&&canvas.body===canvas.expected&&canvas.page===canvas.expected&&canvas.nav===canvas.card&&canvas.image==='none'&&canvas.pseudo==='none',JSON.stringify({kind,width,light,canvas}));}}
 await root.locator('[data-mv2-section=all]').click();await root.locator('.mv274-snapshot-row[data-kind=oil]').first().click();assert.equal(await root.getAttribute('data-market-detail'),'overview');await root.locator('[data-mv2-section=oil]').click();assert.equal(await root.getAttribute('data-energy-workspace'),'yes');await root.locator('[data-mv2-section=all]').click();await root.locator('.mv2-grid [data-mv2-category=crypto]').click();assert.equal(await root.getAttribute('data-crypto-workspace'),'yes');assert.equal(await root.locator('.mv289-crypto-board tbody tr').count(),8);
 console.log('PASS: V2.0.93 unified five-tab workspace canvas in both themes, responsive overview groups, reference accordion, quick navigation and unavailable Energy guards');
 console.log('PASS: V2.0.83 Gold-only shared V2 canvas, full-width header, responsive frame and back navigation');
 console.log('PASS: V2.0.82 shared outer workspace canvas, full-width subviews and currency identity geometry');
 console.log('PASS: V2.0.81 integrated rate mode disabled state, synthetic valid/invalid/duplicate save and owner reset; no production calls');
 console.log('PASS: V2.0.78 real converter UI with synthetic session, 24 '+engine+' cases, no production calls');
 console.log('PASS: V2.0.78 mounted Market, compact ticker, inline toolbar, nonmodal shared-style currency dropdown, owner-scoped overrides and reset, collapsible search, history dialog, responsive sections and converter; '+mountedCases+' '+engine+' isolated cases');

 // Mounted shared transport: only a route-intercepted, synthetic response; never enable release configuration.
 for(const valid of [true,false]){
  const sharedPage=await context.newPage();
  let referenceRequests=0;
  try{
   const stamp=Date.now()-1000;
   await sharedPage.route(origin+'/v1/crypto-reference',async route=>{
    referenceRequests++;
    assert.equal(route.request().method(),'GET');
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({version:1,source:valid?'fixture-shared':'wrong-source',asOf:stamp,fetchedAt:stamp,stale:false,quotes:[{symbol:'BTCUSDT',unit:'USDT',price:123.45,change24h:2.5,at:stamp,stale:false},{symbol:'ETHUSDT',unit:'USDT',price:22,change24h:0,at:stamp,stale:false}]})});
   });
   await sharedPage.goto(origin+'/');
   await sharedPage.setContent('<!doctype html><html lang="en"><head>'+css+marketStyle+'</head><body class="mmh-workspace-active"><section id="exchange" class="page active">'+marketMarkup+'<div class="ex-template-head">Legacy hero</div><div id="exCurrencyCardsV7" class="ex-currency-cards">Existing rates</div><div id="mmhExchangeV2StagingRoot" hidden>Existing V2</div><div class="panel exchange-converter-panel">Converter</div><div class="panel ex-rate-editor">Editor</div><section id="exAsiaSummaryV130">Asia</section><section id="exAsiaV10" hidden>Asia detail</section></section></body></html>');
   await sharedPage.addScriptTag({content:marketScript});
   await sharedPage.addScriptTag({content:'const MMH_CRYPTO_SHARED_SOURCE_V296="fixture-shared"; let mmhSharedMarketReaderV296=null; window.livePrices={BTC:{price:999,change:99},SOL:{price:888,change:99}};window.cryptoQuoteStatusV1={source:"Fallback feed",updatedAt:Date.now(),available:true};'});
   await sharedPage.addScriptTag({content:mountedMarket});
   const sharedRoot=sharedPage.locator('#exchange[data-market-v2-mounted=yes]');
   await sharedRoot.waitFor();
   await sharedRoot.locator('[data-mv2-section=crypto]').click();
   // Await the same single-flight request, including the rejected-source case.
   await sharedPage.evaluate(async()=>{await mmhSharedMarketReaderV296.refresh();dispatchEvent(new Event('mmhvault:market-updated'))});
   const btc=sharedRoot.locator('tr[data-crypto-code=BTC] td').first(),sol=sharedRoot.locator('tr[data-crypto-code=SOL] td').first();
   for(const language of ['en','zh','my']){
    const expected=await sharedPage.evaluate(language=>{
     document.documentElement.lang=language;localStorage.setItem('mmhvault_language_v3363',language);
     dispatchEvent(new Event('mmhvault:market-updated'));
     return new Intl.NumberFormat(language==='zh'?'zh-CN':language,{maximumSignificantDigits:10}).format(123.45)+' USDT';
    },language);
    if(valid)assert.equal(await btc.textContent(),expected,language+' native quote and unit');
    else assert.equal(await btc.textContent(),'—',language+' wrong source rejected');
    assert.equal(await sol.textContent(),'—',language+' legacy USD prices must not leak into shared Market');
   }
   assert.equal(await sharedPage.evaluate(()=>window.livePrices.BTC.price),999,'reference must not change legacy valuation');
   for(let i=0;i<3;i++){await sharedRoot.locator('[data-mv2-section=all]').click();await sharedRoot.locator('[data-mv2-section=crypto]').click();}
   await sharedPage.evaluate(async()=>{await mmhSharedMarketReaderV296.refresh()});
   assert.equal(referenceRequests,1,'repeated navigation must reuse shared read cooldown');
   const packet=await sharedPage.evaluate(()=>mmhSharedMarketReaderV296.getPacket());
   if(valid){assert.equal(packet.unit,'USDT');assert.equal(packet.source,'fixture-shared');assert.equal(packet.rows[1].priceChangePercent,0);assert.equal(packet.rows[0].quoteVolume,undefined);}
   else assert.equal(packet,null);
  }finally{await sharedPage.close()}
 }
 console.log('PASS: V2.0.96 mounted shared Market valid/wrong-source HTTP fixtures, no legacy USD leakage, one read per page cooldown');


// Pure actual lexical frontend validator/reader tests. No real network or credentials.
const currencySource=mountedMarket.slice(mountedMarket.indexOf('const SETLIVE_CURRENCY_CODES='),mountedMarket.indexOf('function currencyReferenceOwner(){'));
const currencyHelpers=new Function('aggregateTime','aggregateNumber',currencySource+';return {validateCurrencyReference,createCurrencyReferenceReader}')(
 v=>typeof v==='string'?Date.parse(v):NaN,v=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<1e15);
const currencyNow=Date.now(),currencyStamp=new Date(currencyNow-1000).toISOString();
const currencyPacket={version:1,source:'SetLive',referenceOnly:true,base:'MMK',asOf:currencyStamp,fetchedAt:currencyStamp,stale:false,quotes:{USD:{buy:100,sell:110,buyChange:0,recordedAt:currencyStamp,stale:false},XAU:{buy:10,sell:20,recordedAt:currencyStamp,stale:false}}};
const cv=currencyHelpers.validateCurrencyReference;
assert.equal(cv(currencyPacket,currencyNow).currencies.usd.buy,100);
assert.equal(cv(currencyPacket,currencyNow).currencies.usd.buyChange,0);
assert.equal(cv(currencyPacket,currencyNow).currencies.xau,undefined);
assert.equal(cv({...currencyPacket,base:'THB'},currencyNow),null);
assert.equal(cv({...currencyPacket,source:'wrong'},currencyNow),null);
assert.equal(cv({...currencyPacket,fetchedAt:new Date(currencyNow+1).toISOString()},currencyNow),null);
assert.equal(cv(currencyPacket,currencyNow+7200000).currencies.usd.stale,true);
let currencyOwner='fixture-a',currencyReads=0,resolveCurrency;
const cr=currencyHelpers.createCurrencyReferenceReader({enabled:true,owner:()=>currencyOwner,clock:()=>currencyNow,load:()=>{currencyReads++;return new Promise(resolve=>{resolveCurrency=resolve})}});
const pendingCurrency=cr.refresh();await Promise.resolve();assert.equal(cr.refresh(),pendingCurrency);assert.equal(currencyReads,1);
currencyOwner='fixture-b';assert.equal(cr.get(),null);resolveCurrency(currencyPacket);assert.equal(await pendingCurrency,false);assert.equal(cr.get(),null);
const newCurrency=cr.refresh();await Promise.resolve();resolveCurrency(currencyPacket);assert.equal(await newCurrency,true);assert.equal(cr.get().currencies.usd.buy,100);assert.equal(await cr.refresh(),false);
currencyOwner='';assert.equal(cr.get(),null);assert.equal(await cr.refresh(),false);
console.log('PASS: independent currency cache validation, single flight and identity switch (17 checks)');


 // Mounted currency-only fixture; aggregate flag stays off, provider never requested.
 const currencyPage=await context.newPage();
 try{
  await currencyPage.goto(origin+'/');
  await currencyPage.setContent('<!doctype html><html lang="en"><head>'+css+marketStyle+'</head><body class="mmh-workspace-active"><section id="exchange" class="page active">'+marketMarkup+'<div class="ex-template-head">Legacy hero</div><div id="exCurrencyCardsV7" class="ex-currency-cards">Existing rates</div><div id="mmhExchangeV2StagingRoot" hidden>Existing V2</div><div class="panel exchange-converter-panel">Converter</div><div class="panel ex-rate-editor">Editor</div><section id="exAsiaSummaryV130">Asia</section><section id="exAsiaV10" hidden>Asia detail</section></section></body></html>');
  await currencyPage.addScriptTag({content:marketScript});
  await currencyPage.evaluate(()=>{window.currentSessionUser={id:'fixture-currency'};localStorage.setItem('mmhvault_settings_display_v2_fixture-currency',JSON.stringify({currency:'MMK'}));window.goldMarketState={spotUSD:999,updatedAt:Date.now()-1000,source:'fixture-legacy-gold',stale:false}});
  const fixtureCurrency=mountedMarket.replace('const CURRENCY_REFERENCE_ENABLED=false;','const CURRENCY_REFERENCE_ENABLED=true;').replace('load:loadCurrencyReference,owner:currencyReferenceOwner','load:async()=>('+JSON.stringify(currencyPacket)+'),owner:currencyReferenceOwner').replace('function marketSnapshot(){','window.__fixtureCurrencyReader=currencyReferenceReader;\nfunction marketSnapshot(){');
  await currencyPage.addScriptTag({content:fixtureCurrency});
  const root=currencyPage.locator('#exchange[data-market-v2-mounted=yes]');await root.waitFor();
  await currencyPage.evaluate(async()=>{await window.__fixtureCurrencyReader.refresh();dispatchEvent(new Event('mmhvault:market-updated'))});
  for(const width of [390,1440])for(const light of [true,false])for(const lang of ['en','zh','my']){
   await currencyPage.setViewportSize({width,height:900});
   const fmt=await currencyPage.evaluate(([lang,light])=>{document.body.classList.toggle('light',light);document.documentElement.lang=lang;localStorage.setItem('mmhvault_language_v3363',lang);dispatchEvent(new Event('mmhvault:market-updated'));return new Intl.NumberFormat(lang==='zh'?'zh-CN':lang,{maximumSignificantDigits:10}).format(100)},[lang,light]);
   await root.locator('[data-mv2-section=currency]').click();
   assert.equal(await root.locator('.mv291-fx-board tr[data-fx-code=USD] td').first().textContent(),fmt);
   assert.equal(await root.locator('.mv291-fx-board tr[data-fx-code=THB] td').first().textContent(),'—');
   await root.locator('[data-mv2-section=gold]').click();
   assert.ok((await root.locator('.mv285-purity-table tbody td').allTextContents()).every(v=>v==='—'));
  }
  await currencyPage.evaluate(()=>{localStorage.setItem('mmhvault_settings_display_v2_fixture-currency',JSON.stringify({currency:'THB'}));dispatchEvent(new Event('mmhvault:market-updated'))});
  await root.locator('[data-mv2-section=currency]').click();
  assert.ok((await root.locator('.mv291-fx-board tbody td:not(:last-child)').allTextContents()).every(v=>v==='—'));
 }finally{await currencyPage.close()}
 console.log('PASS: mounted currency-only fixture, no aggregate activation or cross-base relabeling');

 // V2.0.104 mounted aggregate references: all traffic intercepted, synthetic quotes only.
 for(const valid of [true,false]){
  const aggregatePage=await context.newPage();
  let referenceRequests=0;
  try{
   const fixedNow=Date.now();await aggregatePage.clock.setFixedTime(new Date(fixedNow));
   const stamp=new Date(fixedNow-1000).toISOString();
   const quote=(unit,currency,values)=>({source:'SetLive',referenceOnly:true,unit,currency,recordedAt:stamp,stale:false,...values});
   const packet={version:1,source:valid?'SetLive':'wrong-source',referenceOnly:true,asOf:stamp,fetchedAt:stamp,stale:false,currencies:{usd:quote('unit','MMK',{buy:100,sell:110,buyChange:0,sellChange:-1})},gold:{'16peye':quote('kyattha','MMK',{buy:200,sell:210})},worldGold:quote('troy_ounce','USD',{rate:300}),fuel:{region:'yangon',quotes:{ron92:quote('litre','MMK',{rate:40}),'premium-diesel':quote('litre','MMK',{rate:50})}},edibleOil:null};
   await aggregatePage.route(origin+'/v1/market-reference',async route=>{
    referenceRequests++;
    assert.equal(route.request().method(),'GET');
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(packet)});
   });
   await aggregatePage.goto(origin+'/');
   await aggregatePage.setContent('<!doctype html><html lang="en"><head>'+css+marketStyle+'</head><body class="mmh-workspace-active"><section id="exchange" class="page active">'+marketMarkup+'<div class="ex-template-head">Legacy hero</div><div id="exCurrencyCardsV7" class="ex-currency-cards">Existing rates</div><div id="mmhExchangeV2StagingRoot" hidden>Existing V2</div><div class="panel exchange-converter-panel">Converter</div><div class="panel ex-rate-editor">Editor</div><section id="exAsiaSummaryV130">Asia</section><section id="exAsiaV10" hidden>Asia detail</section></section></body></html>');
   await aggregatePage.addScriptTag({content:marketScript});
   await aggregatePage.evaluate(()=>{window.currentSessionUser={id:'fixture-aggregate'};localStorage.setItem('mmhvault_settings_display_v2_fixture-aggregate',JSON.stringify({currency:'MMK'}));localStorage.removeItem('mmhvault_market_base_v276_fixture-aggregate');window.goldMarketState={spotUSD:999,updatedAt:Date.now()-1000,source:'fixture-legacy-gold',stale:false}});
   assert.equal(mountedMarket.split('const AGGREGATE_REFERENCE_ENABLED=false;').length,2);
   // Enable only inside this isolated fixture, with a handle to await the single-flight read.
   const fixtureMarket=mountedMarket.replace('const AGGREGATE_REFERENCE_ENABLED=false;','const AGGREGATE_REFERENCE_ENABLED=true;').replace('function marketSnapshot(){','window.__fixtureAggregateReader=aggregateReferenceReader;\nfunction marketSnapshot(){');
   await aggregatePage.addScriptTag({content:fixtureMarket});
   const root=aggregatePage.locator('#exchange[data-market-v2-mounted=yes]');
   await root.waitFor();
   await aggregatePage.evaluate(async()=>{await window.__fixtureAggregateReader.refresh();dispatchEvent(new Event('mmhvault:market-updated'))});
   for(const width of [390,1440])for(const light of [true,false])for(const lang of ['en','zh','my']){
    await aggregatePage.setViewportSize({width,height:900});
    const fmt=await aggregatePage.evaluate(([lang,light])=>{
     document.body.classList.toggle('light',light);document.documentElement.lang=lang;localStorage.setItem('mmhvault_language_v3363',lang);
     dispatchEvent(new Event('mmhvault:market-updated'));
     const f=new Intl.NumberFormat(lang==='zh'?'zh-CN':lang,{maximumSignificantDigits:10});return Object.fromEntries([0,-1,40,50,100,110,200,210,300,999].map(v=>[v,f.format(v)]));
    },[lang,light]);
    await root.locator('[data-mv2-section=currency]').click();
    const board=root.locator('.mv291-fx-board'),usd=board.locator('tr[data-fx-code=USD]');
    assert.equal(await board.getAttribute('data-fx-base'),'MMK');
    assert.deepEqual(await usd.locator('td:not(:last-child)').allTextContents(),valid?[fmt[100],fmt[110],fmt[0]+' / '+fmt[-1]]:['—','—','—']);
    assert.deepEqual(await board.locator('tr[data-fx-code=THB] td:not(:last-child)').allTextContents(),['—','—','—'],'missing direct price never fabricated');
    assert.equal(await board.locator('tbody tr').count(),8);
    await usd.locator('[data-fx-trend]').click();
    const dlg=root.locator('.mv275-history-dialog');await dlg.waitFor({state:'visible'});
    if(valid)assert.equal(await dlg.locator('.mv2100-fx-reference strong').textContent(),fmt[100]+' / '+fmt[110]+' MMK');
    else assert.equal(await dlg.locator('.mv2100-fx-reference').count(),0);
    assert.equal(await dlg.locator('.mv275-empty-chart svg, .mv275-empty-chart canvas').count(),0);
    await aggregatePage.keyboard.press('Escape');await dlg.waitFor({state:'hidden'});
    await root.locator('[data-mv2-section=gold]').click();
    const purity=root.locator('.mv285-purity-table tbody tr');
    if(valid){assert.equal(await purity.count(),1);assert.equal(await purity.first().locator('th').textContent(),'16peye');assert.deepEqual(await purity.first().locator('td').allTextContents(),[fmt[200],fmt[210]]);assert.deepEqual(await purity.first().locator('td[data-quote-status=available]').count(),2);assert.match(await purity.first().locator('td').first().getAttribute('title'),/SetLive/);}
    else{assert.equal(await purity.count(),4);assert.ok((await purity.locator('td').allTextContents()).every(v=>v==='—'));}
    assert.ok((await root.locator('[data-gold-quote=international] .mv2-value').textContent()).includes(valid?fmt[300]:fmt[999]));
    await root.locator('.mv284-gold-convert').click();
    const calc=root.locator('.mv286-gold-calc');
    await calc.locator('[data-gold-picker=type]').click();
    await calc.locator('[data-gold-option=world]').click();
    await calc.locator('button[data-gold-calc=weight]').click();
    await calc.locator('[data-gold-picker=unit]').click();
    await calc.locator('[data-gold-option=ounce]').click();
    await calc.locator('input[data-gold-calc=weight]').fill('1');
    assert.equal(await calc.locator('[data-gold-calc=result]').textContent(),(valid?fmt[300]:fmt[999])+' USD','calculator uses same quote as Gold overview');
    assert.equal(await calc.locator('[data-gold-calc=time]').getAttribute('datetime'),stamp);
    assert.ok((await calc.locator('[data-gold-calc=time]').textContent()).includes(valid?'SetLive':'fixture-legacy-gold'));
    await root.locator('.mv280-convert-head .mv285-gold-home').click();
    await root.locator('[data-mv2-section=oil]').click();
    const fuel=root.locator('.mv274-energy-group').first();
    assert.equal(await fuel.locator('.mv2-detail-row').count(),valid?4:3);
    if(valid){assert.equal(await root.locator('[data-energy-detail=premium-diesel] .mv2-value').textContent(),fmt[50]+' MMK/L');assert.equal(await fuel.locator('.mv2-detail-row').last().locator('span').last().textContent(),fmt[50]+' MMK/L');assert.match(await fuel.locator('.mv2-note').textContent(),/SetLive/);assert.match(await fuel.locator('.mv2-detail-row').last().getAttribute('aria-label'),/SetLive/);await root.locator('[data-energy-detail=premium-diesel]').click();await dlg.waitFor({state:'visible'});assert.equal(await dlg.locator('[data-energy-quote-status=available]').count(),1);assert.match(await dlg.locator('p').first().textContent(),/SetLive/);await aggregatePage.keyboard.press('Escape');await dlg.waitFor({state:'hidden'});}
    else assert.equal(await root.locator('[data-energy-detail=premium-diesel]').count(),0);
    assert.deepEqual(await root.locator('.mv274-energy-group').last().locator('.mv2-detail-row>span:last-child').allTextContents(),['—','—','—']);
    await root.locator('[data-mv2-section=all]').click();
    const overview=root.locator('.mv274-snapshot');
    assert.ok((await overview.textContent()).includes(valid?fmt[50]+' MMK/L':'—'));
    assert.equal(await overview.locator('article button').count(),0,'read-only snapshot');
    assert.equal(await aggregatePage.evaluate(()=>window.goldMarketState.spotUSD),999,'legacy source unchanged');
   }
   await aggregatePage.evaluate(()=>{localStorage.setItem('mmhvault_settings_display_v2_fixture-aggregate',JSON.stringify({currency:'THB'}));dispatchEvent(new Event('mmhvault:market-updated'))});
   await root.locator('[data-mv2-section=currency]').click();
   assert.equal(await root.locator('.mv291-fx-board').getAttribute('data-fx-base'),'THB');
   assert.ok((await root.locator('.mv291-fx-board tbody td:not(:last-child)').allTextContents()).every(v=>v==='—'),'do not relabel MMK quotes as THB');
   assert.equal(referenceRequests,1,'all modules and locales share one cache read within cooldown');
  }finally{await aggregatePage.close()}
 }
 console.log('PASS: V2.0.104 mounted aggregate valid/wrong-source fixtures across themes, widths and languages; no live API calls');

}finally{await browser.close()}

// Actual Chromium DOM QA with intercepted synthetic quote only. No real provider access.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium,webkit}=require('playwright');
const engine=process.env.MMH_SETTINGS_BROWSER||'chromium';
assert.ok(['chromium','webkit'].includes(engine));
const origin='https://mmh-landing-fixture.invalid',provider='https://api.gold-api.com/price/XAU';
const html=fs.readFileSync('index.html','utf8');
const mod=fs.readFileSync('landing-assets/public-gold-reuse-v2112.mjs','utf8');
const images={'/images/mmhvault-v2-auth-mark.webp':'image/webp','/images/mmhvault-personal-v2-icon-180.png':'image/png','/favicon.png':'image/png','/mmh-manifest-v2.webmanifest':'application/manifest+json'};
const key='mmhvault_xau_usd_spot_v1';
let cases=0;
(async()=>{
 const browser=await (engine==='webkit'?webkit:chromium).launch({headless:true});
 try{
 for(const width of [320,390,768,1440]){
  const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
  let calls=0;
  try{
   await context.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin===origin&&u.pathname==='/')return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
    if(u.origin===origin&&u.pathname==='/landing-assets/public-gold-reuse-v2112.mjs')return route.fulfill({contentType:'text/javascript',body:mod});
    if(u.origin===origin&&images[u.pathname]&&fs.existsSync(u.pathname.slice(1)))return route.fulfill({contentType:images[u.pathname],body:fs.readFileSync(u.pathname.slice(1))});
    if(u.href===provider){calls++;return route.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({symbol:'XAU',currency:'USD',price:2000,updatedAt:new Date(Date.now()-5000).toISOString()})});}
    if(u.href==='https://static.cloudflareinsights.com/beacon.min.js')return route.fulfill({contentType:'application/javascript',body:''});
    return route.abort();
   });
   const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(origin+'/',{waitUntil:'load'});
   await page.locator('#landing-market-gold').scrollIntoViewIfNeeded();
   await page.waitForFunction(()=>document.querySelector('[data-lm-quote="XAU"]').textContent.includes('USD'));
   assert.equal(calls,1);
   for(const lang of ['en','zh','my']){
    await page.locator('#langToggle').click();await page.locator('[data-lang-choice="'+lang+'"]').click();
    for(const theme of ['light','dark']){
     await page.locator('#themeToggle').click();await page.locator('[data-theme-choice="'+theme+'"]').click();
     assert.equal(await page.locator('html').getAttribute('lang'),lang==='zh'?'zh-CN':lang);
     assert.equal(await page.locator('html').getAttribute('data-theme'),theme);
     const market=await page.locator('#landing-market').evaluate(el=>{
      const loc=document.documentElement.lang;
      const fmt=n=>new Intl.NumberFormat(loc,{minimumFractionDigits:2,maximumFractionDigits:2}).format(n)+' USD';
      const price=el.querySelector('[data-lm-quote="XAU"]').textContent;
      const weights=[...el.querySelectorAll('[data-lm-weight]')].map(n=>n.textContent);
      return {priceOk:price===fmt(2000),weightsOk:JSON.stringify(weights)===JSON.stringify([2000/31.1034768,2000,2000*16.329325/31.1034768].map(fmt)),otherEmpty:[...el.querySelectorAll('[data-lm-quote]:not([data-lm-quote="XAU"])')].every(n=>n.textContent==='—'),status:el.querySelector('[data-lm-gold-status]').textContent,overflow:document.documentElement.scrollWidth-innerWidth,cards:[...el.querySelectorAll('.lm-card')].every(n=>n.getBoundingClientRect().width<=innerWidth)};
     });
     assert.ok(market.priceOk&&market.weightsOk&&market.otherEmpty&&market.cards,JSON.stringify(market));
     assert.ok(market.overflow<=2,JSON.stringify({width,lang,theme,market}));
     assert.ok(market.status.startsWith({en:'Public reference',zh:'公开参考报价',my:'အများသုံး'}[lang]));
     assert.equal(calls,1,'language/theme must not refetch');cases++;
    }
   }
   assert.deepEqual(errors,[]);
  }finally{await context.close()}
 }
 // Separate fresh contexts: cached quote suppresses network; invalid/expired
 // response stays unavailable; failed fetch does not expose a fake price.
 for(const mode of ['cache','expired','error']){
  const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
  let calls=0;
  try{
   if(mode==='cache')await context.addInitScript(k=>localStorage.setItem(k,JSON.stringify({price:2000,updatedAt:new Date(Date.now()-5000).toISOString()})),key);
   await context.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin===origin&&u.pathname==='/')return route.fulfill({contentType:'text/html',body:html});
    if(u.origin===origin&&u.pathname==='/landing-assets/public-gold-reuse-v2112.mjs')return route.fulfill({contentType:'text/javascript',body:mod});
    if(u.href===provider){calls++;return route.fulfill({status:mode==='error'?503:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({symbol:'XAU',currency:'USD',price:2000,updatedAt:new Date(Date.now()-3600000).toISOString()})});}
    return route.abort();
   });
   const page=await context.newPage();await page.goto(origin+'/',{waitUntil:'load'});await page.locator('#landing-market-gold').scrollIntoViewIfNeeded();
   if(mode==='cache'){await page.waitForFunction(()=>document.querySelector('[data-lm-gold-status]').textContent.startsWith('Saved reference'));assert.equal(calls,0);assert.ok((await page.locator('[data-lm-quote="XAU"]').textContent()).includes('USD'));}
   else{await page.waitForFunction(()=>document.querySelector('[data-lm-gold-status]').textContent.startsWith('Quote unavailable'));await page.waitForTimeout(300);assert.equal(calls,1);assert.equal(await page.locator('[data-lm-quote="XAU"]').textContent(),'—');}
   cases++;
  }finally{await context.close()}
 }
 console.log(JSON.stringify({cases,engine,scope:'actual browser DOM; all external requests intercepted/blocked; synthetic quotes only'}));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

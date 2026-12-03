/* V2.0.112 UI-only Landing contact candidate. Browser fixture serves only local public HTML and assets.
 * No auth requests, provider calls, external social navigation, or deployment.
 * Owner-approved exact-branch isolated gate. --static-only needs no browser.
 */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const base='b177b6f94fb39d11a365543d25f352af4715a81a';
const origin='https://mmh-landing-v2112-ui.invalid';
const html=fs.readFileSync('index.html','utf8');
const baseline=execFileSync('git',['show',base+':index.html'],{encoding:'utf8'});
const script=s=>s.match(/<script id="landing-v2-interactions">([\s\S]*?)<\/script>/)[1];
const dict=s=>JSON.parse(script(s).match(/const strings=(\{.*?\});const root=/)[1]);
const keys=['marketK','marketT','marketP','marketFx','marketCrypto','marketGold','marketUnavailable','contactNav','contactSoon','contactEmail','contactEmailPending','contactFollow','marketAsset','marketQuote','marketChange','marketSpot','marketReferenceNote','marketNav'];
for(const k of keys)assert.equal(dict(html)[k].length,3);
for(const [k,v] of Object.entries(dict(baseline)))assert.deepEqual(dict(html)[k],v,'existing translation '+k);
const preservedHead=s=>s.match(/<head>[\s\S]*?<\/head>/)[0].replace(/<style id="landing-(?:market|contact)-v2110-style">[\s\S]*?<\/style>\n/g,'');
assert.deepEqual(preservedHead(html),preservedHead(baseline),'existing SEO/auth/PWA head unchanged');
assert.equal((html.match(/data-contact-placement=/g)||[]).length,1);assert.ok(!html.includes('class="lc-top"'));assert.ok(/<nav id="primaryNav"[^>]*>[\s\S]*?<a class="lc-contact-link" href="#landing-contact"/.test(html));
assert.equal((html.match(/class="lc-chip lc-(?:tiktok|telegram)" type="button" disabled/g)||[]).length,2);
assert.ok(!html.includes('data-v2-i="marketEnergy"'));assert.ok(!/\bMMK\b/i.test(html),'No MMK on public Landing including Hero');assert.ok(/<nav id="primaryNav"[^>]*>[\s\S]*?<a href="#landing-market" class="lm-nav-link"/.test(html),'Market main navigation link');
assert.ok(!/href="(?:mailto:|https?:\/\/(?:t\.me|(?:www\.)?tiktok\.com))/i.test(html));
assert.equal((html.match(/data-v2-i="marketUnavailable"/g)||[]).length,1);
assert.ok(!/public-market-v2112|raw\.githubusercontent\.com|\/v1\/public-market-reference/.test(html),'no live reference client');
const market=s=>s.match(/<section class="wrap section" id="landing-market"[\s\S]*?<\/section>/)[0];
const strip=s=>s.replace(market(s),'').replace(/<style id="landing-market-v2110-style">[\s\S]*?<\/style>/,'');
assert.equal(strip(html),strip(baseline),'only Market section and local CSS change');
if(process.argv.includes('--static-only')){console.log('PASS: Landing V2 static metadata, translations, inert contact controls, no Energy or external contact targets');process.exit(0)}
const {chromium,webkit}=require('playwright');
const images={'/images/mmhvault-v2-auth-mark.webp':'image/webp','/images/mmhvault-personal-v2-icon-180.png':'image/png','/favicon.png':'image/png','/mmh-manifest-v2.webmanifest':'application/manifest+json'};
const engine=process.env.MMH_SETTINGS_BROWSER||'chromium';
assert(['chromium','webkit'].includes(engine));
(async()=>{
 const browser=await (engine==='webkit'?webkit:chromium).launch({headless:true});
 try{
  for(const width of [320,390,440,768,1024,1100,1200,1440,1920]){
   const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
   const errors=[],unexpected=[];
   try{
    await context.route('**/*',async route=>{
     const u=new URL(route.request().url());
     if(u.origin===origin&&u.pathname==='/')return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:html});
     if(u.origin===origin&&images[u.pathname])return route.fulfill({status:200,contentType:images[u.pathname],body:fs.readFileSync(u.pathname.slice(1))});
     if(u.href==='https://static.cloudflareinsights.com/beacon.min.js')return route.fulfill({status:200,contentType:'application/javascript',body:''});
     unexpected.push(u.href);return route.abort();
    });
    const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(origin+'/',{waitUntil:'load'});
    assert.equal(await page.locator('h1').count(),1);
    assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'),'https://mmhvault.com/');
    assert.ok(await page.locator('a[href="/login.html"]').count()>0);
    assert.ok(await page.locator('a[href="/register/"]').count()>0);
    await page.locator('img.mmh-brand-image').first().evaluate(img=>img.decode());
    for(const lang of ['en','zh','my']){
     await page.locator('#langToggle').click();await page.locator('[data-lang-choice="'+lang+'"]').click();
     for(const theme of ['light','dark']){
      await page.locator('#themeToggle').click();await page.locator('[data-theme-choice="'+theme+'"]').click();
      assert.equal(await page.locator('html').getAttribute('data-theme'),theme);
      assert.equal(await page.locator('html').getAttribute('lang'),lang==='zh'?'zh-CN':lang);
      assert.equal(await page.locator('#landing-market .lm-card').count(),3);assert.equal(await page.locator('#landing-market .lm-availability').count(),1);assert.equal(await page.locator('#landing-market [data-v2-i="marketUnavailable"]').count(),1);assert.equal(await page.locator('#landing-market .lm-card-note').count(),0);
      assert.equal(await page.locator('.lc-chip:disabled').count(),2);assert.equal(await page.locator('.lc-top').count(),0);assert.equal(await page.locator('#primaryNav .lc-contact-link').count(),1);assert.equal(await page.locator('#landing-market-fx tbody tr').count(),7);assert.equal(await page.locator('#primaryNav .lm-nav-link').count(),1);assert.ok(!/\bMMK\b/i.test(await page.locator('body').innerText()));assert.equal(await page.locator('#landing-market-crypto tbody tr').count(),6);assert.equal(await page.locator('[data-lm-quote]').count(),14);assert.ok(await page.locator('[data-lm-quote],[data-lm-weight]').evaluateAll(ns=>ns.every(n=>n.textContent==='—')));
      assert.equal(await page.locator('#landing-contact .lc-mail small').first().textContent(),'contact@mmhvault.com');
      for(const k of keys)assert.equal(await page.locator('[data-v2-i="'+k+'"]').first().textContent(),dict(html)[k][['en','zh','my'].indexOf(lang)]);
      const m=await page.evaluate(()=>{
       const nodes=[...document.querySelectorAll('.lc-footer-contact,.lc-footer-contact button,.lm-availability,.lm-card,.lm-table,.lm-gold-price')];if(innerWidth>1100)nodes.push(...document.querySelectorAll('#primaryNav>a,.topbar-end,.header-inner>.brand'));
       const offenders=[...document.querySelectorAll('body *')].filter(n=>{const r=n.getBoundingClientRect();return r.width>0&&(r.right>innerWidth+1||r.left<-1)}).map(n=>({tag:n.tagName,id:n.id,cls:String(n.className?.baseVal??n.className).slice(0,100),right:Math.round(n.getBoundingClientRect().right),left:Math.round(n.getBoundingClientRect().left)})).slice(0,20);
       const pseudo=[...document.querySelectorAll('#landing-hero .showcase-stage,#landing-hero .hero-visual,body')].map(n=>{const p=getComputedStyle(n,'::before');return {cls:String(n.className),transform:p.transform,inset:p.inset,width:p.width,height:p.height}});
       const innerOverflow=[...document.querySelectorAll('body *')].filter(n=>n.clientWidth>0&&n.scrollWidth>n.clientWidth+2&&getComputedStyle(n).overflowX==='visible').map(n=>({tag:n.tagName,cls:String(n.className?.baseVal??n.className).slice(0,100),delta:n.scrollWidth-n.clientWidth})).slice(0,20);
       return {offenders,pseudo,innerOverflow,overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,clipped:nodes.filter(n=>{const r=n.getBoundingClientRect();return r.width<=0||r.left<-1||r.right>innerWidth+1||n.scrollWidth>n.clientWidth+2}).map(n=>n.className),columns:getComputedStyle(document.querySelector('.lm-grid')).gridTemplateColumns.split(' ').length};
      });
      assert.deepEqual(m.clipped,[],JSON.stringify({width,lang,theme,m}));assert.ok(m.overflow<=1,JSON.stringify({width,lang,theme,m}));assert.equal(m.columns,width<=680?1:width<=1000?2:3);
      if(lang==='en'&&(width===390||width===1440)){fs.mkdirSync('landing-qa-screenshots',{recursive:true});await page.screenshot({path:'landing-qa-screenshots/v2112-ui-'+engine+'-'+width+'-'+theme+'.png',fullPage:true,animations:'disabled'})}
     }
    }
    const menu=page.locator('#menuToggle');
    if(await menu.isVisible()){await menu.click();assert.equal(await menu.getAttribute('aria-expanded'),'true');await page.keyboard.press('Escape');assert.equal(await menu.getAttribute('aria-expanded'),'false')}
    if(await menu.isVisible())await menu.click();await page.locator('#primaryNav .lm-nav-link').click();if(await menu.isVisible())assert.equal(await menu.getAttribute('aria-expanded'),'false');assert.equal(new URL(page.url()).hash,'#landing-market');assert.ok(await page.locator('#landing-market-title').evaluate(e=>{const r=e.getBoundingClientRect();return r.top>=document.querySelector('.site-header').getBoundingClientRect().bottom-2&&r.top<innerHeight&&r.bottom>0}),'Market anchor title below sticky header');
    if(await menu.isVisible())await menu.click();await page.locator('#primaryNav .lc-contact-link').click();if(await menu.isVisible())assert.equal(await menu.getAttribute('aria-expanded'),'false');assert.equal(new URL(page.url()).hash,'#landing-contact');
    assert.ok(await page.locator('#landing-contact').isVisible());assert.ok(await page.locator('#landing-contact').evaluate(e=>{const r=e.getBoundingClientRect();return r.top<innerHeight&&r.bottom>0}),'contact anchor must reach visible footer');
    assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
    console.log('PASS '+engine+' '+width+' three languages, both themes, contact anchor, inert social templates, market cards, navigation, no overflow or external requests');
   }finally{await context.close()}
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

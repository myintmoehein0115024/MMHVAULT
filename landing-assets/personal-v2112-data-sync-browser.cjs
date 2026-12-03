/* V2.0.112 data reconciliation: synthetic QA page only, never modify the shipped homepage. Browser fixture serves only local public HTML and assets.
 * No auth requests, provider calls, external social navigation, or deployment.
 * Owner-approved exact-branch isolated gate. --static-only needs no browser.
 */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const base='8f4b2a2cf926a5a930a99e660149980b94af4f6c';
const origin='https://mmh-landing-v2112.invalid';
const shipped=fs.readFileSync('index.html','utf8');
const baseline=execFileSync('git',['show',base+':index.html'],{encoding:'utf8'});
assert.equal(shipped,baseline,'Released homepage must remain byte-identical');
const edits=[["<h3 data-v2-i=\"marketFx\">Exchange rates</h3></div><table","<h3 data-v2-i=\"marketFx\">Exchange rates</h3></div><p class=\"lm-foot\" data-lm-source>No verified quote available</p><table"],["<h3 data-v2-i=\"marketGold\">Gold prices</h3></div><div class=\"lm-gold-price\">","<h3 data-v2-i=\"marketGold\">Gold prices</h3></div><p class=\"lm-foot\" data-lm-source>No verified quote available</p><div class=\"lm-gold-price\">"],["</dl></article></div><p class=\"lm-foot\" data-v2-i=\"marketReferenceNote\">","</dl><p class=\"lm-foot\" data-lm-weight-note>Calculated from international spot</p></article></div><p class=\"lm-foot\" data-v2-i=\"marketReferenceNote\">"],["</body>","<script type=\"module\" src=\"/landing-assets/public-market-v2112-client.mjs\"></script></body>"]];
let html=shipped;
for(const [before,after] of edits){assert.equal(html.split(before).length,2);html=html.replace(before,after)}
let restored=html;
for(const [before,after] of edits.slice().reverse()){assert.equal(restored.split(after).length,2);restored=restored.replace(after,before)}
assert.equal(restored,shipped,'Fixture-only transformation must be reversible');
assert.equal((html.match(/class="lm-availability"/g)||[]).length,1);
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
assert.equal((html.match(/data-lm-source>/g)||[]).length,2);assert.ok(html.includes('src="/landing-assets/public-market-v2112-client.mjs"'));
if(process.argv.includes('--static-only')){console.log('PASS: Landing V2 static metadata, translations, inert contact controls, no Energy or external contact targets');process.exit(0)}
const {chromium,webkit}=require('playwright');
const images={'/images/mmhvault-v2-auth-mark.webp':'image/webp','/images/mmhvault-personal-v2-icon-180.png':'image/png','/favicon.png':'image/png','/mmh-manifest-v2.webmanifest':'application/manifest+json'};
const engine=process.env.MMH_SETTINGS_BROWSER||'chromium';
assert.ok(!process.env.MMH_ECB_REVIEW_FILE,'real-data artifacts disabled');
assert(['chromium','webkit'].includes(engine));
(async()=>{
 const browser=await (engine==='webkit'?webkit:chromium).launch({headless:true});
 try{
  for(const width of [390,1440]){
   const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
   const errors=[],unexpected=[];let hits=0,staticHits=0,mode='valid';
   try{
    await context.route('**/*',async route=>{
     const u=new URL(route.request().url());
     if(u.origin===origin&&u.pathname==='/')return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:html});
     if(u.origin===origin&&['/landing-assets/public-market-v2112-client.mjs','/landing-assets/public-market-v2112.mjs','/landing-assets/public-market-v2112-static-fx.mjs','/landing-assets/public-market-v2112-shared-reader.mjs','/landing-assets/public-market-v2112-reference-panel.mjs'].includes(u.pathname))return route.fulfill({status:200,contentType:'application/javascript',body:fs.readFileSync(u.pathname.slice(1))});
     if(u.origin===origin&&u.pathname==='/v1/public-market-reference'&&!u.search){hits++;assert.equal(route.request().method(),'GET');assert.ok(!route.request().headers().cookie&&!route.request().headers().authorization);const now=Date.now(),date=new Date(now).toISOString().slice(0,10);if(['offline','fallback','fallback-stale','fallback-invalid'].includes(mode))return route.fulfill({status:503,body:''});const snapshot={version:1,fetchedAt:now,fx:{source:'ECB statistics (calculated USD cross-rates)',date,base:'USD',quotes:{THB:30,CNY:7,SGD:1.3,JPY:150,MYR:4,EUR:.9,GBP:.8}},gold:{source:'Gold API',symbol:'XAU',unit:'USD/troy oz',at:now-(mode==='stale'?900001:1000),price:2000}};if(mode==='invalid')snapshot.memberId='fixture-forbidden';return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(snapshot)});}
     if(u.origin===origin&&u.pathname==='/landing-assets/public-market-reference.json'&&!u.search){
      staticHits++;assert.equal(route.request().method(),'GET');assert.ok(!route.request().headers().cookie&&!route.request().headers().authorization);
      if(!['fallback','fallback-stale','fallback-invalid'].includes(mode))return route.fulfill({status:404,body:''});
      const now=Date.now(),date=new Date(now-(mode==='fallback-stale'?5*86400000:0)).toISOString().slice(0,10);
      const file={version:1,fetchedAt:now,fx:{source:'ECB statistics (calculated USD cross-rates)',date,base:'USD',quotes:{THB:31,CNY:7,SGD:1.3,JPY:150,MYR:4,EUR:.9,GBP:.8}},gold:null};
      if(mode==='fallback-invalid')file.fx.quotes.MMK=9999;
      return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(file)});
     }
     if(u.origin===origin&&images[u.pathname])return route.fulfill({status:200,contentType:images[u.pathname],body:fs.readFileSync(u.pathname.slice(1))});
     if(u.href==='https://static.cloudflareinsights.com/beacon.min.js')return route.fulfill({status:200,contentType:'application/javascript',body:''});
     unexpected.push(u.href);return route.abort();
    });
    const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(origin+'/',{waitUntil:'load'});
    await page.waitForFunction(()=>document.querySelector('[data-lm-quote="THB"]').textContent!=='—');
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
      assert.equal(await page.locator('#landing-market .lm-card').count(),3);assert.equal(await page.locator('#landing-market .lm-availability').count(),1);assert.equal(await page.locator('#landing-market .lm-card-note').count(),0);
      assert.equal(await page.locator('.lc-chip:disabled').count(),2);assert.equal(await page.locator('.lc-top').count(),0);assert.equal(await page.locator('#primaryNav .lc-contact-link').count(),1);assert.equal(await page.locator('#landing-market-fx tbody tr').count(),7);assert.equal(await page.locator('#primaryNav .lm-nav-link').count(),1);assert.ok(!/\bMMK\b/i.test(await page.locator('body').innerText()));assert.equal(await page.locator('#landing-market-crypto tbody tr').count(),6);assert.equal(await page.locator('[data-lm-quote]').count(),14);assert.ok(await page.locator('#landing-market-fx [data-lm-quote],#landing-market-gold [data-lm-quote],#landing-market-gold [data-lm-weight]').evaluateAll(ns=>ns.every(n=>n.textContent!=='—')));assert.ok(await page.locator('#landing-market-crypto [data-lm-quote]').evaluateAll(ns=>ns.every(n=>n.textContent==='—')));assert.ok((await page.locator('#landing-market-fx [data-lm-source]').textContent()).includes('ECB'));assert.ok((await page.locator('#landing-market-gold [data-lm-source]').textContent()).includes('Gold API'));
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
      if(lang==='en'&&(width===390||width===1440)){fs.mkdirSync('landing-qa-screenshots',{recursive:true});await page.screenshot({path:'landing-qa-screenshots/v2112-'+engine+'-'+width+'-'+theme+'.png',fullPage:true,animations:'disabled'})}
     }
    }
    const menu=page.locator('#menuToggle');
    if(await menu.isVisible()){await menu.click();assert.equal(await menu.getAttribute('aria-expanded'),'true');await page.keyboard.press('Escape');assert.equal(await menu.getAttribute('aria-expanded'),'false')}
    if(await menu.isVisible())await menu.click();await page.locator('#primaryNav .lm-nav-link').click();if(await menu.isVisible())assert.equal(await menu.getAttribute('aria-expanded'),'false');assert.equal(new URL(page.url()).hash,'#landing-market');assert.ok(await page.locator('#landing-market-title').evaluate(e=>{const r=e.getBoundingClientRect();return r.top>=document.querySelector('.site-header').getBoundingClientRect().bottom-2&&r.top<innerHeight&&r.bottom>0}),'Market anchor title below sticky header');
    if(await menu.isVisible())await menu.click();await page.locator('#primaryNav .lc-contact-link').click();if(await menu.isVisible())assert.equal(await menu.getAttribute('aria-expanded'),'false');assert.equal(new URL(page.url()).hash,'#landing-contact');
    assert.ok(await page.locator('#landing-contact').isVisible());assert.ok(await page.locator('#landing-contact').evaluate(e=>{const r=e.getBoundingClientRect();return r.top<innerHeight&&r.bottom>0}),'contact anchor must reach visible footer');
    assert.equal(hits,1,'no polling on theme/language/navigation');assert.equal(staticHits,0,'no fallback when primary FX valid');
    if(width===390){for(const state of ['stale','invalid','offline']){mode=state;await page.reload({waitUntil:'load'});await page.waitForFunction(()=>!document.querySelector('#landing-market-gold [data-lm-source]').textContent.includes('Loading')&&document.querySelector('#landing-market-gold [data-lm-source]').textContent.includes('မရရှိ'));assert.ok(await page.locator('#landing-market-gold [data-lm-quote],#landing-market-gold [data-lm-weight]').evaluateAll(ns=>ns.every(n=>n.textContent==='—')));if(state==='stale')assert.notEqual(await page.locator('[data-lm-quote="THB"]').textContent(),'—');else assert.equal(await page.locator('[data-lm-quote="THB"]').textContent(),'—');}assert.equal(hits,4);assert.equal(staticHits,2);
     for(const state of ['fallback','fallback-stale','fallback-invalid']){mode=state;await page.reload({waitUntil:'load'});await page.waitForFunction(()=>document.querySelector('#landing-market-gold [data-lm-source]').textContent.includes('မရရှိ'));assert.ok(await page.locator('#landing-market-gold [data-lm-quote],#landing-market-gold [data-lm-weight]').evaluateAll(ns=>ns.every(n=>n.textContent==='—')));if(state==='fallback'){assert.notEqual(await page.locator('[data-lm-quote="THB"]').textContent(),'—');assert.ok((await page.locator('#landing-market-fx [data-lm-source]').textContent()).includes('ECB'));}else assert.equal(await page.locator('[data-lm-quote="THB"]').textContent(),'—');}assert.equal(hits,7);assert.equal(staticHits,5);}

    if(width===390||width===1440){
     // Isolated Market panel replay from the same synthetic snapshot as Landing.
     // Do not load app.html or member/account data. The panel cannot request anything.
     mode='valid';await page.reload({waitUntil:'load'});
     await page.waitForFunction(()=>document.querySelector('[data-lm-quote="THB"]').textContent!=='—');
     const beforePanel=hits,staticBeforePanel=staticHits;
     await page.evaluate(async()=>{
      const {mountReferencePanel}=await import('/landing-assets/public-market-v2112-reference-panel.mjs');
      const now=Date.now(),date=new Date(now).toISOString().slice(0,10);
      let t=now;const snap={version:1,fetchedAt:now,fx:{source:'ECB statistics (calculated USD cross-rates)',date,base:'USD',quotes:{THB:30,CNY:7,SGD:1.3,JPY:150,MYR:4,EUR:.9,GBP:.8}},gold:null};
      const host=document.createElement('section');host.id='mmh-reference-preview';host.style.cssText='width:100%;max-width:560px;margin:16px auto;padding:12px;box-sizing:border-box;border:1px solid currentColor;border-radius:12px;overflow-wrap:anywhere';document.body.append(host);
      const css=document.createElement('style');css.textContent='#mmh-reference-preview header{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between}#mmh-reference-preview h2{font-size:1rem;margin:0}#mmh-reference-preview label{display:flex;gap:6px;align-items:center;flex-wrap:wrap}#mmh-reference-preview p{font-size:.75rem}#mmh-reference-preview table{width:100%;table-layout:fixed}#mmh-reference-preview th{text-align:left}#mmh-reference-preview td{text-align:right;font-variant-numeric:tabular-nums}';document.head.append(css);
      window.__mmhReferenceFixture=mountReferencePanel(host,{read:()=>snap,clock:()=>t});
      window.__mmhExpireReference=()=>{t=now+5*86400000;window.__mmhReferenceFixture.render()};
     });
     for(const lang of ['en','zh','my']){
      await page.locator('#langToggle').click();await page.locator('[data-lang-choice="'+lang+'"]').click();await page.evaluate(lang=>window.__mmhReferenceFixture.setLanguage(lang),lang);
      for(const theme of ['light','dark']){
       await page.locator('#themeToggle').click();await page.locator('[data-theme-choice="'+theme+'"]').click();
       const host=page.locator('#mmh-reference-preview');await host.locator('select').selectOption('USD');
       for(const code of ['THB','CNY','SGD','JPY','MYR','EUR','GBP'])assert.equal(await host.locator('[data-reference-code="'+code+'"]').textContent(),await page.locator('#landing-market-fx [data-lm-quote="'+code+'"]').textContent());
       await host.locator('select').selectOption('THB');assert.equal(await host.locator('tbody tr').count(),7);
       assert.equal(await host.locator('[data-reference-code="CNY"]').textContent(),await page.evaluate(lang=>new Intl.NumberFormat(lang==='zh'?'zh-CN':lang,{minimumFractionDigits:4,maximumFractionDigits:4}).format(7/30),lang));
       assert.ok((await host.innerText()).includes('ECB'));assert.ok(await host.evaluate(n=>n.scrollWidth<=n.clientWidth+2&&n.getBoundingClientRect().right<=innerWidth+1));
       if(lang==='en'){fs.mkdirSync('landing-qa-screenshots',{recursive:true});await host.screenshot({path:'landing-qa-screenshots/v2112-reference-preview-'+engine+'-'+width+'-'+theme+'.png',animations:'disabled'})}
      }
     }
     await page.evaluate(()=>window.__mmhExpireReference());assert.ok(await page.locator('#mmh-reference-preview [data-reference-code]').evaluateAll(ns=>ns.every(n=>n.textContent==='—')));
     assert.equal(hits,beforePanel);assert.equal(staticHits,staticBeforePanel);
     console.log('PASS isolated Market reference panel '+engine+' '+width+' three languages, both themes, Landing quote parity, selected base, stale hidden, no extra requests');
    }
    assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
    console.log('PASS '+engine+' '+width+' three languages, both themes, contact anchor, inert social templates, market cards, navigation, no overflow or external requests');
   }finally{await context.close()}
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

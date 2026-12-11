// Isolated browser QA. Every request is fulfilled by fixture or blocked.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const {chromium,webkit}=require('playwright');
const engine=process.env.MMH_SETTINGS_BROWSER||'chromium';
assert.ok(['chromium','webkit'].includes(engine));
const origin='https://mmh-reference-fixture.invalid';
const fxCodes=['THB','CNY','SGD','JPY','MYR','EUR','GBP'];
const codes=[...fxCodes,'BTC','ETH','XAU'];
const fxURL='https://api.frankfurter.dev/v2/rates?base=USD&quotes='+fxCodes.join(',');
const goldOrigin='https://api.gold-api.com/price/';
const html=fs.readFileSync('index.html','utf8');
const modules=['public-gold-reuse-v2112.mjs','public-fx-crypto-reference-v2112.mjs'];
const values={BTC:100,ETH:200,XAU:2000};
const goldKey='mmhvault_xau_usd_spot_v1';
const fxKey='mmhvault.landing.public.reference.v2112.fx',coinKey='mmhvault.landing.public.reference.v2112.crypto';
const images={'/images/mmhvault-v2-auth-mark.webp':'image/webp','/images/mmhvault-personal-v2-icon-180.png':'image/png','/favicon.png':'image/png','/mmh-manifest-v2.webmanifest':'application/manifest+json'};
let cases=0;
(async()=>{
 const browser=await (engine==='webkit'?webkit:chromium).launch({headless:true});
 try{
 for(const [width,mode] of [[320,'valid'],[390,'valid'],[768,'valid'],[1024,'valid'],[1440,'valid'],[390,'cache'],[390,'expired'],[390,'partial'],[390,'failure']]){
  const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
  const calls={fx:0,BTC:0,ETH:0,XAU:0},errors=[];
  const day=new Date(Date.now()-86400000).toISOString().slice(0,10),stamp=new Date(Date.now()-5000).toISOString();
  const rows=fxCodes.map((quote,i)=>({base:'USD',quote,date:day,rate:1.234+i}));
  const packet=c=>({symbol:c,currency:'USD',price:values[c],updatedAt:stamp});
  try{
   if(mode==='cache')await context.addInitScript(({goldKey,fxKey,coinKey,rows,stamp,values})=>{
    localStorage.setItem(goldKey,JSON.stringify({price:values.XAU,updatedAt:stamp}));
    sessionStorage.setItem(fxKey,JSON.stringify({fetchedAt:Date.now()-1000,raw:rows}));
    sessionStorage.setItem(coinKey,JSON.stringify({fetchedAt:Date.now()-1000,raw:Object.fromEntries(['BTC','ETH'].map(c=>[c,{symbol:c,currency:'USD',price:values[c],updatedAt:stamp}]))}));
   },{goldKey,fxKey,coinKey,rows,stamp,values});
   await context.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin===origin&&u.pathname==='/')return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
    const mod=modules.find(m=>u.origin===origin&&u.pathname==='/landing-assets/'+m);
    if(mod)return route.fulfill({contentType:'text/javascript',body:fs.readFileSync('landing-assets/'+mod,'utf8')});
    if(u.origin===origin&&images[u.pathname]&&fs.existsSync(u.pathname.slice(1)))return route.fulfill({contentType:images[u.pathname],body:fs.readFileSync(u.pathname.slice(1))});
    const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(body)});
    if(u.href===fxURL){calls.fx++;if(mode==='failure')return json({},503);return json(mode==='expired'?rows.map(r=>({...r,date:'2000-01-01'})):mode==='partial'?rows.slice(0,1):rows);}
    const c=['BTC','ETH','XAU'].find(c=>u.href===goldOrigin+c);
    if(c){calls[c]++;if(mode==='failure'||(mode==='partial'&&c==='ETH'))return json({},503);return json(mode==='expired'?{...packet(c),updatedAt:'2000-01-01T00:00:00Z'}:packet(c));}
    if(u.href==='https://static.cloudflareinsights.com/beacon.min.js')return route.fulfill({contentType:'application/javascript',body:''});
    return route.abort();
   });
   const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(origin+'/',{waitUntil:'load'});
   for(const kind of ['fx','crypto','gold']){
    await page.locator('#landing-market-'+kind).scrollIntoViewIfNeeded();
    if(mode!=='cache'){
     const names=kind==='fx'?['fx']:kind==='crypto'?['BTC','ETH']:['XAU'];
     for(let i=0;i<100&&!names.every(n=>calls[n]===1);i++)await page.waitForTimeout(50);
     assert.ok(names.every(n=>calls[n]===1),JSON.stringify({kind,mode,calls}));
    }
    const sel=kind==='gold'?'[data-lm-gold-status]':'[data-lm-reference-status]';
    await page.waitForFunction(({kind,sel,mode})=>{const t=document.querySelector('#landing-market-'+kind+' '+sel)?.textContent||'';return mode==='failure'||mode==='expired'?/unavailable/.test(t):mode==='cache'?/Saved reference/.test(t):/updated|Daily reference|Public USD reference/.test(t)},{kind,sel,mode});
    if(kind==='crypto'&&mode!=='cache')await page.waitForFunction(()=>!document.querySelector('#landing-market-crypto [data-lm-reference-status]').textContent.includes('Loading'));
   }
   if(mode!=='cache')assert.deepEqual(calls,{fx:1,BTC:1,ETH:1,XAU:1});else assert.deepEqual(calls,{fx:0,BTC:0,ETH:0,XAU:0});
   for(const lang of mode==='valid'?['en','zh','my']:['en']){
    await page.locator('#langToggle').click();await page.locator('[data-lang-choice="'+lang+'"]').click();
    for(const theme of mode==='valid'?['light','dark']:['light']){
     await page.locator('#themeToggle').click();await page.locator('[data-theme-choice="'+theme+'"]').click();
     const data=await page.evaluate(({codes,fxCodes,values,day,mode})=>{
      const el=document.querySelector('#landing-market'),lang=document.documentElement.lang;
      const fmt=(n,fx)=>new Intl.NumberFormat(lang,{minimumFractionDigits:fx?3:2,maximumFractionDigits:fx?6:2}).format(n);
      const mismatches=[];
      for(const c of codes){const isFx=fxCodes.includes(c),empty=['failure','expired'].includes(mode)||(mode==='partial'&&((isFx&&c!=='THB')||c==='ETH'));
       const expected=empty?'—':fmt(isFx?1.234+fxCodes.indexOf(c):values[c],isFx)+(c==='XAU'?' USD':'');
       const actual=el.querySelector('[data-lm-quote="'+c+'"]').textContent;if(actual!==expected)mismatches.push({c,actual,expected});
       if(c!=='XAU'){const t=el.querySelector('[data-lm-reference-time="'+c+'"]').textContent;if(empty?t!=='—':isFx?t!==day:t==='—')mismatches.push({c,time:t});}
      }
      for(const c of ['BNB','SOL','XRP','DOGE'])if(el.querySelector('[data-lm-quote="'+c+'"]').textContent!=='—')mismatches.push({unsupported:c});
      if([...el.querySelectorAll('.lm-table tbody tr td:last-child')].some(n=>n.textContent!=='—'))mismatches.push({changes:'fabricated'});
      const cards=[...el.querySelectorAll('.lm-card')],boxes=cards.map(c=>c.getBoundingClientRect()),heads=cards.map(c=>c.querySelector('.lm-head').getBoundingClientRect()),meta=cards.map(c=>c.querySelector('.lm-meta').getBoundingClientRect());
      const visibleNodes=[...el.querySelectorAll('.lm-head,.lm-meta,.lm-table,.lm-gold-body,.lm-gold-price,.lm-gold-weights,[data-lm-reference-time],[data-lm-quote]')];
      for(const n of visibleNodes){const r=n.getBoundingClientRect(),c=n.closest('.lm-card').getBoundingClientRect();if(r.left<c.left-1||r.right>c.right+1||r.top<c.top-1||r.bottom>c.bottom+1)mismatches.push({clipping:n.className||n.tagName});}
      if(innerWidth>1000&&CSS.supports('grid-template-rows','subgrid')){
       for(const rs of [boxes,heads,meta])if(Math.max(...rs.map(r=>r.top))-Math.min(...rs.map(r=>r.top))>2||Math.max(...rs.map(r=>r.bottom))-Math.min(...rs.map(r=>r.bottom))>2)mismatches.push({alignment:rs.map(r=>({top:r.top,bottom:r.bottom}))});
       const bodies=cards.map(c=>c.querySelector('.lm-table,.lm-gold-body').getBoundingClientRect().top);
       if(Math.max(...bodies)-Math.min(...bodies)>2)mismatches.push({bodyAlignment:bodies});
      }
      if(cards.some(c=>!c.querySelector('.lm-meta a[href]')))mismatches.push({sourceMissing:true});
      return {mismatches,overflow:document.documentElement.scrollWidth-innerWidth,theme:document.documentElement.dataset.theme};
     },{codes,fxCodes,values,day,mode});
     assert.deepEqual(data.mismatches,[]);assert.equal(data.theme,theme);assert.ok(data.overflow<=2,JSON.stringify({width,lang,theme,data}));cases++;
    }
   }
   assert.deepEqual(errors,[]);
  }finally{await context.close();}
 }
 console.log(JSON.stringify({cases,engine,scope:'actual browser fixture with synthetic prices only, all provider requests intercepted, no live traffic'}));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});

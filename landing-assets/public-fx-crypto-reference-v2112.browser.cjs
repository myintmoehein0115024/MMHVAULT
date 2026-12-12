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
// Exercise the preserved legacy mode independently of the selected candidate source.
const html=fs.readFileSync('index.html','utf8')
 .replace('data-lm-reference-source="coinlore-v2"','data-lm-reference-source="legacy"')
 .replace('<script type="module" src="/landing-assets/public-crypto-reference-landing-v2112.mjs?v=reference-prep-r4"></script>','');
const modules=['public-gold-reuse-v2112.mjs','public-fx-crypto-reference-v2112.mjs'];
const values={BTC:100,ETH:200,XAU:2000};
const goldKey='mmhvault_xau_usd_spot_v1';
const fxKey='mmhvault.landing.public.reference.v2112.fx',coinKey='mmhvault.landing.public.reference.v2112.crypto';
const images={'/images/mmhvault-v2-auth-mark.webp':'image/webp','/images/mmhvault-personal-v2-icon-180.png':'image/png','/favicon.png':'image/png','/mmh-manifest-v2.webmanifest':'application/manifest+json'};
let cases=0;
(async()=>{
 const browser=await (engine==='webkit'?webkit:chromium).launch({headless:true});
 try{
 for(const [width,mode] of [[320,'valid'],[390,'valid'],[768,'valid'],[1440,'valid'],[390,'cache'],[390,'expired'],[390,'partial'],[390,'failure'],[390,'overdue'],[390,'mixed-times'],[390,'history-failure'],[390,'cache-pairs'],[390,'cache-history-failed'],[390,'cache-history-failure']]){
  const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
  const calls={fx:0,history:0,BTC:0,ETH:0,XAU:0},errors=[];
  const day=new Date(Date.now()-86400000).toISOString().slice(0,10),stamp=new Date(Date.now()-5000).toISOString();
  const rows=fxCodes.map((quote,i)=>({base:'USD',quote,date:day,rate:1.234+i}));
  const olderDay=new Date(Date.now()-2*86400000).toISOString().slice(0,10),olderStamp=new Date(Date.parse(stamp)-61000).toISOString();
  const current=mode==='partial'?rows.slice(0,1):mode==='mixed-times'?rows.map(r=>r.quote==='THB'?{...r,date:olderDay}:r):rows;
  const historic=current.flatMap((r,i)=>[r,{...r,date:new Date(Date.parse(r.date+'T00:00:00Z')-86400000).toISOString().slice(0,10),rate:r.rate/(1+(i===0?0.01:i===1?-0.01:0))}]);
  const cached=mode.startsWith('cache'),historyExpected=!['cache-pairs','cache-history-failed','expired','failure'].includes(mode);
  const packet=c=>({symbol:c,currency:'USD',price:values[c],updatedAt:mode==='mixed-times'&&c==='ETH'?olderStamp:stamp});
  try{
   if(cached||mode==='overdue')await context.addInitScript(({goldKey,fxKey,coinKey,rows,historic,stamp,values,mode})=>{
    if(sessionStorage.getItem(fxKey))return;
    if(mode.startsWith('cache'))localStorage.setItem(goldKey,JSON.stringify({price:values.XAU,updatedAt:stamp}));
    sessionStorage.setItem(fxKey,JSON.stringify({fetchedAt:Date.now()-(mode==='overdue'?3601000:1000),raw:rows,...(mode==='cache-pairs'?{history:historic,historyAttemptAt:Date.now()-1000}:mode==='cache-history-failed'?{history:[],historyAttemptAt:Date.now()-1000}:{})}));
    sessionStorage.setItem(coinKey,JSON.stringify({fetchedAt:Date.now()-(mode==='overdue'?61000:1000),raw:Object.fromEntries(['BTC','ETH'].map(c=>[c,{symbol:c,currency:'USD',price:values[c],updatedAt:stamp}]))}));
   },{goldKey,fxKey,coinKey,rows,historic,stamp,values,mode});
   await context.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin===origin&&u.pathname==='/')return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
    const mod=modules.find(m=>u.origin===origin&&u.pathname==='/landing-assets/'+m);
    if(mod)return route.fulfill({contentType:'text/javascript',body:fs.readFileSync('landing-assets/'+mod,'utf8')});
    if(u.origin===origin&&images[u.pathname]&&fs.existsSync(u.pathname.slice(1)))return route.fulfill({contentType:images[u.pathname],body:fs.readFileSync(u.pathname.slice(1))});
    const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(body)});
    if(u.href===fxURL){calls.fx++;if(mode==='failure'||mode==='overdue')return json({},503);return json(mode==='expired'?rows.map(r=>({...r,date:'2000-01-01'})):current);}
    if(u.href.startsWith(fxURL+'&from=')){calls.history++;const from=new Date(Math.min(...current.map(r=>Date.parse(r.date+'T00:00:00Z')))-7*86400000).toISOString().slice(0,10);const to=current.map(r=>r.date).sort().at(-1);assert.equal(u.href,fxURL+'&from='+from+'&to='+to);return ['history-failure','cache-history-failure'].includes(mode)?json({},503):json(historic);}
    const c=['BTC','ETH','XAU'].find(c=>u.href===goldOrigin+c);
    if(c){calls[c]++;if(mode==='failure'||((mode==='partial'||mode==='overdue')&&c==='ETH'))return json({},503);return json(mode==='expired'?{...packet(c),updatedAt:'2000-01-01T00:00:00Z'}:mode==='overdue'&&c==='BTC'?{...packet(c),price:111}:packet(c));}
    if(u.href==='https://static.cloudflareinsights.com/beacon.min.js')return route.fulfill({contentType:'application/javascript',body:''});
    return route.abort();
   });
   const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(origin+'/',{waitUntil:'load'});
   for(const kind of ['fx','crypto','gold']){
    await page.locator('#landing-market-'+kind).scrollIntoViewIfNeeded();
    if(!cached){
     const names=kind==='fx'?['fx']:kind==='crypto'?['BTC','ETH']:['XAU'];
     for(let i=0;i<100&&!names.every(n=>calls[n]===1);i++)await page.waitForTimeout(50);
     assert.ok(names.every(n=>calls[n]===1),JSON.stringify({kind,mode,calls}));
    }
    const sel=kind==='gold'?'[data-lm-gold-status]':'[data-lm-reference-status]';
    await page.waitForFunction(({kind,sel,mode})=>{const t=document.querySelector('#landing-market-'+kind+' '+sel)?.textContent||'';return mode==='failure'||mode==='expired'?/unavailable/.test(t):mode.startsWith('cache')||(mode==='overdue'&&kind!=='gold')?/Saved reference/.test(t):/Public reference|Daily reference|Public USD reference/.test(t)},{kind,sel,mode});
    if(kind==='fx'&&historyExpected){for(let i=0;i<100&&calls.history!==1;i++)await page.waitForTimeout(50);assert.equal(calls.history,1,mode);await page.waitForFunction(()=>!document.querySelector('#landing-market-fx [data-lm-reference-status]').textContent.includes('Loading comparison'));}
    if(kind==='crypto'&&!cached)await page.waitForFunction(()=>!document.querySelector('#landing-market-crypto [data-lm-reference-status]').textContent.includes('Loading'));
    if(mode==='overdue'&&kind==='crypto')await page.waitForFunction(()=>document.querySelector('[data-lm-quote="BTC"]').textContent==='111.00');
   }
   if(!cached)assert.deepEqual(calls,{fx:1,history:historyExpected?1:0,BTC:1,ETH:1,XAU:1});else assert.deepEqual(calls,{fx:0,history:historyExpected?1:0,BTC:0,ETH:0,XAU:0});
   for(const lang of mode==='valid'?['en','zh','my']:['en']){
    await page.locator('#langToggle').click();await page.locator('[data-lang-choice="'+lang+'"]').click();
    for(const theme of mode==='valid'?['light','dark']:['light']){
     await page.locator('#themeToggle').click();await page.locator('[data-theme-choice="'+theme+'"]').click();
     const data=await page.evaluate(({codes,fxCodes,values,day,stamp,olderDay,olderStamp,mode})=>{
      const el=document.querySelector('#landing-market'),lang=document.documentElement.lang;
      const fmt=(n,fx)=>new Intl.NumberFormat(lang,{minimumFractionDigits:fx?3:2,maximumFractionDigits:fx?6:2}).format(n);
      const mismatches=[];
      for(const c of codes){const isFx=fxCodes.includes(c),empty=['failure','expired'].includes(mode)||(mode==='partial'&&((isFx&&c!=='THB')||c==='ETH'));
       const expected=empty?'—':fmt(isFx?1.234+fxCodes.indexOf(c):(mode==='overdue'&&c==='BTC'?111:values[c]),isFx)+(c==='XAU'?' USD':'');
       const actual=el.querySelector('[data-lm-quote="'+c+'"]').textContent;if(actual!==expected)mismatches.push({c,actual,expected});

      }
      const labels={en:['FX date','Crypto updated','Gold updated'],zh:['汇率日期','加密货币更新','黄金更新'],my:['ငွေလဲနှုန်း ရက်စွဲ','ခရစ်ပတို အပ်ဒိတ်ချိန်','ရွှေ အပ်ဒိတ်ချိန်']}[lang.startsWith('zh')?'zh':lang.startsWith('my')?'my':'en'];
      const unavailable=['failure','expired'].includes(mode),ts=new Date(stamp).toLocaleString(lang),olderTs=new Date(olderStamp).toLocaleString(lang);
      const expectedTimes=[unavailable?'—':mode==='partial'?'THB '+day:mode==='mixed-times'?'THB '+olderDay+' · CNY/SGD/JPY/MYR/EUR/GBP '+day:day,unavailable?'—':mode==='partial'?'BTC '+ts:mode==='mixed-times'?'BTC '+ts+' · ETH '+olderTs:'BTC/ETH '+ts,unavailable?'—':ts];
      for(const [i,kind] of ['fx','crypto','gold'].entries()){const node=el.querySelector('.lm-availability [data-lm-source-time="'+kind+'"]');const expected=labels[i]+': '+expectedTimes[i];if(!node||node.textContent!==expected)mismatches.push({kind,time:node?.textContent,expected});if(node){const state=expectedTimes[i]==='—'?'missing':'valid',style=getComputedStyle(node,':before');if(node.dataset.lmTimeState!==state||style.width!=='7px'||(state==='valid'?style.backgroundColor!=='rgb(52, 185, 132)':style.backgroundColor==='rgb(52, 185, 132)'))mismatches.push({kind,state:node.dataset.lmTimeState,dot:style.backgroundColor});}}
      if(el.querySelector('.lm-table [data-lm-reference-time]'))mismatches.push({legacyRowTimestamp:true});
      if(el.querySelector('[data-lm-gold-status]').textContent.includes(ts))mismatches.push({duplicateGoldTimestamp:true});
      if(el.querySelector('.lm-availability [data-v2-i="marketUnavailable"]'))mismatches.push({obsoleteNotice:true});
      const times=el.querySelector('.lm-source-times');if(times.scrollWidth>times.clientWidth+2)mismatches.push({timeOverflow:times.scrollWidth-times.clientWidth});
      for(const c of ['BNB','SOL','XRP','DOGE'])if(el.querySelector('[data-lm-quote="'+c+'"]').textContent!=='—')mismatches.push({unsupported:c});
      if([...el.querySelectorAll('#landing-market-crypto .lm-table tbody tr td:last-child')].some(n=>n.textContent!=='—'))mismatches.push({changes:'fabricated'});
      for(const [i,c] of fxCodes.entries()){const node=el.querySelector('[data-lm-fx-change="'+c+'"]'),missing=['cache-history-failed','cache-history-failure','expired','failure','history-failure'].includes(mode)||(mode==='partial'&&i!==0),p=i===0?.01:i===1?-.01:0;const expected=missing?'—':new Intl.NumberFormat(lang,{style:'percent',minimumFractionDigits:2,maximumFractionDigits:2,signDisplay:'exceptZero'}).format(p);const state=missing?'missing':p>0?'up':p<0?'down':'flat';if(node.textContent!==expected||node.dataset.lmChangeState!==state||(missing?node.title!=='':!node.title.includes(' → ')))mismatches.push({c,change:node.textContent,expected,state:node.dataset.lmChangeState});}
      return {mismatches,overflow:document.documentElement.scrollWidth-innerWidth,theme:document.documentElement.dataset.theme};
     },{codes,fxCodes,values,day,stamp,olderDay,olderStamp,mode});
     assert.deepEqual(data.mismatches,[]);assert.equal(data.theme,theme);assert.ok(data.overflow<=2,JSON.stringify({width,lang,theme,data}));cases++;
    }
   }
   if(cached&&historyExpected){
    const stored=await page.evaluate(key=>JSON.parse(sessionStorage.getItem(key)),fxKey);
    assert.ok(Number.isFinite(stored.historyAttemptAt));assert.ok(stored.historyAttemptAt>=stored.fetchedAt);
    assert.equal(stored.history.length,mode==='cache-history-failure'?0:14);
    assert.ok(stored.fetchedAt<Date.now());
    if(mode==='cache-history-failure'||mode==='cache'){
     const before={...calls};await page.reload({waitUntil:'load'});await page.locator('#landing-market-fx').scrollIntoViewIfNeeded();await page.waitForFunction(()=>document.querySelector('#landing-market-fx [data-lm-reference-status]').textContent.includes('Saved reference'));await page.waitForTimeout(300);assert.deepEqual(calls,before,'reload must not repeat reference requests');
    }
   }
   if(mode==='overdue'){
    const stored=await page.evaluate(({fxKey,coinKey})=>({fx:JSON.parse(sessionStorage.getItem(fxKey)),coin:JSON.parse(sessionStorage.getItem(coinKey))}),{fxKey,coinKey});
    assert.equal(stored.fx.raw.length,7);assert.equal(stored.fx.raw[0].date,day);
    assert.equal(stored.coin.raw.BTC.price,111);assert.equal(stored.coin.raw.ETH.price,values.ETH);assert.equal(stored.coin.raw.ETH.updatedAt,stamp);
   }
   assert.deepEqual(errors,[]);
  }finally{await context.close();}
 }
 console.log(JSON.stringify({cases,engine,scope:'actual browser fixture with synthetic prices only, all provider requests intercepted, no live traffic'}));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});

// Full public-page fixture. All HTTP requests are fulfilled locally or aborted.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const {chromium,webkit}=require('playwright');
const engine=process.env.MMH_SETTINGS_BROWSER||'chromium';
assert.ok(['chromium','webkit'].includes(engine));
const origin='https://mmh-unified-reference-fixture.invalid';
const html=fs.readFileSync('index.html','utf8');
assert.equal((html.match(/data-lm-reference-source="coinlore-v2"/g)||[]).length,1);
const modules=['public-gold-reuse-v2112.mjs','public-fx-crypto-reference-v2112.mjs','public-crypto-reference-candidate.mjs','public-crypto-reference-landing-v2112.mjs'];
const fx=['THB','CNY','SGD','JPY','MYR','EUR','GBP'];
const ids={BTC:['90','bitcoin'],ETH:['80','ethereum'],BNB:['2710','binance-coin'],SOL:['48543','solana'],XRP:['58','ripple'],DOGE:['2','dogecoin']};
const codes=Object.keys(ids);
const changes=['1.25','-1.25','0','0.001','-0.001','2.5'];
const fxURL='https://api.frankfurter.dev/v2/rates?base=USD&quotes='+fx.join(',');
const goldURL='https://api.gold-api.com/price/XAU';
const cacheKey='mmhvault.landing.public.reference.coinlore.v1';
const assets={'/images/mmhvault-v2-auth-mark.webp':'image/webp','/images/mmhvault-personal-v2-icon-180.png':'image/png','/favicon.png':'image/png','/mmh-manifest-v2.webmanifest':'application/manifest+json'};
let cases=0;
(async()=>{
 const browser=await (engine==='webkit'?webkit:chromium).launch({headless:true});
 try{
  for(const [width,mode] of [[320,'valid'],[390,'valid'],[768,'valid'],[1440,'valid'],[390,'partial'],[390,'expired'],[390,'failure'],[390,'malformed'],[390,'cache']]){
   const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
   const calls={unified:0,fx:0,history:0,gold:0,legacy:0},errors=[];
   const at=Date.now()-5000,stamp=new Date(at).toISOString().replace(/\.\d{3}Z$/,'Z');
   const rows=fx.map(quote=>({base:'USD',quote,date:new Date(at-86400000).toISOString().slice(0,10),rate:1.25}));
   const history=rows.flatMap(row=>[row,{...row,date:new Date(at-172800000).toISOString().slice(0,10),rate:1}]);
   const packet={meta:{synced_at:mode==='expired'?'2000-01-01T00:00:00Z':stamp,vs:['USD'],not_found:[]},data:Object.fromEntries(codes.filter(c=>mode!=='partial'||c!=='XRP').map(c=>{const [id,nameid]=ids[c];return [nameid,{id,symbol:c,nameid,prices:{USD:'1.25'},percent_change_24h:changes[codes.indexOf(c)]}]}))};
   try{
    if(mode==='cache')await context.addInitScript(({cacheKey,packet})=>{if(!sessionStorage.getItem(cacheKey))sessionStorage.setItem(cacheKey,JSON.stringify({attemptAt:Date.now()-1000,packet}));},{cacheKey,packet});
    await context.route('**/*',async route=>{
     const u=new URL(route.request().url());
     if(u.origin===origin&&u.pathname==='/')return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
     const mod=modules.find(m=>u.origin===origin&&u.pathname==='/landing-assets/'+m);
     if(mod)return route.fulfill({contentType:'text/javascript',body:fs.readFileSync('landing-assets/'+mod,'utf8')});
     if(u.origin===origin&&assets[u.pathname]&&fs.existsSync(u.pathname.slice(1)))return route.fulfill({contentType:assets[u.pathname],body:fs.readFileSync(u.pathname.slice(1))});
     const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(body)});
     if(u.origin==='https://api.coinlore.com'&&u.pathname==='/api/v2/price/'){
      calls.unified++;
      assert.equal(u.searchParams.get('ids'),Object.values(ids).map(x=>x[1]).join(','));
      assert.equal(u.searchParams.get('vs'),'usd');assert.equal(u.searchParams.get('include'),'change_24h');
      if(mode==='failure')return json({},429);
      if(mode==='malformed')return route.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{'});
      return json(packet);
     }
     if(u.href===fxURL){calls.fx++;return json(rows);}
     if(u.href.startsWith(fxURL+'&from=')){calls.history++;return json(history);}
     if(u.href===goldURL){calls.gold++;return json({symbol:'XAU',price:2000,updatedAt:stamp});}
     if(['https://api.gold-api.com/price/BTC','https://api.gold-api.com/price/ETH'].includes(u.href)){calls.legacy++;return json({},503);}
     if(u.href==='https://static.cloudflareinsights.com/beacon.min.js')return route.fulfill({contentType:'application/javascript',body:''});
     return route.abort();
    });
    const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
    await page.goto(origin+'/',{waitUntil:'load'});
    await page.locator('#landing-market-fx').scrollIntoViewIfNeeded();
    await page.waitForFunction(()=>document.querySelector('#landing-market-fx [data-lm-fx-change="THB"]').dataset.lmChangeState==='up');
    await page.locator('#landing-market-crypto').scrollIntoViewIfNeeded();
    const unavailable=['expired','failure','malformed'].includes(mode);
    if(mode!=='cache'){
     await page.waitForFunction(key=>{const v=JSON.parse(sessionStorage.getItem(key)||'null');return Number.isFinite(v?.attemptAt)},cacheKey);
     for(let i=0;i<100&&calls.unified!==1;i++)await page.waitForTimeout(50);
     assert.equal(calls.unified,1);
    }
    if(!unavailable)await page.waitForFunction(()=>document.querySelector('#landing-market-crypto [data-lm-quote="BTC"]').textContent!=='—');
    else await page.waitForFunction(()=>!document.querySelector('#landing-market-crypto [data-lm-reference-status]').textContent.includes('Loading'));
    await page.locator('#landing-market-gold').scrollIntoViewIfNeeded();
    await page.waitForFunction(()=>document.querySelector('[data-lm-source-time="gold"]').dataset.lmTimeState==='valid');
    assert.equal(calls.legacy,0);assert.equal(calls.fx,1);assert.equal(calls.history,1);assert.equal(calls.gold,1);
    if(mode==='cache')assert.equal(calls.unified,0);
    for(const lang of mode==='valid'?['en','zh','my']:['en']){
     await page.locator('#langToggle').click();await page.locator('[data-lang-choice="'+lang+'"]').click();
     for(const theme of mode==='valid'?['light','dark']:['light']){
      await page.locator('#themeToggle').click();await page.locator('[data-theme-choice="'+theme+'"]').click();
      const result=await page.evaluate(({codes,changes,mode,unavailable})=>{
       const root=document.querySelector('#landing-market-crypto'),lang=document.documentElement.lang;
       const locale=lang.startsWith('zh')?'zh-CN':lang.startsWith('my')?'my-MM':'en-US';
       const fmt=new Intl.NumberFormat(locale,{minimumFractionDigits:2,maximumFractionDigits:2});
       const pct=new Intl.NumberFormat(locale,{style:'percent',minimumFractionDigits:2,maximumFractionDigits:2,signDisplay:'exceptZero'});
       const faults=[];
       for(const [i,code] of codes.entries()){
        const price=root.querySelector('[data-lm-quote="'+code+'"]'),change=root.querySelector('[data-lm-crypto-change="'+code+'"]'),unit=price.closest('tr').querySelector('.lm-identity small');
        const missing=unavailable||(mode==='partial'&&code==='XRP'),p=Math.round(Number(changes[i])*100)/100;
        const expected=missing?'—':fmt.format(1.25),expectedChange=missing?'—':pct.format(p/100),state=missing?'missing':p>0?'up':p<0?'down':'flat';
        if(price.textContent!==expected||change.textContent!==expectedChange||change.dataset.lmChangeState!==state||unit.textContent!==code+' / USD')faults.push(code);
       }
       const time=document.querySelector('[data-lm-source-time="crypto"]');
       if(time.dataset.lmTimeState!==(unavailable?'missing':'valid'))faults.push('snapshot state');
       if(!root.querySelector('.lm-foot a').textContent.includes('CoinLore'))faults.push('attribution');
       if(document.querySelector('[data-lm-quote="THB"]').textContent==='—'||document.querySelector('[data-lm-quote="XAU"]').textContent==='—')faults.push('unrelated cards');
       return {faults,theme:document.documentElement.dataset.theme,overflow:document.documentElement.scrollWidth-innerWidth};
      },{codes,changes,mode,unavailable});
      assert.deepEqual(result.faults,[]);assert.equal(result.theme,theme);assert.ok(result.overflow<=2,JSON.stringify({width,lang,theme,result}));cases++;
     }
    }
    const count=calls.unified;await page.reload({waitUntil:'load'});await page.locator('#landing-market-crypto').scrollIntoViewIfNeeded();await page.waitForTimeout(300);assert.equal(calls.unified,count,'same tab reload must preserve cooldown');assert.equal(calls.legacy,0);
    assert.deepEqual(errors,[]);
   }finally{await context.close();}
  }
  console.log(JSON.stringify({cases,engine,scope:'full public page, synthetic intercepted responses only'}));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});

// Actual candidate homepage browser QA, all network intercepted, synthetic quotes only.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium} from 'playwright-core';
import {FX,COINS} from '../landing-assets/public-market-board-v2112.mjs';
const delivery='https://shared-board.invalid/v1/public-market-board',origin='https://landing-board.invalid',html=readFileSync('index.html','utf8');
const paths=new Set(['/landing-assets/public-market-board-v2112.mjs','/landing-assets/public-market-board-client-v2112.mjs','/images/mmhvault-v2-auth-mark.webp','/images/mmhvault-personal-v2-icon-180.png','/favicon.png','/mmh-manifest-v2.webmanifest']);
const mime=p=>p.endsWith('.mjs')?'application/javascript':p.endsWith('.webp')?'image/webp':p.endsWith('.png')?'image/png':'application/manifest+json';
const browser=await chromium.launch({executablePath:process.env.QA_CHROME,headless:true,args:['--no-sandbox','--disable-background-networking']});
let count=0,requests=0;
const check=(x,msg)=>{assert.ok(x,msg);count++};
try{
 for(const width of [390,1440]){
  const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',reducedMotion:'reduce'});
  let mode='valid',hits=0,enabled=false,configured=false;const unexpected=[],errors=[];
  await context.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin===origin&&u.pathname==='/')return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:html});
   if(u.origin===origin&&u.pathname==='/landing-assets/public-market-board-client-v2112.mjs'){const source=readFileSync(u.pathname.slice(1),'utf8'),gate='const BOARD_LANDING_V2112_ENABLED=false;';assert.equal(source.split(gate).length,2);return route.fulfill({status:200,contentType:'application/javascript; charset=utf-8',body:enabled?source.replace(gate,gate.replace('false','true')):source})}
   if(u.origin===origin&&u.pathname==='/landing-assets/public-market-board-v2112.mjs'){const source=readFileSync(u.pathname.slice(1),'utf8'),gate='export const BOARD_DISPLAY_ENDPOINT_V2112=null;';assert.equal(source.split(gate).length,2);return route.fulfill({contentType:'application/javascript; charset=utf-8',body:configured?source.replace(gate,'export const BOARD_DISPLAY_ENDPOINT_V2112='+JSON.stringify(delivery)+';'):source})}
   if(u.origin===origin&&paths.has(u.pathname))return route.fulfill({status:200,contentType:mime(u.pathname),body:readFileSync(u.pathname.slice(1))});
   if(u.href===delivery){
    hits++;requests++;assert.equal(req.method(),'GET');assert.ok(!req.headers().cookie&&!req.headers().authorization&&!req.headers().referer);assert.equal(req.headers().origin,origin);
    if(mode==='offline')return route.fulfill({status:503,headers:{'access-control-allow-origin':origin},body:''});
    const now=Date.now(),at=now-1000;
    const data={version:1,fx:{source:'ExchangeRate.fun',at,quotes:Object.fromEntries(FX.map((k,i)=>[k,1+i]))},crypto:{source:'CoinXview',at,quotes:Object.fromEntries(COINS.map((k,i)=>[k,{price:100+i,change24h:i===0?-2:i===1?3:null}]))},gold:{source:'Gold API',at,price:2000}};
    if(mode==='partial')data.crypto=null;
    if(mode==='no-fx')data.fx=null;
    if(mode==='stale')for(const k of ['fx','crypto','gold'])data[k].at=now-10800001;
    if(mode==='invalid')data.memberId='forbidden';
    return route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':mode==='wrong-origin'?'https://other.invalid':origin},body:JSON.stringify(data)});
   }
   if(u.href==='https://static.cloudflareinsights.com/beacon.min.js')return route.fulfill({status:200,contentType:'application/javascript',body:''});
   unexpected.push(u.origin+u.pathname);return route.abort();
  });
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  const open=async()=>{await page.goto(origin+'/#landing-market',{waitUntil:'load'});await page.locator('#landing-market').scrollIntoViewIfNeeded()};
  const quote=(id,k)=>page.locator('#landing-market-'+id+' [data-lm-quote="'+k+'"]');
  await open();check(hits===0,'default disabled no shared requests');check(await quote('crypto','BTC').textContent()==='—','default disabled no fabricated prices');check(await page.evaluate(async()=>{const {startBoard}=await import('/landing-assets/public-market-board-client-v2112.mjs');let calls=0;const adapter=startBoard({doc:document,fetcher:async()=>{calls++;throw Error('unexpected fetch')}});await adapter.setVisible(true);adapter.stop();return calls===0}),'unset endpoint blocks enabled adapter');configured=true;enabled=true;await page.reload({waitUntil:'load'});await page.locator('#landing-market').scrollIntoViewIfNeeded();await page.waitForFunction(()=>document.querySelector('[data-lm-quote="XAU"]').textContent!=='—');
  for(const lang of ['en','zh','my']){
   await page.locator('#langToggle').click();await page.locator('[data-lang-choice="'+lang+'"]').click();
   for(const theme of ['light','dark']){
    await page.locator('#themeToggle').click();await page.locator('[data-theme-choice="'+theme+'"]').click();
    await page.waitForFunction(()=>document.querySelector('[data-lm-board-source="gold"] a')?.textContent==='Gold API');
    check(await page.locator('html').getAttribute('data-theme')===theme,'theme');
    check(await page.locator('html').getAttribute('lang')===(lang==='zh'?'zh-CN':lang),'language');
    check(await page.locator('#landing-market .lm-card').count()===3,'three cards');
    for(const k of FX)check(await quote('fx',k).textContent()!=='—','FX '+k);
    for(const k of COINS)check(await quote('crypto',k).textContent()!=='—','crypto '+k);
    check(await quote('gold','XAU').textContent()!=='—','gold');
    check(await page.locator('#landing-market [data-lm-weight]').evaluateAll(ns=>ns.every(n=>n.textContent!=='—')),'weights');
    check(await page.locator('[data-lm-change="BTC"]').getAttribute('data-direction')==='down','negative');
    check(await page.locator('[data-lm-change="ETH"]').getAttribute('data-direction')==='up','positive');
    check(await page.locator('[data-lm-change="BNB"]').textContent()==='—','missing change');
    check(await page.locator('[data-lm-board-source="crypto"] a').getAttribute('href')==='https://coinxview.com/','attribution');
    check(!/\bMMK\b/.test(await page.locator('#landing-market').innerText()),'no MMK');
    check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'viewport overflow');
    check(await page.locator('#landing-market .lm-card').evaluateAll(ns=>ns.every(n=>n.scrollWidth<=n.clientWidth+2)),'card overflow');
   }
  }
  check(hits===1,'no fetch on theme/language');
  for(const next of ['no-fx','partial','stale','invalid','offline','wrong-origin']){
   mode=next;const prev=hits;const response=next==='wrong-origin'?page.waitForEvent('requestfailed',{predicate:r=>r.url()===delivery}):page.waitForResponse(r=>r.url()===delivery);await page.reload({waitUntil:'load'});await page.locator('#landing-market').scrollIntoViewIfNeeded();await response;
   await page.waitForFunction(partial=>{const status=document.querySelector('[data-lm-board-status]').textContent;return /Some market data|部分行情已获取|အချက်အလက်အချို့ ရရှိသည်/.test(status)===partial&&/Some market data|部分行情已获取|အချက်အလက်အချို့ ရရှိသည်|Verified public data unavailable|暂无已验证的公开行情|အတည်ပြုထားသော အချက်အလက် မရရှိသေးပါ/.test(status)},next==='partial'||next==='no-fx');
   check(hits===prev+1,'one attempt '+next);
   if(next==='no-fx'){check(await quote('fx','THB').textContent()==='—','unauthorized FX not shown');check(await quote('crypto','BTC').textContent()!=='—'&&await quote('gold','XAU').textContent()!=='—','crypto and gold remain available');continue}
   check(await quote('crypto','BTC').textContent()==='—','crypto unavailable');
   if(next!=='partial')check(await quote('gold','XAU').textContent()==='—','no stale gold');
   if(next==='partial'){check(await quote('fx','THB').textContent()!=='—','partial FX');check(await quote('gold','XAU').textContent()!=='—','partial gold')}
   else check(await quote('fx','THB').textContent()==='—','no stale FX');
  }
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  await context.close();
 }
 console.log(JSON.stringify({passed:count,syntheticEndpointReads:requests,realProviderRequests:0,scope:'actual candidate index Chromium; mocked shared endpoint'}));
}finally{await browser.close()}

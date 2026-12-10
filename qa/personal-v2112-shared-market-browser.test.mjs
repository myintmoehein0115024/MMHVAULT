// Browser isolation: actual Market workspace script, minimal page shell, synthetic endpoint.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium} from 'playwright-core';
import {COINS} from '../landing-assets/public-market-board-v2112.mjs';
import {createBoardService,readOnlyBoardResponse,createCrossOriginBoardHandler,createBudgetedBoardReader} from '../landing-assets/public-market-board-service-v2112.mjs';
// Execute the actual service with a serialized in-memory store; no upstream transport.
let endpointChecks=0;
const verify=(condition,label)=>{assert.ok(condition,label);endpointChecks++};
const endpoint='https://market-qa.invalid/v1/public-market-board';
let now=Date.now(),storage,readsService=0,loads=0,flushes=0,tail=Promise.resolve();
const quoteAt=now-1000;
const synthetic={crypto:{source:'CoinXview',at:quoteAt,quotes:Object.fromEntries(COINS.map(k=>[k,{price:123,change24h:null}]))},gold:{source:'Gold API',at:quoteAt,price:2000}};
const store={async read(){readsService++;return structuredClone(storage)},mutate(fn){const task=tail.then(()=>{const result=fn(structuredClone(storage));if(result.write)storage=structuredClone(result.state);return result.value});tail=task.then(()=>{},()=>{});return task},async flush(){flushes++}};
const approved={cryptoDisplayApproved:true,goldDisplayApproved:true,freeQuotaVerified:true,refreshEnabled:true,publicEnabled:true};
const load=async k=>{loads++;verify(flushes>0,'reservation flushed before synthetic load');return synthetic[k]};
const create=policy=>createBoardService({store,load,clock:()=>now,policy});
const service=create(approved),request=(url=endpoint,init={})=>new Request(url,init);
for(const [url,init,status] of [[endpoint+'?x=1',{},404],[endpoint+'/extra',{},404],[endpoint,{method:'POST'},404],[endpoint,{method:'HEAD'},404],[endpoint,{headers:{Cookie:'fixture=1'}},400],[endpoint,{headers:{Authorization:'Bearer synthetic'}},400]]){
 const before=readsService,r=await readOnlyBoardResponse(request(url,init),service);
 verify(r.status===status&&r.headers.get('cache-control')==='no-store'&&readsService===before,'reject request without storage read');
}
for(const policy of [{...approved,publicEnabled:false},{...approved,freeQuotaVerified:false}]){
 const r=await readOnlyBoardResponse(request(),create(policy));verify(r.status===503&&r.headers.get('cache-control')==='no-store','disabled delivery fails closed');
}
const empty=await readOnlyBoardResponse(request(),service);
verify(empty.status===200&&JSON.stringify(await empty.json())===JSON.stringify({version:1,fx:null,crypto:null,gold:null}),'initial empty snapshot');
verify(loads===0,'reads cannot refresh upstream');
const reservations=await Promise.all(Array.from({length:12},()=>service.refresh()));
verify(reservations.reduce((n,r)=>n+r.reserved,0)===2&&loads===2,'12 concurrent refreshes reserve each source once');
const snapshot=await readOnlyBoardResponse(request(),service);
verify(snapshot.status===200&&snapshot.headers.get('cache-control')==='public, max-age=30, s-maxage=30'&&snapshot.headers.get('x-content-type-options')==='nosniff','valid response caching and headers');
const payload=await snapshot.json();
verify(payload.fx===null&&payload.crypto.at===quoteAt&&payload.gold.at===quoteAt&&payload.gold.price===2000,'exact synthetic snapshot and no FX');
const hidden=await (await readOnlyBoardResponse(request(),create({...approved,cryptoDisplayApproved:false}))).json();
verify(hidden.crypto===null&&hidden.gold.price===2000,'per-source entitlement enforced');
verify((await service.refresh()).reserved===0&&loads===2,'same period no repeated upstream calls');
verify((await create({...approved,refreshEnabled:false}).refresh()).reserved===0&&loads===2,'refresh disabled');
now+=900000;
const stale=await (await readOnlyBoardResponse(request(),service)).json();
verify(stale.crypto===null&&stale.gold===null&&loads===2,'expired data fails closed without upstream calls');
const badStore={...store,async read(){throw Error('synthetic failure')}};
const bad=await readOnlyBoardResponse(request(),createBoardService({store:badStore,load,clock:()=>now,policy:approved}));
verify(bad.status===503&&bad.headers.get('cache-control')==='no-store','storage failure not cached');
// Alternate delivery path remains unmounted and explicitly gated.
const webOrigin='https://mmhvault.com',workerURL='https://display-worker.example.invalid/v1/public-market-board';
const corsRequest=(url=workerURL,opts={})=>new Request(url,{...opts,headers:{Origin:webOrigin,...opts.headers}});
let corsReads=0;
const corsService={async read(){corsReads++;return payload}};
const corsHandler=options=>createCrossOriginBoardHandler({service:corsService,...options});
for(const options of [{},{enabled:true},{distributionApproved:true}]){
 const r=await corsHandler(options)(corsRequest());verify(r.status===404&&corsReads===0&&!r.headers.has('Access-Control-Allow-Origin'),'cross origin default closed');
}
const cors=corsHandler({enabled:true,distributionApproved:true});
for(const [url,options,status] of [[workerURL,{method:'POST'},404],[workerURL,{method:'OPTIONS'},404],[workerURL+'?refresh=1',{},404],[workerURL+'/other',{},404],[workerURL.replace('https:','http:'),{},404],[workerURL,{headers:{Origin:'https://example.invalid'}},403],[workerURL,{headers:{Origin:'null'}},403],[workerURL,{headers:{Cookie:'fixture=1'}},403],[workerURL,{headers:{Authorization:'Bearer fixture'}},403]]){
 const r=await cors(corsRequest(url,options));verify(r.status===status&&corsReads===0&&r.headers.get('cache-control')==='no-store'&&!r.headers.has('Access-Control-Allow-Origin'),'cross origin invalid request rejected');
}
const missingOrigin=await cors(new Request(workerURL));verify(missingOrigin.status===403&&corsReads===0,'origin required');
const ok=await cors(corsRequest());verify(ok.status===200&&ok.headers.get('Access-Control-Allow-Origin')===webOrigin&&ok.headers.get('Vary')==='Origin'&&!ok.headers.has('Access-Control-Allow-Credentials')&&corsReads===1,'approved origin read only');
verify(JSON.stringify(await ok.json())===JSON.stringify(payload),'same verified snapshot');
const broken=createCrossOriginBoardHandler({service:{async read(){throw Error('fixture')}},enabled:true,distributionApproved:true});
const failed=await broken(corsRequest());verify(failed.status===503&&failed.headers.get('cache-control')==='no-store'&&failed.headers.get('Access-Control-Allow-Origin')===webOrigin,'read failure not cached');
verify(loads===2,'cross origin requests never refresh provider');
// Dedicated simulated atomic daily admission counter, never shared with quotes.
let budgetState,budgetTail=Promise.resolve(),budgetReads=0,budgetFlushes=0,budgetNow=Date.UTC(2026,11,9),failFlush=false,failRead=false;
const budgetStore={mutate(fn){const p=budgetTail.then(()=>{const result=fn(structuredClone(budgetState));if(result.write)budgetState=structuredClone(result.state);return result.value});budgetTail=p.catch(()=>{});return p},async flush(){budgetFlushes++;if(failFlush)throw Error('fixture flush failure')}};
const budgetService={async read(){budgetReads++;if(failRead)throw Error('fixture read failure');return payload}};
const budget=(dailyLimit=0)=>createBudgetedBoardReader({service:budgetService,store:budgetStore,dailyLimit,clock:()=>budgetNow});
await assert.rejects(budget().read());verify(budgetReads===0&&budgetState===undefined,'unset budget closed');
for(const n of [-1,10001,1.5,NaN]){assert.throws(()=>budget(n));verify(true,'invalid budget rejected')}
const competing=await Promise.allSettled(Array.from({length:12},()=>budget(3).read()));
verify(competing.filter(x=>x.status==='fulfilled').length===3&&budgetReads===3&&budgetFlushes===3&&budgetState.used===3,'global atomic limit across instances');
await assert.rejects(budget(3).read());verify(budgetReads===3,'exhausted no read');
budgetNow+=86400000;await budget(3).read();verify(budgetState.used===1&&budgetReads===4,'next UTC day resets once');
budgetNow-=86400000;await assert.rejects(budget(3).read());verify(budgetReads===4&&budgetState.used===1,'clock reversal cannot reset');
budgetNow+=86400000;failFlush=true;await assert.rejects(budget(3).read());verify(budgetReads===4&&budgetState.used===2,'failed flush blocks read and reservation retained');
failFlush=false;failRead=true;await assert.rejects(budget(3).read());verify(budgetReads===5&&budgetState.used===3,'failed reads consume budget');
await assert.rejects(budget(3).read());verify(budgetReads===5,'no retry after failed read');
budgetState={day:Math.floor(budgetNow/86400000),used:-1};await assert.rejects(budget(3).read());verify(budgetReads===5,'invalid state fails closed');
verify(loads===2,'budget never invokes source refresh');
console.log(JSON.stringify({endpointChecks,syntheticSourceLoads:loads,realProviderRequests:0,scope:'actual service handler, simulated atomic store and source adapter'}));
const delivery='https://shared-board.invalid/v1/public-market-board',origin='https://market-qa.invalid',workspace=readFileSync('js/mmhvault-market-workspace-v2.js','utf8');
const gate='const BOARD_DISPLAY_V2112_ENABLED=false;';
assert.equal(workspace.split(gate).length,2);
const browser=await chromium.launch({executablePath:process.env.QA_CHROME,headless:true,args:['--no-sandbox','--disable-background-networking']});
const mainApp=process.env.QA_MAIN_APP?readFileSync(process.env.QA_MAIN_APP,'utf8'):null;
if(mainApp){
 assert.match(mainApp,/<script src="js\/mmhvault-market-workspace-v2\.js\?[^"]+" defer><\/script>/);
 assert.match(mainApp,/const MMH_CRYPTO_SHARED_SOURCE_V296=null;/);
 assert.match(mainApp,/<section class="page" id="exchange">/);
}
let passed=0,reads=0;
const check=(x,label)=>{assert.ok(x,label);passed++};
try{
 for(const width of [390,1440]){
  const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',reducedMotion:'reduce'});
  let enabled=false,configured=false,hits=0,mode='valid';
  const unexpected=[],errors=[];
  const at=Date.now()-1000;
  const board={version:1,fx:null,crypto:{source:'CoinXview',at,quotes:Object.fromEntries(COINS.map((k,i)=>[k,{price:100+i,change24h:i===0?-2:i===1?3:null}]))},gold:{source:'Gold API',at,price:2000}};
  let shell='<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>:root{--uv-text:#202020;--uv-card:#fff;--uv-muted:#666;--uv-line:#ccc;--uv-raised:#eee}html[data-theme=dark]{color-scheme:dark;--uv-text:#eee;--uv-card:#151515;--uv-muted:#bbb;--uv-line:#444;--uv-raised:#333}body{margin:8px;background:var(--uv-card);color:var(--uv-text);font-family:Arial,sans-serif}#exchange{min-width:0;display:grid;gap:12px}button,input,select{font:inherit}*{box-sizing:border-box}[hidden]{display:none!important}</style></head><body><main id="exchange" class="active"><header class="ex-template-head"></header><div id="mmhExchangeV2StagingRoot"></div></main><script>const MMH_CRYPTO_SHARED_SOURCE_V296=null;let mmhSharedMarketReaderV296=null;const currentSessionUser={id:"fixture-user"};const livePrices={BTC:{price:999}};const goldMarketState={spotUSD:888,updatedAt:Date.now(),source:"legacy",stale:false};</script><script src="/js/mmhvault-market-workspace-v2.js"></script></body></html>';
  if(mainApp){
   // Inert parse of latest-main document. Only import the real Market DOM; do not
   // execute its inline scripts, auth, other modules or external resources.
   const actual=mainApp.match(/<section class="page" id="exchange">[\s\S]*?(?=\n<section class="page" id=")/)?.[0];
   assert.ok(actual&&actual.includes('mmhExchangeV2StagingRoot')&&actual.includes('ex-template-head'),'actual main Market subtree');
   const prepare='<script>const original=new DOMParser().parseFromString('+JSON.stringify(actual).replaceAll('<','\\u003c')+', "text/html");const real=original.querySelector("#exchange");if(!real)throw Error("Missing main Market markup");for(const node of real.querySelectorAll("script,iframe,object,embed,link"))node.remove();for(const node of [real,...real.querySelectorAll("*")]){for(const a of [...node.attributes])if(/^on/i.test(a.name))node.removeAttribute(a.name)}real.classList.add("active");document.querySelector("#exchange").replaceWith(document.importNode(real,true));</script>';
   shell=shell.replace('<script src="/js/mmhvault-market-workspace-v2.js"></script>',prepare+'<script src="/js/mmhvault-market-workspace-v2.js"></script>');
  }
  await context.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin===origin&&u.pathname==='/')return route.fulfill({contentType:'text/html; charset=utf-8',body:shell});
   if(u.origin===origin&&u.pathname==='/js/mmhvault-market-workspace-v2.js')return route.fulfill({contentType:'application/javascript; charset=utf-8',body:enabled?workspace.replace(gate,gate.replace('false','true')):workspace});
   if(u.origin===origin&&u.pathname==='/landing-assets/public-market-board-v2112.mjs'){const source=readFileSync(u.pathname.slice(1),'utf8'),gate='export const BOARD_DISPLAY_ENDPOINT_V2112=null;';assert.equal(source.split(gate).length,2);return route.fulfill({contentType:'application/javascript; charset=utf-8',body:configured?source.replace(gate,'export const BOARD_DISPLAY_ENDPOINT_V2112='+JSON.stringify(delivery)+';'):source})}
   if(u.origin===origin&&['/js/mmhvault-shared-market-display-v2112.mjs','/landing-assets/public-market-board-v2112.mjs'].includes(u.pathname))return route.fulfill({contentType:'application/javascript; charset=utf-8',body:readFileSync(u.pathname.slice(1))});
   if(u.href===delivery){hits++;reads++;assert.equal(req.method(),'GET');assert.ok(!req.headers().cookie&&!req.headers().authorization&&!req.headers().referer);assert.equal(req.headers().origin,origin);return route.fulfill(mode==='offline'?{status:503,headers:{'access-control-allow-origin':origin},body:''}:{contentType:'application/json',headers:{'access-control-allow-origin':mode==='wrong-origin'?'https://other.invalid':origin},body:JSON.stringify(board)})}
   // Main's inert markup may contain image assets. Abort without external traffic.
   if(mainApp&&req.resourceType()==='image')return route.abort();
   unexpected.push(u.origin+u.pathname);return route.abort();
  });
  await context.addInitScript(()=>localStorage.setItem('mmhvault-market-watchlist-v204:fixture-user',JSON.stringify({version:1,owner:'fixture-user',rows:['crypto:BTC','gold:XAU']})));
  // Install the dynamic clock before modules capture Date.now; offset is fixture-only.
  await context.addInitScript(()=>{const real=Date.now.bind(Date);window.__mmhQaClockOffset=0;Date.now=()=>real()+window.__mmhQaClockOffset});
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin);await page.locator('#exchange[data-market-v2-mounted]').waitFor();
  check(hits===0,'disabled gate no requests');
  check(await page.locator('[data-mv2112-attribution]').isHidden(),'disabled gate hides new attribution');
  check(await page.locator('[data-mv2-value=gold]').textContent()!=='—','legacy gold retained');
  check(await page.evaluate(async()=>{const {createSharedMarketDisplay}=await import('/js/mmhvault-shared-market-display-v2112.mjs');let calls=0;const adapter=createSharedMarketDisplay({enabled:true,fetcher:async()=>{calls++;throw Error('unexpected fetch')}});await adapter.refresh();adapter.stop();return calls===0}),'unset endpoint blocks enabled adapter');configured=true;enabled=true;await page.reload();await page.waitForFunction(()=>document.querySelector('[data-mv2-value=crypto]')?.textContent.includes('BTC/USD'));
  for(const lang of ['en','zh','my']){
   await page.evaluate(lang=>{document.documentElement.lang=lang;localStorage.setItem('mmhvault_language_v3363',lang);window.dispatchEvent(new Event('mmhvault-language-change'))},lang);
   for(const theme of ['light','dark']){
    await page.evaluate(t=>{document.documentElement.dataset.theme=t;document.body.classList.toggle('light',t==='light');},theme);
    await page.locator('[data-mv2-section=all]').click();
    check((await page.locator('[data-mv2-value=crypto]').textContent()).includes('BTC/USD'),'USD explicit');
    check((await page.locator('[data-mv2-value=gold]').textContent()).includes('XAU/USD'),'gold explicit');
    const attribution=page.locator('[data-mv2112-attribution]');check(await attribution.isVisible(),'overview attribution visible');check(await attribution.getByRole('link',{name:'Data: CoinXview',exact:true}).getAttribute('href')==='https://coinxview.com/'&&await attribution.getByRole('link',{name:'Gold API',exact:true}).getAttribute('href')==='https://gold-api.com/','overview source links');
    const btcWatch=page.locator('[data-watch-id="crypto:BTC"]'),goldWatch=page.locator('[data-watch-id="gold:XAU"]');
    check((await btcWatch.innerText()).includes('CoinXview')&&(await btcWatch.locator('.mv2-watch-price').textContent()).includes('USD'),'watch BTC source and USD');
    check((await goldWatch.innerText()).includes('Gold API'),'watch gold source');
    await btcWatch.locator('.mv2-watch-open').click();
    check(await page.locator('.mv2-quote-hero .mv2-quote-price').innerText().then(x=>x.includes('USD')&&x.includes('100')),'watch detail same BTC quote');
    check(await page.locator('.mv2-detail-row a[href="https://coinxview.com/"]').count()===1,'watch detail source link');
    await page.locator('[data-mv2-section=crypto]').click();
    check((await page.locator('[data-crypto-code=BTC]').innerText()).includes('USD'),'BTC row USD');
    check(await attribution.isVisible()&&await attribution.getByRole('link',{name:'Data: CoinXview',exact:true}).count()===1&&await attribution.getByRole('link',{name:'Gold API',exact:true}).count()===0,'crypto attribution scoped');
    const btcChange=page.locator('[data-crypto-code=BTC] .mv289-change');const actual=await btcChange.textContent();const classes=await btcChange.getAttribute('class');
    assert.ok(classes.split(/\s+/).includes('mv2-down'),JSON.stringify({lang,theme,width,actual,classes}));
    assert.equal(Number(actual.replace(/[^0-9.]/g,'')),Math.abs(board.crypto.quotes.BTC.change24h),JSON.stringify({lang,theme,width,actual,classes}));
    check(actual==='↓ 2.00%','negative change direction and exact UTF-8 label');
    const eth=page.locator('[data-crypto-code=ETH] .mv289-change.mv2-up');
    check(Number((await eth.textContent()).replace(/[^0-9.]/g,''))===3,'positive change');
    const bnb=await page.locator('[data-crypto-code=BNB]').evaluate(row=>({cells:Array.from(row.cells,c=>c.textContent.trim()),changeMarkers:row.querySelectorAll('.mv289-change').length}));
    check(bnb.changeMarkers===0&&bnb.cells.length===4&&bnb.cells[2]==='—',JSON.stringify({check:'missing change stays empty',lang,theme,width,bnb}));
    check(await page.locator('.mv289-crypto-updated').getAttribute('datetime')===new Date(at).toISOString(),'source timestamp preserved');
    await page.locator('[data-crypto-trend=BTC]').click();
    const history=page.locator('dialog.mv275-history-dialog');
    check(await history.isVisible(),'quote history dialog visible');
    check(await history.locator('a[href="https://coinxview.com/"]').count()===1,'history source linked');
    check((await history.locator('.mv295-crypto-quote strong').textContent()).includes('100 USD'),'history same USD quote');
    await history.locator('header button').click();
    await page.locator('[data-mv2-section=gold]').click();
    const goldCard=page.locator('[data-gold-quote=international]');
    const label=await goldCard.locator('.mv2-value').textContent();
    const unit={en:'USD per troy ounce',zh:'美元 / 金衡盎司',my:'USD / troy ounce'}[lang];
    const value=await page.evaluate(({lang,price})=>new Intl.NumberFormat(lang==='zh'?'zh-CN':lang,{maximumSignificantDigits:10}).format(price),{lang,price:board.gold.price});
    check(label===value+' '+unit,JSON.stringify({check:'gold value and localized unit',lang,theme,width,label,expected:value+' '+unit}));
    check(await goldCard.getAttribute('data-gold-availability')==='available','gold available');
    check(await attribution.isVisible()&&await attribution.getByRole('link',{name:'Gold API',exact:true}).count()===1&&await attribution.getByRole('link',{name:'Data: CoinXview',exact:true}).count()===0,'gold attribution scoped');
    await page.locator('.mv284-gold-convert').click();
    const calc=page.locator('.mv286-gold-calc');
    check(await calc.isVisible(),'gold calculator visible');
    check(await calc.locator('[data-gold-calc=time]').getAttribute('datetime')===new Date(at).toISOString(),'calculator same quote timestamp');
    check(await calc.locator('[data-gold-calc=time] a[href="https://gold-api.com/"]').count()===1,'calculator source link');
    await calc.locator('[data-gold-picker=unit]').click();
    await calc.locator('[data-gold-option=gram]').click();
    check(await calc.locator('select[data-gold-calc=unit]').inputValue()==='gram','explicit gram selection');
    await calc.locator('input[data-gold-calc=weight]').fill('2');
    const estimate=await calc.locator('[data-gold-calc=result]').textContent();
    const expected=await page.evaluate(({lang,price})=>new Intl.NumberFormat(lang==='zh'?'zh-CN':lang,{maximumSignificantDigits:10}).format(2/31.1034768*price)+' USD',{lang,price:board.gold.price});
    check(estimate===expected,JSON.stringify({check:'calculator same quote times two grams',estimate,expected,lang,width}));
    await page.locator('[data-mv2-section=gold]').click();
    check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'viewport overflow');
   }
  }
  check(hits===1,'one endpoint read across views and languages');
  check(await page.evaluate(()=>livePrices.BTC.price===999&&goldMarketState.spotUSD===888&&MMH_CRYPTO_SHARED_SOURCE_V296===null),'legacy state untouched');
  // Same-page authoritative withdrawal while a previously opened quote is visible.
  await page.locator('[data-mv2-section=crypto]').click();
  await page.locator('[data-crypto-trend=BTC]').click();
  check(await page.locator('dialog.mv275-history-dialog').isVisible(),'history initially visible before withdrawal');
  const oldHits=hits;board.crypto=null;
  const withdrawalResponse=page.waitForResponse(r=>r.url()===delivery&&r.status()===200);
  await page.evaluate(()=>{window.__mmhQaClockOffset=300001;document.dispatchEvent(new Event('visibilitychange'))});
  await withdrawalResponse;
  await page.waitForFunction(()=>!document.querySelector('dialog.mv275-history-dialog').open);
  check(hits===oldHits+1,'one withdrawal read without reload');
  check(await page.locator('dialog.mv275-history-dialog').textContent()==='','withdrawn quote removed from closed dialog');
  await page.locator('[data-mv2-section=all]').click();
  check(await page.locator('[data-mv2-value=crypto]').textContent()==='—','same-page overview quote withdrawn');
  check(await page.locator('[data-mv2-value=gold]').textContent()!=='—','unrelated gold retained');
  mode='offline';const unavailable=page.waitForResponse(r=>r.url()===delivery&&r.status()===503);await page.reload();await unavailable;await page.waitForFunction(()=>document.querySelector('[data-mv2-value=crypto]')?.textContent==='—');
  check(await page.locator('[data-mv2-value=gold]').textContent()==='—','no legacy fallback in shared display');
  check(await page.locator('[data-mv2112-attribution]').isHidden(),'no attribution for unavailable data');
  check(!(await page.locator('[data-watch-id="crypto:BTC"]').innerText()).includes('CoinXview'),'unavailable watch no source');
  await page.locator('[data-mv2-section=gold]').click();
  await page.locator('.mv284-gold-convert').click();
  check(await page.locator('[data-gold-calc=result]').textContent()==='—','unavailable calculator no estimate');
  check(await page.locator('[data-gold-calc=time] a').count()===0,'unavailable calculator no source link');
  mode='wrong-origin';const wrong=page.waitForEvent('requestfailed',{predicate:r=>r.url()===delivery});await page.reload();await wrong;await page.waitForFunction(()=>document.querySelector('[data-mv2-value=crypto]')?.textContent==='—');check(await page.locator('[data-mv2-value=gold]').textContent()==='—','CORS denial no shared quote or legacy fallback');
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  await context.close();
 }
 console.log(JSON.stringify({passed,sharedEndpointReads:reads,realProviderRequests:0,scope:mainApp?'actual latest-main Market markup and candidate workspace, isolated shell, synthetic quotes':'actual Market workspace, isolated page shell, synthetic quotes'}));
}finally{await browser.close()}

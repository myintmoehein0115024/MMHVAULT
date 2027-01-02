import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium} from 'playwright';

const app=readFileSync(new URL('../app.html',import.meta.url),'utf8');
const url='https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
assert.ok(!/<script\b[^>]*\bsrc=["'][^"']*xlsx@/i.test(app),'XLSX must not be parser-blocking');
assert.equal(app.split(url).length-1,1,'one pinned dependency URL');
const start=app.indexOf('let selectedExcelRows=null;'),end=app.indexOf('/* ===================== V2.8 functional upgrades',start);
assert.ok(start>=0&&end>start);
const code=app.slice(start,end);
const markup=app.slice(app.indexOf('<div class="panel excel-import-v318">'),app.indexOf('<div class="panel">\n<h2>Data Safety'));
assert.ok(markup.includes('aria-live="polite"')&&markup.includes('id="excelImportBtn"'));
const fixture=`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"></head><body>${markup}<script>
let currentSessionUser={id:'fixture-A'},transactions=[],investments=[],autoBindExcel;
window.__mmhSessionEpochV1239=1;
const $=id=>document.getElementById(id),n=Number,esc=x=>String(x).replace(/&/g,'&amp;').replace(/</g,'&lt;');
let authReads=0,refreshes=0,confirmations=0,writes=0,confirmResolver;
const db={auth:{getUser:async()=>{authReads++;return {data:{user:currentSessionUser}}}},from:()=>{writes++;throw Error('No writes allowed in fixture')}};
const loadAll=async()=>{refreshes++;return {ok:true}};
window.mmhVaultConfirmV740=()=>{confirmations++;return new Promise(resolve=>{confirmResolver=resolve})};
function changeOwner(id){currentSessionUser={id};window.__mmhSessionEpochV1239++;window.dispatchEvent(new CustomEvent('mmhvault:config-owner-changed'))}
${code}
window.fixture={selection:()=>selectedExcelRows,counts:()=>({authReads,refreshes,confirmations,writes}),changeOwner,confirm:yes=>confirmResolver(yes)};
</script></body></html>`;
const mockParser=`window.XLSX={read:data=>{const v=new Uint8Array(data)[0];if(v===255)throw Error('invalid <fixture>');return {Sheets:{Transactions:[[null,'Date','Type'],[null,'2027-01-01','Income','Income',null,null,'Wallet',v,'fixture']]}}},utils:{sheet_to_json:s=>s},SSF:{parse_date_code:()=>null}};`;
const browser=await chromium.launch(process.env.MMH_R172_CHROMIUM?{executablePath:process.env.MMH_R172_CHROMIUM,args:['--no-sandbox']}:{});
try {
  const context=await browser.newContext();
  let requestCount=0, pending=[];
  await context.route('**/*',async route=>{
    const target=route.request().url();
    if(target==='https://excel-fixture.test/')return route.fulfill({contentType:'text/html; charset=utf-8',body:fixture});
    if(target!==url)return route.abort();
    requestCount++;
    const response=await new Promise(resolve=>pending.push(resolve));
    if(response==='fail')return route.abort();
    return route.fulfill({contentType:'text/javascript',body:response==='invalid'?'window.XLSX={}':mockParser});
  });
  const page=await context.newPage();
  const input=page.locator('#excelFile'),button=page.locator('#excelImportBtn'),preview=page.locator('#excelPreview');
  const file=(name,v)=>({name,mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from([v])});
  const wait=async f=>{for(let i=0;i<100;i++){if(await f())return;await new Promise(r=>setTimeout(r,25));}throw Error('Fixture condition not reached')};
  const respond=async result=>{await wait(()=>pending.length>0);pending.shift()(result)};
  const selected=async ()=>page.evaluate(()=>window.fixture.selection());
  await page.goto('https://excel-fixture.test/');
  assert.equal(await page.evaluate(()=>document.characterSet),'UTF-8','fixture must decode multilingual app source as UTF-8');
  assert.equal(requestCount,0,'no workbook request at boot');
  await input.setInputFiles(file('first.xlsx',1));await wait(()=>requestCount===1);
  assert.equal(await button.isDisabled(),true);assert.match(await preview.textContent(),/Preparing Excel/);
  await input.setInputFiles(file('new.xlsx',2));assert.equal(requestCount,1,'concurrent selection shares one request');
  await respond('fail');await wait(async()=>/(could not load)/.test(await preview.textContent()));
  assert.equal(await selected(),null);assert.equal(await input.inputValue(),'');assert.equal(await button.isDisabled(),true);
  await input.setInputFiles(file('new.xlsx',2));await wait(()=>requestCount===2);
  await respond('invalid');await wait(async()=>/(could not load)/.test(await preview.textContent()));
  // Retry same file after loader failure and change owner while request pending.
  await input.setInputFiles(file('new.xlsx',2));await wait(()=>requestCount===3);
  await page.evaluate(()=>window.fixture.changeOwner('fixture-B'));
  await respond('ok');await wait(()=>page.evaluate(()=>typeof window.XLSX?.read==='function'));
  assert.equal(await selected(),null);assert.equal(await preview.isVisible(),false);assert.equal(await button.isDisabled(),true);
  await input.setInputFiles(file('new.xlsx',2));await wait(async()=>!!(await selected()));
  assert.equal(requestCount,3,'loaded library reused');assert.equal((await selected()).allTx[0].to_amount,2);
  assert.equal((await selected()).owner,'fixture-B');assert.equal(await button.isDisabled(),false);
  // No stale previous preview while a new file is being read.
  await page.evaluate(()=>{window.settleSlow=null;void handleExcelFile({name:'slow.xlsx',arrayBuffer:()=>new Promise(r=>window.settleSlow=r)})});
  await wait(()=>page.evaluate(()=>!!window.settleSlow));
  assert.equal(await selected(),null);assert.equal(await button.isDisabled(),true);
  await input.setInputFiles(file('latest.xlsx',3));await wait(async()=>(await selected())?.fileName==='latest.xlsx');
  await page.evaluate(()=>window.settleSlow(new Uint8Array([9]).buffer));await page.evaluate(()=>new Promise(r=>setTimeout(r,0)));
  assert.equal((await selected()).allTx[0].to_amount,3);
  // Clear while reading; completion must not recreate the preview.
  await page.evaluate(()=>{window.settleSlow=null;void handleExcelFile({name:'slow.xlsx',arrayBuffer:()=>new Promise(r=>window.settleSlow=r)})});await wait(()=>page.evaluate(()=>!!window.settleSlow));
  await page.getByRole('button',{name:'Clear',exact:true}).click();
  await page.evaluate(()=>window.settleSlow(new Uint8Array([9]).buffer));await page.evaluate(()=>new Promise(r=>setTimeout(r,0)));
  assert.equal(await selected(),null);assert.equal(await preview.isVisible(),false);
  // Mock parse errors use text only and reselect is allowed.
  await input.setInputFiles(file('bad.xlsx',255));await wait(async()=>/invalid <fixture>/.test(await preview.textContent()));
  assert.equal(await preview.locator('fixture').count(),0);assert.equal(await input.inputValue(),'');assert.equal(await button.isDisabled(),true);
  await page.evaluate(()=>document.documentElement.lang='zh-CN');
  // Network traffic is already fully intercepted. Inject the browser's signal
  // explicitly: headless context offline emulation did not reliably update it.
  await page.evaluate(()=>Object.defineProperty(navigator,'onLine',{configurable:true,value:false}));
  assert.equal(await page.evaluate(()=>navigator.onLine),false);
  await input.setInputFiles(file('offline.xlsx',1));
  // The offline branch is synchronous; report the observed text on failure.
  assert.equal(await preview.textContent(),'当前处于离线状态，请联网后重新选择工作簿。');assert.equal(requestCount,3);
  assert.equal(await selected(),null);assert.equal(await input.inputValue(),'');assert.equal(await button.isDisabled(),true);
  await page.evaluate(()=>{delete navigator.onLine;document.documentElement.lang='my'});
  assert.equal(await page.evaluate(()=>navigator.onLine),true);
  await page.evaluate(()=>{window.settleSlow=null;void handleExcelFile({name:'slow.xlsx',arrayBuffer:()=>new Promise(r=>window.settleSlow=r)})});
  await wait(()=>page.evaluate(()=>!!window.settleSlow));assert.match(await preview.textContent(),/ပြင်ဆင်/);
  await page.evaluate(()=>window.settleSlow(new Uint8Array([4]).buffer));await wait(async()=>!!(await selected()));
  // Confirm boundary: switching workbooks while confirmation awaits may not write.
  await button.click();await wait(async()=>(await page.evaluate(()=>window.fixture.counts())).confirmations===1);
  await input.setInputFiles(file('replacement.xlsx',5));await wait(async()=>(await selected())?.fileName==='replacement.xlsx');
  await page.evaluate(()=>window.fixture.confirm(true));await page.evaluate(()=>new Promise(r=>setTimeout(r,0)));
  assert.deepEqual(await page.evaluate(()=>window.fixture.counts()),{authReads:1,refreshes:1,confirmations:1,writes:0});
  assert.equal(requestCount,3);
  console.log('PASS R172 isolated Chromium: no startup request, shared loader, network and malformed-library retry, owner/epoch and Clear isolation, latest file, safe error text, offline, three-locale messages, stale confirmation, no writes');
  await context.close();
}finally{await browser.close()}

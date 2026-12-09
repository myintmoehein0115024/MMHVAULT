// Offline standalone browser acceptance. Run only in an available local Chromium.
// No navigation to remote sites, no provider credentials, no cloud operation.
import {chromium} from 'playwright';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const html=readFileSync('tests/m004-category-selection-offline.html','utf8');
assert.equal(createHash('sha1').update('blob '+Buffer.byteLength(html)+'\0').update(html).digest('hex'),'2f61a4a67a9a7012736026055089799168a7ffb5');
const browser=await chromium.launch({headless:true});let passed=0;
const check=(v,m)=>{assert.ok(v,m);passed++};
try{
 for(const [width,height] of [[320,568],[390,844],[768,1024],[1440,900]])for(const colorScheme of ['light','dark']){
  const page=await browser.newPage({viewport:{width,height},colorScheme});const errors=[],requests=[];
  try{
   page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(r.url()));
   await page.route('**/*',r=>r.abort());
   await page.setContent(html);await page.waitForFunction(()=>document.querySelector('#status')?.textContent.includes('Verified simulated snapshot'));
   const loc=id=>page.locator('#'+id),ready=()=>page.waitForFunction(()=>document.querySelector('#status')?.textContent.includes('Verified simulated snapshot'));
   check(await loc('tx-add').isDisabled(),'explicit transaction selection');
   check(await loc('manage-archive').isDisabled(),'explicit category selection');
   await loc('manage-existing').selectOption('breakfast');await loc('manage-rename-name').fill('Morning meal');await loc('manage-rename').click();await ready();
   check((await loc('tx-path').innerText()).includes('Morning meal / Coffee'),'rename');
   await loc('tx-path').selectOption('coffee');await loc('manage-archive').click();await ready();
   check(await loc('tx-path').inputValue()===''&&await loc('tx-add').isDisabled(),'archive clears selection');
   check(!(await loc('tx-path').innerText()).includes('Morning meal'),'archive hides descendants');
   await loc('manage-restore').click();await ready();check(await loc('tx-add').isDisabled()&&(await loc('tx-path').innerText()).includes('Morning meal / Coffee'),'restore without auto select');
   await loc('tx-path').selectOption('coffee');await loc('tx-amount').fill('10');await loc('tx-add').click();await ready();
   check((await loc('summary').innerText()).includes('4,210'),'transaction rollup');
   check((await loc('tx-history').textContent()).includes('Dining / Breakfast / Coffee')&&(await loc('tx-history').textContent()).includes('Dining / Morning meal / Coffee'),'history labels');
   await loc('tx-root').selectOption('Shopping');check(await loc('tx-path').inputValue()===''&&await loc('tx-add').isDisabled(),'root change');
   for(const tab of ['budget','analyze','future']){await page.locator('[data-tab="'+tab+'"]').click();check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'layout '+tab)}
   await loc('currency').selectOption('USD');await ready();check((await loc('summary').innerText()).includes('USD'),'currency');
   await loc('stale').click();await page.waitForFunction(()=>document.querySelector('#status')?.textContent.includes('Parent budget has changed'));check(await loc('manage-existing').isDisabled()&&await loc('tx-add').isDisabled(),'stale locked');
   await loc('reset').click();await ready();check((await loc('summary').innerText()).includes('4,200')&&await loc('tx-add').isDisabled(),'reset');
   check(errors.length===0&&requests.length===0,'offline no errors or network');
  }finally{await page.close()}
 }
}finally{await browser.close()}
console.log('PASS '+passed+' offline Chromium checks');

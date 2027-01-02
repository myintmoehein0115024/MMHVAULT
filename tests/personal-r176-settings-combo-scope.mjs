import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
const app=readFileSync('app.html','utf8');
const script=app.match(/<script id="mmhvault-personal-settings-combo-v272-js">([\s\S]*?)<\/script>/)?.[1];
assert.ok(script,'actual Settings combo script');
new Function(script);
const original=script.replace(
 /  let general=\$\('stPage_general'\);\n[\s\S]*?\}\)\.observe\(root,\{childList:true,subtree:true,attributes:true,attributeFilter:\['hidden','class'\]\}\);/,
 "  new MutationObserver(init).observe(root,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','class']});"
).replace("if(!page){refresh();return}if(typeof HTMLDialogElement", "if(!page||typeof HTMLDialogElement");
assert.notEqual(original,script);
const general='<section id="stPage_general" class="st-page"><label><span>¤</span><span>Currency</span><select id="stPref_currency"><option value="THB">THB</option><option value="USD">USD</option><option value="MMK">MMK</option></select></label><label><span>Aa</span><span>Font style</span><select id="stPref_fontV265"><option value="system">System</option><option value="serif">Serif</option></select></label></section>';
const markup='<!DOCTYPE html><html lang="en"><meta charset="UTF-8"><body><section id="settings" class="page active">'+general+'<section id="stPage_sessions" class="st-page" hidden><div id="elsewhere"></div></section></section></body></html>';
const browser=await chromium.launch(process.env.MMH_R176_CHROMIUM?{executablePath:process.env.MMH_R176_CHROMIUM,args:['--no-sandbox']}:{});
try{
 for(const mobile of [false,true]){
  const ctx=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1440,height:900},isMobile:mobile,hasTouch:mobile});
  try{
   const page=await ctx.newPage();await page.route('**/*',r=>r.abort());
   async function setup(source){
    await page.setContent(markup);
    await page.evaluate(()=>{
     window.readsR176=0;
     const d=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'selectedOptions');
     Object.defineProperty(HTMLSelectElement.prototype,'selectedOptions',{...d,get(){if(this.id==='stPref_currency'||this.id==='stPref_fontV265')window.readsR176++;return d.get.call(this)}});
     window.settleR176=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    });
    await page.addScriptTag({content:source});
    await page.evaluate(()=>settleR176());
   }
   async function unrelated(){
    return page.evaluate(async()=>{
     const panel=document.getElementById('stPage_sessions'),host=document.getElementById('elsewhere');
     document.getElementById('stPage_general').hidden=true;panel.hidden=false;await settleR176();window.readsR176=0;
     for(let j=0;j<4;j++){
      const fragment=document.createDocumentFragment();
      for(let i=0;i<100;i++){const n=document.createElement('div');n.textContent='Synthetic status '+i;fragment.append(n)}
      host.replaceChildren(fragment);host.classList.toggle('updated');host.firstChild.hidden=j%2===0;await settleR176();
     }
     return window.readsR176;
    });
   }
   await setup(original);const before=await unrelated();assert.ok(before>=8,'baseline refreshes both controls');
   await page.close();
   // New document so original listeners and instrumented prototype cannot leak.
   const next=await ctx.newPage();await next.route('**/*',r=>r.abort());
   await next.setContent(markup);
   await next.evaluate(()=>{
    window.readsR176=0;const d=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'selectedOptions');
    Object.defineProperty(HTMLSelectElement.prototype,'selectedOptions',{...d,get(){if(this.id==='stPref_currency'||this.id==='stPref_fontV265')window.readsR176++;return d.get.call(this)}});
    window.settleR176=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   });
   await next.addScriptTag({content:script});await next.evaluate(()=>settleR176());
   const after=await next.evaluate(async()=>{
    const host=document.getElementById('elsewhere'),panel=document.getElementById('stPage_sessions');
    document.getElementById('stPage_general').hidden=true;panel.hidden=false;await settleR176();window.readsR176=0;
    for(let j=0;j<4;j++){const fragment=document.createDocumentFragment();for(let i=0;i<100;i++){const n=document.createElement('div');n.textContent='Synthetic status '+i;fragment.append(n)}host.replaceChildren(fragment);host.classList.toggle('updated');host.firstChild.hidden=j%2===0;await settleR176()}
    return window.readsR176;
   });
   assert.equal(after,0,'no General caption reads for unrelated subpage updates');
   await next.evaluate(async()=>{document.getElementById('stPage_general').hidden=false;document.getElementById('stPage_sessions').hidden=true;await settleR176()});
   const currency=next.locator('#stPref_currency + button'),font=next.locator('#stPref_fontV265 + button'),dialog=next.locator('#stComboV272');
   assert.equal(await currency.count(),1);assert.equal(await font.count(),1);
   await next.evaluate(async()=>{const s=document.getElementById('stPref_currency');s.value='USD';window.mmhRefreshSettingsCombosV272();await settleR176()});
   assert.match(await currency.innerText(),/USD/);
   await currency.click();
   await next.locator('#stComboSearchV272').fill('MMK');
   assert.equal(await dialog.locator('button[data-st-choice-v272]').count(),1);
   await dialog.locator('button[data-st-choice-v272="MMK"]').click();
   assert.equal(await next.locator('#stPref_currency').inputValue(),'MMK');
   assert.match(await currency.innerText(),/MMK/);
   await next.evaluate(async()=>{const s=document.getElementById('stPref_currency');s.selectedOptions[0].textContent='Myanmar kyat';s.parentElement.children[1].textContent='币种';document.documentElement.lang='zh';document.dispatchEvent(new Event('mmhvault-language-change'));await settleR176()});
   assert.match(await currency.getAttribute('aria-label'),/币种: Myanmar kyat/);
   await currency.click();assert.equal(await next.locator('#stComboSearchV272').getAttribute('placeholder'),'币种代码或名称');
   await next.evaluate(async()=>{document.getElementById('stPage_general').hidden=true;await settleR176()});
   assert.equal(await dialog.evaluate(e=>e.open),false,'hidden General closes popup');
   await next.evaluate(async()=>{document.getElementById('stPage_general').hidden=false;document.documentElement.lang='my';document.dispatchEvent(new Event('mmhvault-language-change'));await settleR176()});
   await currency.click();assert.equal(await next.locator('#stComboSearchV272').getAttribute('placeholder'),'ငွေကြေးကုဒ် သို့မဟုတ် အမည်');
   await next.evaluate(async()=>{document.getElementById('settings').classList.remove('active');await settleR176()});
   assert.equal(await dialog.evaluate(e=>e.open),false,'leaving Settings closes popup');
   await next.evaluate(async()=>{document.getElementById('settings').classList.add('active');await settleR176()});
   await font.click();await dialog.locator('button[data-st-choice-v272="serif"]').click();assert.equal(await next.locator('#stPref_fontV265').inputValue(),'serif');
   await currency.click();await next.evaluate(async()=>{document.getElementById('stPref_currency').disabled=true;await settleR176()});
   assert.equal(await dialog.evaluate(e=>e.open),false);assert.equal(await currency.isDisabled(),true);
   await next.evaluate(async()=>{const s=document.getElementById('stPref_currency'),replacement=s.cloneNode(true);replacement.disabled=false;s.replaceWith(replacement);await settleR176()});
   assert.equal(await next.locator('#stPage_general .st-combo-trigger-v272').count(),2,'replace select removes old trigger');
   await currency.click();await next.evaluate(async()=>{document.getElementById('stPage_general').remove();await settleR176()});
   assert.equal(await dialog.evaluate(e=>e.open),false,'remove General closes popup');
   await next.evaluate(async markup=>{document.getElementById('settings').insertAdjacentHTML('afterbegin',markup);await settleR176()},general);
   assert.equal(await next.locator('#stPage_general .st-combo-trigger-v272').count(),2,'remount enhances controls once');
   await currency.click();
   await next.evaluate(async()=>{window.dispatchEvent(new Event('mmhvault:config-owner-changed'));await settleR176()});
   assert.equal(await dialog.evaluate(e=>e.open),false,'owner event closes popup');
   console.log('PASS R176 '+(mobile?'mobile':'desktop')+': 4 synthetic batches of 100 status rows; General caption reads '+before+' -> '+after+'; selection, EN/ZH/MY, navigation, disabled, remount and owner close preserved');
  }finally{await ctx.close()}
 }
}finally{await browser.close()}

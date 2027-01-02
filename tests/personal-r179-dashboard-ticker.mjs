import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {createRequire} from 'node:module';
const app=readFileSync('app.html','utf8');
const source=app.match(/function ensureSeamlessTransactionFlowV710\(\)\{[\s\S]*?(?=let dashboardRenderTimerV790=)/)?.[0];
assert.ok(source);new Function(source);
const original=source.replace(/ \/\/ R179: retain only[\s\S]*?\n const stop=/,' const stop=')
 .replace('   clearTape();\n','')
 .replace("   syncTape();\n   if(track){","   const track=document.querySelector('#mmhPremiumDashboardV500 .pf-tx-track-v620');\n   if(track){\n     const viewport=track.closest('.pf-tx-viewport-v620');\n     const first=track.querySelector('.pf-tx-set-v620');")
 .replace('state.offset=0;measureDirty=true;','state.offset=0;')
 .replace('     if(measureDirty||!resize){height=first?.getBoundingClientRect().height||0;measureDirty=false;}\n     const h=height;','     const h=first?.getBoundingClientRect().height||0;')
 .replace(/ \/\/ Stop before the destination paint[^\n]*\n window.addEventListener\('mmhvault:page-presented-r165'[^\n]*\n/,'');
assert.notEqual(source,original);
function fixture(code,{observer=true}={}){
 let active=true,clock=0,id=0,queries=0,reads=0,observerCallback=null,observed=null,disconnects=0;
 const handlers={},docHandlers={},frames=new Map(),media={matches:false,addEventListener:(n,f)=>handlers.motion=f};
 function tape(h=30,signature='same'){const first={isConnected:true,h,getBoundingClientRect(){reads++;return {height:this.h}}},viewport={isConnected:true},track={isConnected:true,firstElementChild:first,parentElement:viewport,dataset:{flowSignature:signature},style:{},closest:()=>viewport,querySelector:()=>first};return {first,viewport,track}}
 let current=tape();
 const document={hidden:false,querySelector(){queries++;return current?.track},addEventListener:(n,f)=>docHandlers[n]=f};
 const window={innerWidth:390,matchMedia:()=>media,addEventListener:(n,f)=>handlers[n]=f};
 const c={window,document,pageActive:()=>active,performance:{now:()=>clock},requestAnimationFrame:f=>{frames.set(++id,f);return id},cancelAnimationFrame:i=>frames.delete(i)};
 if(observer)c.ResizeObserver=class{constructor(f){observerCallback=f}observe(e){observed=e}disconnect(){observed=null;disconnects++}};
 runInNewContext(code+'\nensureSeamlessTransactionFlowV710();',c);
 const state=window.__mmhTxFlowV710;
 const frame=()=>{clock+=16;const pending=[...frames.values()];frames.clear();pending.forEach(f=>f(clock))};
 const advance=n=>{for(let i=0;i<n;i++)frame()};
 advance(120);const steady={queries,reads,offset:state.offset,transform:current.track.style.transform};
 current.first.h=10;observerCallback?.();frame();const shrunk={offset:state.offset,transform:current.track.style.transform};assert.ok(state.offset<10);
 current.track.isConnected=false;current=tape(18,'same');frame();const replaced={offset:state.offset,transform:current.track.style.transform};assert.equal(observed===current.first,observer&&code===source);
 current.track.dataset.flowSignature='changed';frame();const changed={offset:state.offset,transform:current.track.style.transform};
 active=false;handlers['mmhvault:page-presented-r165']?.();const queuedAtPresent=frames.size;frame();assert.equal(frames.size,0);
 const idleReads=reads;advance(10);assert.equal(reads,idleReads);
 if(code===source&&observer)assert.equal(observed,null);
 active=true;handlers['mmhvault:page-visible']();frame();assert.equal(frames.size,1);assert.ok(current.track.style.transform);
 document.hidden=true;docHandlers.visibilitychange();assert.equal(frames.size,0);
 document.hidden=false;docHandlers.visibilitychange();frame();media.matches=true;handlers.motion();assert.equal(frames.size,0);media.matches=false;handlers.motion();frame();handlers.pagehide();assert.equal(frames.size,0);
 return {steady,shrunk,replaced,changed,queuedAtPresent};
}
const before=fixture(original),after=fixture(source),fallback=fixture(source,{observer:false});
assert.equal(before.steady.queries,120);assert.equal(before.steady.reads,120);
assert.equal(after.steady.queries,1);assert.equal(after.steady.reads,1);
assert.equal(fallback.steady.reads,120);assert.equal(fallback.steady.queries,1);
for(const key of ['offset','transform'])assert.equal(before.steady[key],after.steady[key]);
for(const key of ['shrunk','replaced','changed'])assert.deepEqual(before[key],after[key]);
assert.equal(before.queuedAtPresent,1);assert.equal(after.queuedAtPresent,0);
console.log('PASS R179 VM: 120 stable tape DOM queries/height reads -> 1/1, same animation, resize/replacement, immediate navigation stop and no ResizeObserver fallback regression');
if(!process.argv.includes('--vm-only')){
 const {chromium}=createRequire(import.meta.url)('playwright');const browser=await chromium.launch();
 try{
  for(const mobile of [false,true]){
   const ctx=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1440,height:900},isMobile:mobile,hasTouch:mobile});
   try{
    async function check(code){
     const page=await ctx.newPage();await page.route('**/*',r=>r.abort());
     try{await page.setContent('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><section id="dashboard"><div id="mmhPremiumDashboardV500"></div></section><section id="transactions"></section>');
     return await page.evaluate(async ({code})=>{
      const host=document.getElementById('mmhPremiumDashboardV500');
      const install=(h,sig)=>{host.innerHTML='<div class="pf-tx-viewport-v620"><div class="pf-tx-track-v620" data-flow-signature="'+sig+'"><div class="pf-tx-set-v620" style="height:'+h+'px"></div><div class="pf-tx-set-v620" style="height:'+h+'px"></div></div></div>';return host.firstElementChild.firstElementChild};
      let track=install(40,'one'),clock=performance.now(),active=true,queries=0,reads=0,seq=0;const frames=new Map();
      const nativeFrame=window.requestAnimationFrame.bind(window),nativeCancel=window.cancelAnimationFrame.bind(window),nativeQuery=document.querySelector.bind(document),nativeRect=Element.prototype.getBoundingClientRect;
      document.querySelector=s=>{if(s==='#mmhPremiumDashboardV500 .pf-tx-track-v620')queries++;return nativeQuery(s)};
      Element.prototype.getBoundingClientRect=function(){if(this.classList.contains('pf-tx-set-v620'))reads++;return nativeRect.call(this)};
      window.requestAnimationFrame=f=>{frames.set(++seq,f);return seq};window.cancelAnimationFrame=i=>frames.delete(i);
      window.pageActive=()=>active;
      // Isolated page is reset between baseline and candidate; use actual ResizeObserver delivery.
      const settle=()=>new Promise(r=>nativeFrame(()=>nativeFrame(r)));
      const tick=()=>{clock+=16;const fs=[...frames.values()];frames.clear();fs.forEach(f=>f(clock))};
      const ensure=(v,msg)=>{if(!v)throw Error(msg)};
      (0,eval)(code+'\nensureSeamlessTransactionFlowV710();');
      tick();await settle();tick();await settle();const startQueries=queries,startReads=reads;
      for(let i=0;i<120;i++)tick();const steady={queries:queries-startQueries,reads:reads-startReads,offset:window.__mmhTxFlowV710.offset};
      track.firstElementChild.style.height='7px';await settle();tick();ensure(window.__mmhTxFlowV710.offset<7,'resize wrap');
      track=install(11,'two');tick();ensure(window.__mmhTxFlowV710.offset<1,'replacement signature reset');ensure(track.style.transform.includes('translate3d'),'new mounted tape animated');
      active=false;window.dispatchEvent(new CustomEvent('mmhvault:page-presented-r165',{detail:{page:'transactions'}}));const queued=frames.size;tick();ensure(frames.size===0,'stopped when leaving dashboard');
      const old=queries;for(let i=0;i<10;i++)tick();ensure(queries===old,'no hidden work');
      active=true;window.dispatchEvent(new Event('mmhvault:page-visible'));tick();ensure(frames.size===1,'restart on dashboard');
      window.dispatchEvent(new Event('pagehide'));ensure(frames.size===0,'pagehide stopped');
      const result={steady,queued};document.querySelector=nativeQuery;Element.prototype.getBoundingClientRect=nativeRect;window.requestAnimationFrame=nativeFrame;window.cancelAnimationFrame=nativeCancel;return result;
     },{code});}finally{await page.close()}
    }
    const old=await check(original),next=await check(source);
    assert.equal(old.steady.queries,120);assert.equal(old.steady.reads,120);
    assert.equal(next.steady.queries,0);assert.equal(next.steady.reads,0);
    assert.equal(old.queued,1);assert.equal(next.queued,0);
    console.log('PASS R179 '+(mobile?'mobile':'desktop')+' browser fixture: '+old.steady.reads+' -> '+next.steady.reads+' steady layout reads; actual ResizeObserver wrap, replacement and navigation stop');
   }finally{await ctx.close()}
  }
 }finally{await browser.close()}
}

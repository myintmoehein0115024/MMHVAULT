// V2.0.117 isolated auth-to-workspace source logic; simulated browser geometry, no real device or network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const app=fs.readFileSync('app.html','utf8');
const source=app.match(/<script id="mmhIPhoneStandaloneLayoutV2">([\s\S]*?)<\/script>/)[1];
const diagnostic=app.match(/<script id="mmhIOSLayoutCheckV2">([\s\S]*?)<\/script>/)[1];
function scenario({iphone=true,standalone=true,width=390,screenHeight=844,large=764,inner=764,visual=764,clickable=844,scale=1,offset=0,focus=false,auth=false,landscape=false,overlay=false,count=6,small=large,loginHeight=0}={}){
 const values=new Map(),attributes=new Map(),classes=new Set(),queue=[],events={};
 let id=0,authActive=auth||loginHeight>0;
 const root={classList:{add:k=>classes.add(k),remove:k=>classes.delete(k),contains:k=>classes.has(k)},style:{setProperty:(k,v)=>values.set(k,v),removeProperty:k=>values.delete(k)},setAttribute:(k,v)=>attributes.set(k,v),removeAttribute:k=>attributes.delete(k)};
 const height=()=>classes.has('mmh-iphone-pwa-full-v2')?parseFloat(values.get('--mmh-ios-shell-height')||large):inner;
 const box=()=>({top:height()-86,bottom:height(),height:86,width});
 const buttons=Array.from({length:count},(_,i)=>({getClientRects:()=>[1],getBoundingClientRect:()=>({left:i*width/6,top:height()-86,width:width/6,height:52}),contains:x=>x===i+1}));
 const nav={getClientRects:()=>[1],querySelectorAll:()=>buttons,getBoundingClientRect:box};
 const body={classList:{contains:k=>k==='mmh-workspace-active'&&!authActive||k==='auth-page-active'&&authActive},append(){},getBoundingClientRect:()=>({height:authActive&&loginHeight?loginHeight:height(),bottom:authActive&&loginHeight?loginHeight:height()})};
 const doc={documentElement:root,body,activeElement:{matches:()=>focus},createElement:()=>{const style={};return {setAttribute(){},style,getBoundingClientRect:()=>({height:style.cssText?.includes('100svh')?small:large})}},querySelectorAll:()=>overlay?[{getClientRects:()=>[1]}]:[],getElementById:()=>nav,elementFromPoint:(x,y)=>y<clickable?Math.floor(x/(width/6))+1:null,addEventListener:(k,f)=>events[k]=f};
 const window={screen:{width,height:screenHeight},visualViewport:{height:visual,scale,offsetTop:offset,addEventListener:(k,f)=>events['vv:'+k]=f},addEventListener:(k,f)=>events[k]=f};
 const context={document:doc,window,navigator:{userAgent:iphone?'iPhone':'Android',standalone},innerWidth:width,innerHeight:inner,matchMedia:q=>({matches:q.includes('display-mode')?standalone:!landscape}),CSS:{supports:()=>true},getComputedStyle:()=>({visibility:'visible'}),requestAnimationFrame:f=>{queue.push(f);return ++id},MutationObserver:class{observe(){}}};
 vm.runInNewContext(source,context);
 let steps=0;while(queue.length){if(++steps>50)throw Error('runaway layout scheduling');queue.shift()()}
 if(loginHeight){authActive=false;events['mmhvault:page-visible']();while(queue.length){if(++steps>80)throw Error('runaway transition');queue.shift()()}}
 return {mode:attributes.get('data-mmh-ios-layout-v2116')||'native',height:height(),steps};
}
const cases=[
 [{},'screen',844],[{clickable:764},'large',764],[{clickable:650},'native',764],[{screenHeight:764},'large',764],[{screenHeight:950},'large',764],[{visual:550},'large',764],[{scale:1.2},'native',764],[{offset:10},'native',764],[{focus:true},'native',764],[{auth:true},'native',764],[{landscape:true},'native',764],[{iphone:false},'native',764],[{standalone:false},'native',764],[{overlay:true},'large',764],[{count:5},'large',764],[{small:844},'auth',844],[{loginHeight:844},'auth',844],[{loginHeight:844,clickable:764},'large',764],[{loginHeight:844,focus:true},'native',764],[{loginHeight:844,scale:1.2},'native',764],[{small:950},'screen',844],[{small:844,overlay:true},'large',764]
];
for(const [opts,mode,height] of cases){const got=scenario(opts);assert.equal(got.mode,mode,JSON.stringify(opts));assert.equal(got.height,height,JSON.stringify(opts))}
assert(diagnostic.includes("document.addEventListener('click',e=>"));assert(diagnostic.includes('.wv-mobile-brand-v2'));assert(diagnostic.includes('taps===5'));assert(!diagnostic.includes('e.isPrimary'));
console.log('PASS: 22 simulated iPhone layout/transition cases and four diagnostic source checks; no physical device verification');


assert(diagnostic.includes('mmh:ios-layout-diagnostic'));assert(diagnostic.includes('login height'));assert(diagnostic.includes('layout check 118'));assert(!diagnostic.includes('if(!enabled&&!standalone())return'));assert(app.includes("iOS layout check · 118"));assert(app.includes("check.id='mmhIOSLayoutDiagnosticV2117'"));

 // Real browser engine, synthetic isolated workspace and screen geometry; not installed iOS.
if(process.env.MMH_PWA_BROWSER){
 const kind=process.env.MMH_PWA_BROWSER;
 assert(['chromium','webkit'].includes(kind));
 const playwright=await import('playwright');
 const browser=await playwright[kind].launch({headless:true});
 const css=app.match(/<style id="mmhIOSMobileViewportV2">([\s\S]*?)<\/style>/)[1];
 const baseCSS='*{box-sizing:border-box}html,body{margin:0;width:100%;height:100dvh}body{--mmh-mobile-nav-total:86px;--mmh-mobile-nav-pad:34px;--mmh-mobile-header-total:60px;position:relative}#header{position:fixed;inset:0 0 auto;height:60px;touch-action:manipulation}main.wrap{position:fixed;inset:60px 0 86px}#bottomNav{position:fixed;inset:auto 0 0;height:86px;display:grid;grid-template-columns:repeat(6,minmax(0,1fr));padding-bottom:34px;background:#ddd;z-index:10}#bottomNav button{min-width:0;touch-action:manipulation}';
 try{
  for(const c of [{width:390,height:764,screen:844,standalone:true},{width:430,height:852,screen:932,standalone:true},{width:390,height:844,screen:844,standalone:true},{width:390,height:764,screen:844,standalone:false}]){
   const context=await browser.newContext({viewport:{width:c.width,height:c.height},screen:{width:c.width,height:c.screen},isMobile:true,hasTouch:true,userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'});
   await context.route('**/*',route=>route.abort());
   const page=await context.newPage();
   const errors=[];page.on('pageerror',e=>errors.push(String(e)));
   try{
    await page.setContent('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+baseCSS+css+'</style><body class="mmh-workspace-active"><header id="header"><span class="wv-mobile-brand-v2" style="display:inline-block;padding:12px">MMHVAULT</span><button id="other" style="float:right">Other</button></header><main class="wrap"><input id="field" aria-label="Test input"></main><nav id="bottomNav" class="bottom-nav">'+Array.from({length:6},(_,i)=>'<button type="button" data-index="'+i+'">'+i+'</button>').join('')+'</nav></body>');
    await page.evaluate(c=>{
      Object.defineProperty(navigator,'standalone',{configurable:true,value:c.standalone});
      Object.defineProperty(screen,'width',{configurable:true,value:c.width});
      Object.defineProperty(screen,'height',{configurable:true,value:c.screen});
      window.testHits=[];
      document.querySelectorAll('#bottomNav button').forEach(b=>b.addEventListener('click',()=>window.testHits.push(Number(b.dataset.index))));
    },c);
    await page.addScriptTag({content:source});
    await page.addScriptTag({content:diagnostic});
    await page.waitForFunction(()=>document.readyState==='complete');
    if(c.standalone)await page.waitForFunction(()=>document.documentElement.getAttribute('data-mmh-ios-layout-v2116')==='large');
    const geometry=await page.evaluate(()=>{const body=document.body.getBoundingClientRect(),nav=document.getElementById('bottomNav').getBoundingClientRect();return {body:body.height,bottom:nav.bottom,viewport:innerHeight,mode:document.documentElement.getAttribute('data-mmh-ios-layout-v2116'),hits:[...document.querySelectorAll('#bottomNav button')].every(b=>{const r=b.getBoundingClientRect(),e=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return b.contains(e)})}});
    assert.equal(geometry.mode,c.standalone?'large':null,JSON.stringify(c));
    assert(Math.abs(geometry.bottom-geometry.viewport)<=2,JSON.stringify(geometry));
    assert(geometry.hits,JSON.stringify(geometry));
    for(let i=0;i<6;i++)await page.locator('#bottomNav button').nth(i).click();
    assert.deepEqual(await page.evaluate(()=>window.testHits),[0,1,2,3,4,5]);
    if(c.standalone){
     const panel=page.locator('#mmhIOSLayoutCheckPanelV2');
     assert.equal(await panel.isVisible(),false);
     for(let i=0;i<5;i++)await page.locator('#other').click();
     assert.equal(await panel.isVisible(),false);
     for(let i=0;i<5;i++)await page.locator('.wv-mobile-brand-v2').click();
     await panel.waitFor({state:'visible'});
     assert((await panel.textContent()).includes('hit YYYYYY'));
     assert((await panel.textContent()).includes('login height'));
     await page.evaluate(()=>window.dispatchEvent(new Event('mmh:ios-layout-diagnostic')));
     await panel.waitFor({state:'hidden'});
     await page.evaluate(()=>window.dispatchEvent(new Event('mmh:ios-layout-diagnostic')));
     await panel.waitFor({state:'visible'});
     for(let i=0;i<5;i++)await page.locator('.wv-mobile-brand-v2').click();
     await panel.waitFor({state:'hidden'});
     await page.locator('#field').focus();
     await page.waitForFunction(()=>!document.documentElement.classList.contains('mmh-iphone-pwa-full-v2'));
     await page.locator('#field').blur();
     await page.waitForFunction(()=>document.documentElement.getAttribute('data-mmh-ios-layout-v2116')==='large');
     await page.evaluate(()=>document.body.classList.add('auth-page-active'));
     await page.waitForFunction(()=>!document.documentElement.classList.contains('mmh-iphone-pwa-full-v2'));
     await page.evaluate(()=>{document.body.classList.remove('auth-page-active');window.dispatchEvent(new Event('mmhvault:page-visible'));});
     await page.waitForFunction(()=>document.documentElement.getAttribute('data-mmh-ios-layout-v2116')==='large');
    }else{
     const panel=page.locator('#mmhIOSLayoutCheckPanelV2');
     assert.equal(await panel.count(),1);
     assert.equal(await panel.isVisible(),false);
     await page.evaluate(()=>window.dispatchEvent(new Event('mmh:ios-layout-diagnostic')));
     await panel.waitFor({state:'visible'});
     assert((await panel.textContent()).includes('layout check 118'));
     assert((await panel.textContent()).includes('mode browser'));
     assert((await panel.textContent()).includes('root rect'));
     await page.evaluate(()=>window.dispatchEvent(new Event('mmh:ios-layout-diagnostic')));
     await panel.waitFor({state:'hidden'});
     await page.evaluate(()=>{document.body.classList.add('auth-page-active');window.dispatchEvent(new Event('mmh:ios-layout-diagnostic'));});
     assert.equal(await panel.isVisible(),false);
    }
    assert.deepEqual(errors,[]);
   }finally{await context.close()}
  }
  console.log('PASS: '+kind+' 4 isolated mobile browser contexts; six navigation targets, diagnostic click toggle, focus/auth and browser exclusion. Screen geometry simulated; no physical iOS verification.');
 }finally{await browser.close()}
}

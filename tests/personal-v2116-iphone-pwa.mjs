// V2.0.116 isolated actual source logic; simulated browser geometry, no real device or network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const app=fs.readFileSync('app.html','utf8');
const source=app.match(/<script id="mmhIPhoneStandaloneLayoutV2">([\s\S]*?)<\/script>/)[1];
const diagnostic=app.match(/<script id="mmhIOSLayoutCheckV2">([\s\S]*?)<\/script>/)[1];
function scenario({iphone=true,standalone=true,width=390,screenHeight=844,large=764,inner=764,visual=764,clickable=844,scale=1,offset=0,focus=false,auth=false,landscape=false,overlay=false,count=6}={}){
 const values=new Map(),attributes=new Map(),classes=new Set(),queue=[],events={};
 let id=0;
 const root={classList:{add:k=>classes.add(k),remove:k=>classes.delete(k),contains:k=>classes.has(k)},style:{setProperty:(k,v)=>values.set(k,v),removeProperty:k=>values.delete(k)},setAttribute:(k,v)=>attributes.set(k,v),removeAttribute:k=>attributes.delete(k)};
 const height=()=>classes.has('mmh-iphone-pwa-full-v2')?parseFloat(values.get('--mmh-ios-shell-height')||large):inner;
 const box=()=>({top:height()-86,bottom:height(),height:86,width});
 const buttons=Array.from({length:count},(_,i)=>({getClientRects:()=>[1],getBoundingClientRect:()=>({left:i*width/6,top:height()-86,width:width/6,height:52}),contains:x=>x===i+1}));
 const nav={getClientRects:()=>[1],querySelectorAll:()=>buttons,getBoundingClientRect:box};
 const body={classList:{contains:k=>k==='mmh-workspace-active'||k==='auth-page-active'&&auth},append(){},getBoundingClientRect:()=>({height:height(),bottom:height()})};
 const doc={documentElement:root,body,activeElement:{matches:()=>focus},createElement:()=>({setAttribute(){},style:{},getBoundingClientRect:()=>({height:large})}),querySelectorAll:()=>overlay?[{getClientRects:()=>[1]}]:[],getElementById:()=>nav,elementFromPoint:(x,y)=>y<clickable?Math.floor(x/(width/6))+1:null,addEventListener:(k,f)=>events[k]=f};
 const window={screen:{width,height:screenHeight},visualViewport:{height:visual,scale,offsetTop:offset,addEventListener:(k,f)=>events['vv:'+k]=f},addEventListener:(k,f)=>events[k]=f};
 const context={document:doc,window,navigator:{userAgent:iphone?'iPhone':'Android',standalone},innerWidth:width,innerHeight:inner,matchMedia:q=>({matches:q.includes('display-mode')?standalone:!landscape}),CSS:{supports:()=>true},getComputedStyle:()=>({visibility:'visible'}),requestAnimationFrame:f=>{queue.push(f);return ++id},MutationObserver:class{observe(){}}};
 vm.runInNewContext(source,context);
 let steps=0;while(queue.length){if(++steps>50)throw Error('runaway layout scheduling');queue.shift()()}
 return {mode:attributes.get('data-mmh-ios-layout-v2116')||'native',height:height(),steps};
}
const cases=[
 [{},'screen',844],[{clickable:764},'large',764],[{clickable:650},'native',764],[{screenHeight:764},'large',764],[{screenHeight:950},'large',764],[{visual:550},'large',764],[{scale:1.2},'native',764],[{offset:10},'native',764],[{focus:true},'native',764],[{auth:true},'native',764],[{landscape:true},'native',764],[{iphone:false},'native',764],[{standalone:false},'native',764],[{overlay:true},'large',764],[{count:5},'large',764]
];
for(const [opts,mode,height] of cases){const got=scenario(opts);assert.equal(got.mode,mode,JSON.stringify(opts));assert.equal(got.height,height,JSON.stringify(opts))}
assert(diagnostic.includes("document.addEventListener('click',e=>"));assert(diagnostic.includes('.wv-mobile-brand-v2'));assert(diagnostic.includes('taps===5'));assert(!diagnostic.includes('e.isPrimary'));
console.log('PASS: 15 simulated iPhone layout cases and four diagnostic source checks; no physical device verification');

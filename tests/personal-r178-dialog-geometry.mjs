import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {createRequire} from 'node:module';
const app=readFileSync('app.html','utf8');
const script=app.match(/<script id="mmhTransactionWorkspaceDialogGeometryV2">([\s\S]*?)<\/script>/)?.[1];
assert.ok(script);new Function(script);
const original=script.replace('let customWasOpen=false;\n','').replace(' customWasOpen=!!custom;\n','').replace(/\/\/ R178: closed dialogs[\s\S]*?\n}\n(?=for\(const host of)/,'').replaceAll('scheduleWhenNeeded','schedule');
assert.notEqual(script,original);
assert.match(app,/modal\.showModal\(\);\s*window\.MMHTransactionDialogLayoutV2\?\.\(\);/);
const bounded='mmh-tx-bounded-v2';
function fixture(source){
 const handlers={},viewport={},mutations=[],frames=[],resizes=[];let queries=0,bounds=0,custom=null;
 function host(){const classes=new Set(),styles=new Map();return {classes,styles,content:false,classList:{contains:v=>classes.has(v),toggle:(v,on)=>on?classes.add(v):classes.delete(v)},querySelector(){return this.content?{}:null},style:{getPropertyValue:k=>styles.get(k)||'',setProperty:(k,v)=>styles.set(k,v)}}}
 const detail=host(),edit=host(),d=host();
 const window={addEventListener:(n,f)=>handlers[n]=f,visualViewport:{width:390,height:600,offsetLeft:0,offsetTop:0,addEventListener:(n,f)=>viewport[n]=f},MMHWorkspaceDialogBoundsV2:()=>{bounds++;return {left:10,top:20,right:380,bottom:590,vw:390,vh:844}}};
 const document={getElementById:id=>id==='editModal'?edit:id==='mmhVaultDialogV449'?detail:{},querySelector:()=>{queries++;return custom}};
 runInNewContext(source,{window,document,innerWidth:390,innerHeight:844,requestAnimationFrame:f=>(frames.push(f),frames.length),MutationObserver:class{constructor(f){mutations.push(f)}observe(){}},ResizeObserver:class{constructor(f){resizes.push(f)}observe(){}}});
 const flush=()=>{for(const f of frames.splice(0))f()};
 const signal=f=>{f();flush()};
 const burst=()=>{for(let i=0;i<60;i++)signal(viewport.scroll);for(let i=0;i<10;i++)signal(viewport.resize);for(let i=0;i<10;i++)signal(mutations[i%2]);for(let i=0;i<10;i++)signal(resizes[0])};
 burst();const idle=queries;assert.equal(bounds,0);
 detail.content=true;detail.classes.add('show');signal(mutations[0]);assert.ok(detail.classes.has(bounded));
 const styles=Object.fromEntries(detail.styles);assert.equal(styles['--tx-bound-bottom'],'254px');
 window.visualViewport.height=500;signal(viewport.resize);assert.equal(detail.styles.get('--tx-bound-bottom'),'350px');
 detail.content=false;signal(mutations[0]);assert.ok(!detail.classes.has(bounded));detail.classes.delete('show');signal(mutations[0]);
 edit.content=true;edit.classes.add('open');signal(mutations[1]);assert.ok(edit.classes.has(bounded));edit.classes.delete('open');signal(mutations[1]);assert.ok(!edit.classes.has(bounded));
 custom=d;window.MMHTransactionDialogLayoutV2();assert.ok(d.classes.has(bounded));window.visualViewport.height=450;signal(viewport.scroll);assert.equal(d.styles.get('--tx-bound-bottom'),'400px');custom=null;signal(viewport.scroll);const after=queries;burst();
 signal(handlers['mmhvault:page-visible']);signal(handlers.resize);assert.equal(queries>=after+2,true);
 return {idle,styles,afterClose:queries-after-2};
}
const a=fixture(original),b=fixture(script);assert.equal(a.idle,90);assert.equal(b.idle,0);assert.equal(a.afterClose,90);assert.equal(b.afterClose,0);assert.deepEqual(a.styles,b.styles);
console.log('PASS R178 VM: 90 closed-dialog frames -> 0; after close 90 -> 0; same active geometry and cleanup');
if(!process.argv.includes('--vm-only')){
 const {chromium}=createRequire(import.meta.url)('playwright');const browser=await chromium.launch();
 try{
  for(const mobile of [false,true]){
   const ctx=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1440,height:900},isMobile:mobile,hasTouch:mobile});
   try{
    async function check(source){
     const page=await ctx.newPage();try{
      await page.route('**/*',route=>route.abort());
      await page.setContent('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><header id="header"></header><div id="bottomNav"></div><div id="mmhVaultDialogV449"></div><div id="editModal"></div><section id="invest"></section>');
      return await page.evaluate(async ({source,bounded})=>{
       const detail=document.getElementById('mmhVaultDialogV449'),edit=document.getElementById('editModal'),invest=document.getElementById('invest');
       let queries=0,geometry=0,frames=[],resize;
       const q=document.querySelector.bind(document);
       document.querySelector=s=>{if(s==='dialog.mmh-history-edit.iw226-custom-edit[open]')queries++;return q(s)};
       window.requestAnimationFrame=f=>(frames.push(f),frames.length);
       window.ResizeObserver=class{constructor(f){resize=f}observe(){}};
       const vv=new EventTarget();Object.assign(vv,{width:innerWidth,height:innerHeight,offsetLeft:0,offsetTop:0});
       Object.defineProperty(window,'visualViewport',{configurable:true,value:vv});
       window.MMHWorkspaceDialogBoundsV2=()=>{geometry++;return {left:10,top:20,right:innerWidth-10,bottom:innerHeight-20,vw:innerWidth,vh:innerHeight}};
       (0,eval)(source);
       const step=async(fn)=>{fn();await Promise.resolve();for(const f of frames.splice(0))f();await Promise.resolve();for(const f of frames.splice(0))f();await Promise.resolve()};
       const burst=async()=>{for(let i=0;i<30;i++)await step(()=>vv.dispatchEvent(new Event('scroll')));for(let i=0;i<10;i++)await step(()=>vv.dispatchEvent(new Event('resize')));for(let i=0;i<10;i++)await step(()=>edit.replaceChildren(document.createElement('span')));for(let i=0;i<10;i++)await step(()=>resize())};
       const ensure=(ok,msg)=>{if(!ok)throw Error(msg)};
       await burst();const idle=queries;ensure(geometry===0,'no closed geometry measurement');
       await step(()=>{detail.innerHTML='<div class="mmh-tx-detail-v800" data-mmh-tx-direction="Expense"></div>';detail.classList.add('show')});
       ensure(detail.classList.contains(bounded),'detail open');const top=detail.style.getPropertyValue('--tx-bound-top');
       await step(()=>{vv.height=innerHeight-220;vv.dispatchEvent(new Event('resize'))});const keyboard=detail.style.getPropertyValue('--tx-bound-bottom');ensure(keyboard==='226px','keyboard bounds');
       await step(()=>{detail.replaceChildren(document.createElement('p'));});ensure(!detail.classList.contains(bounded),'unrelated shared detail');await step(()=>detail.classList.remove('show'));
       for(const id of ['editTxForm','editInvForm']){
        await step(()=>{edit.innerHTML='<form id="'+id+'"><input value="123"></form>';edit.classList.add('open')});ensure(edit.classList.contains(bounded),'edit open '+id);ensure(edit.querySelector('input').value==='123','draft preserved');await step(()=>edit.classList.remove('open'));ensure(!edit.classList.contains(bounded),'edit close');
       }
       const custom=document.createElement('dialog');custom.className='mmh-history-edit iw226-custom-edit';invest.append(custom);custom.showModal();window.MMHTransactionDialogLayoutV2();ensure(custom.classList.contains(bounded),'custom open');
       await step(()=>{vv.height=innerHeight-150;vv.dispatchEvent(new Event('scroll'))});const customBottom=custom.style.getPropertyValue('--tx-bound-bottom');ensure(customBottom==='156px','custom viewport update');
       await step(()=>{custom.close();custom.remove();vv.dispatchEvent(new Event('scroll'))});const after=queries;await burst();const afterClose=queries-after;
       await step(()=>window.dispatchEvent(new Event('mmhvault:page-visible')));await step(()=>window.dispatchEvent(new Event('resize')));ensure(queries===after+afterClose+2,'explicit discovery retained');
       return {idle,afterClose,top,keyboard,customBottom};
      },{source,bounded});
     }finally{await page.close()}
    }
    const before=await check(original),after=await check(script);
    assert.equal(before.idle,60);assert.equal(after.idle,0);assert.equal(before.afterClose,60);assert.equal(after.afterClose,0);
    for(const key of ['top','keyboard','customBottom'])assert.equal(before[key],after[key]);
    console.log('PASS R178 Chromium '+(mobile?'mobile':'desktop')+': closed dialog geometry queries '+before.idle+' -> '+after.idle+'; post-close '+before.afterClose+' -> '+after.afterClose+'; identical bounds, draft and modal lifecycle');
   }finally{await ctx.close()}
  }
 }finally{await browser.close()}
}

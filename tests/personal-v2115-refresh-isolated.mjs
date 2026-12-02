// Isolated browser fixture; never mounts production app or calls a provider.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {chromium} from 'playwright';
const app=fs.readFileSync('app.html','utf8');
const module=fs.readFileSync('js/mmhvault-v11-manage-hierarchy-live.mjs','utf8');
function between(s,start,end){const a=s.indexOf(start),b=s.indexOf(end,a+start.length);assert(a>=0&&b>a);return s.slice(a,b)}
const css=between(app,'<style id="mmh-personal-entry-loading-v2113">','</style>').replace(/^[^>]*>/,'')+between(app,'<style id="mmh-personal-refresh-loading-v2115">','</style>').replace(/^[^>]*>/,'');
const localCss=between(app,'<style id="mmh-personal-local-loading-v2115">','</style>').replace(/^[^>]*>/,'');
assert.equal((app.match(/mmh-local-loading-v2115" role="status"/g)||[]).length,9);
const report=fs.readFileSync("js/mmhvault-report-period-v201.js","utf8");
assert.equal((report.match(/mmh-local-loading-v2115" role="status"/g)||[]).length,1);
assert.equal((report.match(/pending\.className=\x27mmh-local-loading-v2115\x27;pending\.setAttribute\(\x27role\x27,\x27status\x27\)/g)||[]).length,1);
const visual=between(app,'let mmhEntryVisualV2113=null;','function setDataErrorV384');
const memory=between(module,'const entryMemoryKey=','const accountMemoryKey=');
const logo=fs.readFileSync('images/mmhvault-v2-auth-mark.webp');
assert(logo.length>100,'official logo asset missing');
const browser=await chromium.launch({headless:true});
try{
 for(const width of [390,1440])for(const lang of ['en','zh','my'])for(const reducedMotion of ['no-preference','reduce'])for(const colorScheme of ['light','dark']){
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion,colorScheme});
  let blocked=0;
  await page.route('**/*',r=>{if(r.request().url()==='https://fixture.invalid/images/mmhvault-v2-auth-mark.webp')return r.fulfill({contentType:'image/webp',body:logo});blocked++;return r.abort()});
  await page.setContent('<html lang="'+lang+'"><head><base href="https://fixture.invalid/"><style>#dataLoadOverlayV384{display:none;background:rgb(0,0,0)}#dataLoadOverlayV384.show{display:flex}'+css+localCss+'</style></head><body class="mmh-workspace-active '+(colorScheme==='light'?'light':'')+'"><div id="transactions" class="active"><div id="txTabAdd" class="active"><form id="txForm"><input value="fixture"><div class="v321-form-status warn">Saving</div></form></div></div><div id="invest"><form id="invForm"><input value="fixture"></form><form id="mmhWalletFormV172"><input value="fixture"></form></div><div id="mmhP947AccountGuard" hidden></div><div id="dataLoadOverlayV384"><div class="data-load-card-v384"><div class="mmh-v2-transition-logo"></div><div class="data-load-title-v384">Loading</div><div id="dataLoadSubV384" class="data-load-sub-v384"></div></div></div></body></html>');
  const results=await page.evaluate(({visual,memory})=>{
   const out=[];function check(label,value){out.push([label,!!value])}
   const $=id=>document.getElementById(id);
   let currentSessionUser={id:'fixture-a'},verified=true;
   const mmhVaultCanQuietVerifyV1239=()=>verified;
   const nativeStorage=new Map();
   const localStorage={getItem:k=>nativeStorage.get(k)||null,setItem:(k,v)=>nativeStorage.set(k,v)};
   const fixedDirections=['Income','Expense','Transfer'];
   let readyFlag=true,config='fixture-a',archived=false;
   const ready=()=>readyFlag,owner=()=>currentSessionUser?.id,configOwner=()=>config;
   const controller={list:(kind,parent)=>kind==='type'?[{id:'t',ledgerType:'Expense'}]:kind==='transaction'&&parent==='t'?[{id:'r'}]:kind==='category'&&parent==='r'&&!archived?[{id:'c'}]:[],path:()=>({type:'Expense'})};
   const safe=fn=>fn();
   const run=new Function('$','mmhVaultCanQuietVerifyV1239','localStorage','fixedDirections','ready','owner','configOwner','controller','safe','check','getOwner','getVerified','setVerified','setOwner','setConfig','setReady','setArchived',`let currentSessionUser=getOwner();`+visual+memory+`
    const form=$('txForm'),overlay=$('dataLoadOverlayV384'),guard=$('mmhP947AccountGuard');
    const ids={type:'t',transaction:'r',category:'c'};
    rememberEntryPath('fixture-a','Expense',ids);
    check('restore confirmed path',restoreEntryPath()?.ids.category==='c');
    check('per direction',restoreEntryPath('Expense')?.direction==='Expense'&&!restoreEntryPath('Income'));
    setArchived(true);check('archived invalid',!restoreEntryPath());setArchived(false);
    setReady(false);check('unready invalid',!restoreEntryPath());setReady(true);
    setConfig('fixture-b');check('wrong config owner',!restoreEntryPath());setConfig('fixture-a');
    setOwner('fixture-b');check('other owner isolated',!restoreEntryPath());setOwner('fixture-a');
    // Central refresh outside add-entry route, including last-record deletion.
    $('transactions').classList.remove('active');
    const ledger=document.createElement('section');ledger.id='ledger-detail';ledger.className='page active';document.body.append(ledger);
    setDataLoadingV384(true,'Refreshing your private cloud records…');
    check('ordinary refresh uses ring',overlay.classList.contains('mmh-refresh-logo-v2115'));
    check('ledger background stays visible',getComputedStyle(overlay).backgroundColor==='rgba(0, 0, 0, 0)');
    check('ordinary progress hidden',getComputedStyle($('dataLoadSubV384')).clipPath==='inset(50%)');
    check('ordinary logo stationary',getComputedStyle(overlay.querySelector('.mmh-v2-transition-logo')).animationName==='none');
    check('ordinary ring animation',getComputedStyle(overlay.querySelector('.data-load-card-v384'),'::after').animationName===(matchMedia('(prefers-reduced-motion: reduce)').matches?'none':'mmhEntrySpinV2113'));
    guard.hidden=false;check('ordinary guard opaque',getComputedStyle(overlay).backgroundColor!=='rgba(0, 0, 0, 0)');guard.hidden=true;
    window.dispatchEvent(new Event('mmhvault:config-owner-changed'));check('ordinary owner cleanup',!overlay.classList.contains('mmh-refresh-logo-v2115'));
    setDataLoadingV384(false);check('ordinary cleanup',!overlay.classList.contains('show')&&!overlay.classList.contains('mmh-refresh-logo-v2115'));
    setVerified(false);setDataLoadingV384(true);check('unverified fallback',!overlay.classList.contains('mmh-refresh-logo-v2115')&&getComputedStyle(overlay).backgroundColor!=='rgba(0, 0, 0, 0)');setDataLoadingV384(false);setVerified(true);
    document.documentElement.classList.add('mmh-v2-first-paint');setDataLoadingV384(true);check('first load fallback',!overlay.classList.contains('mmh-refresh-logo-v2115'));setDataLoadingV384(false);
    document.documentElement.classList.remove('mmh-v2-first-paint');
    guard.hidden=false;setDataLoadingV384(true);check('masked start fallback',!overlay.classList.contains('mmh-refresh-logo-v2115'));setDataLoadingV384(false);guard.hidden=true;
    document.body.classList.add('auth-page-active');setDataLoadingV384(true);check('auth route fallback',!overlay.classList.contains('mmh-refresh-logo-v2115'));setDataLoadingV384(false);document.body.classList.remove('auth-page-active');
    ledger.remove();$('transactions').classList.add('active');
    let token=mmhEntryStartV2113(form);
    check('start active form',!!token);
    check('logo shown',getComputedStyle($('mmhEntrySpinnerV2113')).display==='flex');
    check('standalone logo stays still',getComputedStyle($('mmhEntrySpinnerV2113').querySelector('img')).animationName==='none'&&getComputedStyle($('mmhEntrySpinnerV2113').querySelector('img')).transform==='none');
    check('standalone ring motion',getComputedStyle($('mmhEntrySpinnerV2113'),'::after').animationName===(matchMedia('(prefers-reduced-motion: reduce)').matches?'none':'mmhEntrySpinV2113'));
    check('input preserved',form.querySelector('input').value==='fixture');
    check('second start rejected',!mmhEntryStartV2113(form));
    setDataLoadingV384(true);
    check('transparent refresh',getComputedStyle(overlay).backgroundColor==='rgba(0, 0, 0, 0)');
    check('progress visually hidden',getComputedStyle($('dataLoadSubV384')).clipPath==='inset(50%)');
    const expectedRing=matchMedia('(prefers-reduced-motion: reduce)').matches?'none':'mmhEntrySpinV2113';
    check('refresh logo stays still',getComputedStyle(overlay.querySelector('.mmh-v2-transition-logo')).animationName==='none'&&getComputedStyle(overlay.querySelector('.mmh-v2-transition-logo')).transform==='none');
    check('refresh ring motion',getComputedStyle(overlay.querySelector('.data-load-card-v384'),'::after').animationName===expectedRing);
    check('refresh ring diameter',getComputedStyle(overlay.querySelector('.data-load-card-v384'),'::after').width==='62px');
    guard.hidden=false;check('guard fallback',getComputedStyle(overlay).backgroundColor!=='rgba(0, 0, 0, 0)');check('no ring on guard',getComputedStyle(overlay.querySelector('.data-load-card-v384'),'::after').content==='none');guard.hidden=true;
    $('txTabAdd').classList.remove('active');check('navigation fallback',getComputedStyle(overlay).backgroundColor!=='rgba(0, 0, 0, 0)');$('txTabAdd').classList.add('active');
    setDataLoadingV384(false);mmhEntryEndV2113(token);check('cleanup',!document.body.dataset.mmhEntrySavingV2113&&getComputedStyle($('mmhEntrySpinnerV2113')).display==='none');
    document.documentElement.classList.add('mmh-v2-first-paint');check('boot fallback',!mmhEntryStartV2113(form));document.documentElement.classList.remove('mmh-v2-first-paint');
    token=mmhEntryStartV2113(form);window.dispatchEvent(new Event('mmhvault:config-owner-changed'));check('owner event cleanup',!document.body.dataset.mmhEntrySavingV2113);
    const tx=$('transactions'),invest=$('invest');
    tx.classList.remove('active');invest.classList.add('active','mmh-invest-entry-nav-active');
    for(const id of ['invForm','mmhWalletFormV172']){
      token=mmhEntryStartV2113($(id));check(id+' start',!!token);
      check(id+' logo',getComputedStyle($('mmhEntrySpinnerV2113')).display==='flex');
      check(id+' input',$(id).querySelector('input').value==='fixture');
      setDataLoadingV384(true);check(id+' refresh',getComputedStyle(overlay).backgroundColor==='rgba(0, 0, 0, 0)');
      window.__mmhSessionEpochV1239=1;
      setDataLoadingV384(true);check(id+' epoch fallback',!overlay.classList.contains('mmh-entry-logo-v2113'));
      setDataLoadingV384(false);mmhEntryEndV2113(token);window.__mmhSessionEpochV1239=0;
    }
    return true;`);
   run($,mmhVaultCanQuietVerifyV1239,localStorage,fixedDirections,ready,owner,configOwner,controller,safe,check,()=>currentSessionUser,()=>verified,v=>{verified=v},id=>{currentSessionUser={id}},id=>{config=id},v=>{readyFlag=v},v=>{archived=v});
   return out;
  },{visual,memory});
  for(const [label,ok] of results)assert(ok,width+' '+lang+' '+reducedMotion+' '+label);
  const local=await page.evaluate(()=>{
   const host=document.createElement('div');document.body.append(host);
   const ring=matchMedia('(prefers-reduced-motion: reduce)').matches?'none':'mmhEntrySpinV2113';
   const out=[];
   for(const [parent,cls] of [['receiptViewerModalV3297','receipt-viewer-loading-v3297'],['mmhNotifyPopoverV560','np-empty'],['goalListV113','goal-empty-v113'],['recurringListV114','recurring-empty-v114'],['overviewGoalsFixture','pf-planning-empty-v117'],['overviewRecurringFixture','pf-planning-empty-v117'],['reportAnnualBudgetBodyV201','report-budget-fixture']]){
    const outer=document.createElement('div');outer.id=parent;host.append(outer);
    const el=document.createElement('div');el.className=cls+' mmh-local-loading-v2115';el.setAttribute('role','status');el.textContent='Loading fixture';outer.append(el);
    const mark=getComputedStyle(el,'::before'),circle=getComputedStyle(el,'::after');
    out.push([cls+' mark',mark.backgroundImage.includes('mmhvault-v2-auth-mark.webp')&&mark.animationName==='none']);
    out.push([cls+' ring',circle.width==='54px'&&circle.animationName===ring]);
    out.push([cls+' status',el.textContent==='Loading fixture'&&el.getAttribute('role')==='status'&&getComputedStyle(el).color==='rgba(0, 0, 0, 0)']);
    el.classList.remove('mmh-local-loading-v2115');el.textContent='Unable to load';
    out.push([cls+' error unaffected',getComputedStyle(el,'::after').content==='none'&&getComputedStyle(el).color!=='rgba(0, 0, 0, 0)']);
   }
   const btn=document.createElement('button');btn.setAttribute('aria-busy','true');btn.innerHTML='<span class="mmh-busy-spinner-v760" aria-hidden="true"></span>Saving';host.append(btn);
   const spinner=btn.firstElementChild;out.push(['button mark',getComputedStyle(spinner).animationName==='none'&&getComputedStyle(spinner).backgroundImage.includes('mmhvault-v2-auth-mark.webp')]);out.push(['button ring',getComputedStyle(spinner,'::after').animationName===ring]);out.push(['button accessible label',btn.textContent==='Saving'&&btn.getAttribute('aria-busy')==='true']);
   return out;
  });
  for(const [label,ok] of local)assert(ok,width+' '+lang+' '+reducedMotion+' '+label);
  await page.waitForFunction(()=>document.querySelector('#mmhEntrySpinnerV2113 img')?.naturalWidth>0);
  assert.equal(blocked,0,'unexpected resource request');
  await page.close();
  console.log('isolated fixture passed',width,lang,reducedMotion,colorScheme,results.length+local.length+2);
 }
}finally{await browser.close()}


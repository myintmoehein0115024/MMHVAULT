import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {createRequire} from 'node:module';
const app=readFileSync('app.html','utf8');
const script=app.match(/<script id="mmhvault-transaction-visual-groups-v1">([\s\S]*?)<\/script>/)?.[1];
assert.ok(script,'exact legacy visual groups script');
new Function(script);
const beforeBlock=[
 "    const cards=document.querySelectorAll('#txMobileListV371 .tx-mobile-card-v371');",
 "    // R177: the current paginated history often leaves no legacy cards.",
 "    if(!cards.length)return;",
 "    const records=Array.isArray(window.transactions)?window.transactions:(typeof transactions!=='undefined'?transactions:[]);",
 "    const wanted=new Set(Array.from(cards,card=>card.dataset.txId));",
 "    const lookup=new Map();",
 "    for(const record of records){const key=String(record.id);if(wanted.has(key))lookup.set(key,record);}",
 "    cards.forEach(card=>{"
].join('\n');
const oldBlock=[
 "    const records=Array.isArray(window.transactions)?window.transactions:(typeof transactions!=='undefined'?transactions:[]);",
 "    const lookup=new Map(records.map(t=>[String(t.id),t]));",
 "    document.querySelectorAll('#txMobileListV371 .tx-mobile-card-v371').forEach(card=>{"
].join('\n');
assert.ok(script.includes(beforeBlock));
const original=script.replace(beforeBlock,oldBlock).replace(
 "      const direction=record.category==='Data Adjustment'?'Adjustment':String(record.type||'');\n      if(card.dataset.mmhHistoryDirection!==direction)card.dataset.mmhHistoryDirection=direction;",
 "      card.dataset.mmhHistoryDirection=record.category==='Data Adjustment'?'Adjustment':String(record.type||'');"
);
const N=10000;
const signals=['mmhvault:list-rendered','mmhvault:page-visible','mmhvault:data-change','mmhvault:cache-restored'];
function vmFixture(source){
 let reads=0,sets=0,frames=[],cards=[],active=true;
 const records=Array.from({length:N},(_,i)=>({get id(){reads++;return i},category:'Food',type:'Expense'}));
 records[7].type='Income';
 records[N-1]={get id(){reads++;return 7},category:'Data Adjustment',type:'Expense'};
 const listeners={};
 const window={transactions:records,addEventListener:(name,fn)=>{listeners[name]=fn}};
 const document={hidden:false,readyState:'complete',getElementById:()=>({classList:{contains:()=>active}}),querySelectorAll:()=>cards,addEventListener(){}};
 class TrackedMap extends Map{set(k,v){sets++;return super.set(k,v)}}
 runInNewContext(source,{document,window,Map:TrackedMap,requestAnimationFrame:fn=>{frames.push(fn);return frames.length},inferTxGroup:r=>r.type});
 const flush=()=>{for(const fn of frames.splice(0))fn()};
 flush();reads=0;sets=0;
 for(const name of signals){listeners[name]({detail:{page:'transactions'}});flush()}
 const empty={reads,sets};reads=0;sets=0;
 cards=[{dataset:{txId:'7'}},{dataset:{txId:'9'}},{dataset:{txId:'unknown',visualGroup:'Keep'}}];
 listeners[signals[0]]({detail:{page:'transactions'}});flush();
 const populated={reads,sets,values:cards.map(c=>({...c.dataset}))};
 active=false;reads=0;sets=0;listeners[signals[2]]({});flush();assert.equal(reads,0);
 return {empty,populated};
}
const oldVM=vmFixture(original),newVM=vmFixture(script);
assert.deepEqual(oldVM.empty,{reads:N*4,sets:N*4});
assert.deepEqual(newVM.empty,{reads:0,sets:0});
assert.equal(oldVM.populated.sets,N);assert.equal(newVM.populated.sets,3);
assert.deepEqual(newVM.populated.values,oldVM.populated.values);
assert.deepEqual(newVM.populated.values[0],{txId:'7',visualGroup:'Data Adjustment',mmhHistoryDirection:'Adjustment'});
console.log('PASS R177 VM: empty legacy target '+oldVM.empty.reads+' -> '+newVM.empty.reads+' record ID reads; fallback index insertions '+oldVM.populated.sets+' -> '+newVM.populated.sets+'; identical decoration');
{
 const {chromium}=createRequire(import.meta.url)('playwright');
 const browser=await chromium.launch();
 try{
  for(const mobile of [false,true]){
   const ctx=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1440,height:900},isMobile:mobile,hasTouch:mobile});
   try{
    async function fixture(source){
     const page=await ctx.newPage();
     try{
      await page.route('**/*',r=>r.abort());
      await page.setContent('<!DOCTYPE html><html><meta charset="UTF-8"><section id="transactions" class="active"><div id="current-projection">Current owner-verified history fixture</div><div id="txList"></div></section></html>');
      await page.evaluate(({n})=>{
       window.readsR177=0;window.setsR177=0;window.directionsR177=0;
       window.transactions=Array.from({length:n},(_,i)=>({get id(){window.readsR177++;return i},category:'Food',type:'Expense',group:'Personal'}));
       window.transactions[9].type='Income';
       window.transactions[n-1]={get id(){window.readsR177++;return 7},category:'Data Adjustment',type:'Expense'};
       window.inferTxGroup=r=>r.group||r.type;
       const NativeMap=window.Map;window.Map=class extends NativeMap{set(k,v){if(v&&typeof v==='object'&&'category' in v&&'type' in v)window.setsR177++;return super.set(k,v)}};
       window.fireR177=name=>window.dispatchEvent(new CustomEvent(name,{detail:{page:'transactions'}}));
       window.settleR177=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
       new MutationObserver(records=>{window.directionsR177+=records.filter(r=>r.attributeName==='data-mmh-history-direction').length}).observe(document.getElementById('txList'),{subtree:true,attributes:true,attributeFilter:['data-mmh-history-direction']});
      },{n:N});
      await page.addScriptTag({content:source});
      const out=await page.evaluate(async({signals})=>{
       const settle=window.settleR177,fire=window.fireR177,counts=()=>({reads:window.readsR177,sets:window.setsR177,writes:window.directionsR177}),clear=()=>{window.readsR177=0;window.setsR177=0;window.directionsR177=0};
       await settle();clear();
       for(const name of signals){fire(name);await settle()}
       const empty=counts();clear();
       // Fire before insertion to ensure scheduled callback still handles late cards.
       fire(signals[0]);document.getElementById('txList').innerHTML='<div id="txMobileListV371"><div class="tx-mobile-card-v371" data-tx-id="7"></div><div class="tx-mobile-card-v371" data-tx-id="9"></div><div class="tx-mobile-card-v371" data-tx-id="unknown" data-visual-group="Keep"></div></div>';
       await settle();const first=counts();
       const values=()=>Array.from(document.querySelectorAll('.tx-mobile-card-v371'),c=>[c.dataset.txId,c.dataset.visualGroup||null,c.dataset.mmhHistoryDirection||null]);
       const initial=values();clear();fire(signals[2]);await settle();const repeat=counts();
       window.transactions[9]={id:9,category:'Food',type:'Transfer',group:'Transfer'};fire(signals[2]);await settle();const changed=values();
       document.getElementById('transactions').classList.remove('active');clear();fire(signals[2]);await settle();const inactive=counts();
       document.getElementById('transactions').classList.add('active');document.getElementById('txList').replaceChildren();clear();fire(signals[1]);await settle();const removed=counts();
       return {empty,first,initial,repeat,changed,inactive,removed};
      },{signals});
      return out;
     }finally{await page.close()}
    }
    const old=await fixture(original),next=await fixture(script);
    assert.equal(old.empty.reads,N*4);assert.equal(next.empty.reads,0);
    assert.equal(old.first.sets,N);assert.equal(next.first.sets,3);
    assert.deepEqual(next.initial,old.initial);
    assert.deepEqual(next.initial,[['7','Data Adjustment','Adjustment'],['9','Personal','Income'],['unknown','Keep',null]]);
    assert.equal(old.repeat.writes,2);assert.equal(next.repeat.writes,0);
    assert.deepEqual(next.changed,old.changed);assert.deepEqual(next.changed[1],['9','Transfer','Transfer']);
    assert.equal(next.inactive.reads,0);assert.equal(next.removed.reads,0);
    console.log('PASS R177 '+(mobile?'mobile':'desktop')+': 4 × '+N+' empty-target ID reads '+old.empty.reads+' -> '+next.empty.reads+', fallback index insertions '+old.first.sets+' -> '+next.first.sets+', redundant direction writes '+old.repeat.writes+' -> '+next.repeat.writes+'; same colors, late mount, update, missing/duplicate IDs and inactive scope');
   }finally{await ctx.close()}
  }
 }finally{await browser.close()}
}

import assert from 'node:assert/strict';
async function run(){
  const {mountCashflowV2}=await import('../js/mmhvault-cashflow-v2-ui.mjs');
  const noop=()=>{},handlers={},storage={getItem:()=>null,setItem:noop};
  const doc={defaultView:{localStorage:storage,addEventListener:noop,removeEventListener:noop},addEventListener:noop,removeEventListener:noop};
  const root={ownerDocument:doc,innerHTML:'',querySelector:()=>null,querySelectorAll:()=>[],contains:()=>true,addEventListener:(k,v)=>handlers[k]=v,removeEventListener:noop,replaceChildren:noop};
  const owner='fixture',today='2027-01-02';
  const rows=Array.from({length:240},(_,i)=>{const income=i%4===0;return {user_id:owner,type:income?'Income':'Expense',category:income?'Salary':'Food',from_account:income?null:'USD',from_amount:income?0:i+1,to_account:income?'USD':null,to_amount:income?i+100:0,tx_date:new Date(Date.UTC(2025,0,1+i*3)).toISOString().slice(0,10)}});
  const counts={groups:0,health:0,rollups:0,daily:0,hierarchy:0};
  const source={owner,ready:true,isCurrent:()=>true,rows,earliest:'2025-01-01',currencies:['USD'],accounts:['USD'],categories:['Food','Salary'],accountRate:()=>({currency:'USD',perUsd:1}),displayRate:()=>1,groupOf:t=>{counts.groups++;return t.type},isLinkedInvestment:()=>false,healthInputs:()=>{counts.health++;return {}},currentAssets:()=>1000,planning:()=>null,reconciliation:()=>null};
  doc.defaultView.MMHV11HierarchyLive={readM004FinancialRollup:()=>{counts.rollups++;return null},readM004Daily:()=>{counts.daily++;return null},readM004Analysis:()=>{counts.hierarchy++;return []}};
  const out=[];
  for(const lang of ['en','zh','my']){
   const mount=()=>mountCashflowV2(root,{owner:()=>owner,today:()=>today,language:()=>lang,read:()=>source,releaseReadOnly:true});let h=mount();
   const grab=name=>{if(!root.innerHTML.includes('cfv2-toolbar'))throw Error(name+' unavailable');if(name==='report'&&!root.innerHTML.includes('data-cfv2-kind="report"'))throw Error('report absent');out.push({name:lang+':'+name,html:root.innerHTML,counts:{...counts}});for(const k of Object.keys(counts))counts[k]=0};
   const click=(action,key)=>{const target={dataset:{action,key},closest:q=>q==='[data-action]'?target:null};handlers.click({target})};
   grab('monthly');click('tab','analysis');grab('month analysis');click('calendar-mode','year');grab('year analysis');click('tab','summary');grab('year summary');click('report');grab('report');h.destroy();h=mount();click('calendar-step','-1');grab('prior month');h.destroy();
  }
  return out;
}
const expected={
 'monthly':{groups:720,health:0,rollups:0,daily:0,hierarchy:0},
 'month analysis':{groups:1920,health:0,rollups:0,daily:0,hierarchy:2},
 'year analysis':{groups:720,health:0,rollups:0,daily:0,hierarchy:0},
 'year summary':{groups:720,health:0,rollups:0,daily:0,hierarchy:0},
 'report':{groups:1440,health:1,rollups:1,daily:0,hierarchy:0},
 'prior month':{groups:1440,health:0,rollups:0,daily:0,hierarchy:0},
};
const results=await run();
assert.equal(results.length,18);
for(const r of results){assert.deepEqual(r.counts,expected[r.name.split(':')[1]],r.name);assert.ok(r.html.includes('cfv2-range'),r.name);}
console.log('PASS R168: visible-work counts in 18 release UI states; report retains its own independent reads');

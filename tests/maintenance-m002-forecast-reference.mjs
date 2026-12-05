import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as mockHelpers from '../js/mmhvault-budget-link-m002.mjs';
// M002: use only fabricated identities, rates, months, and a read-only database stub.
const source=readFileSync('js/mmhvault-forecast-v1.js','utf8');
assert.doesNotThrow(()=>new Function(source));
const start=source.indexOf(' let budgetRefM002=null;'),end=source.indexOf('\n function layout(){');
assert.ok(start>=0&&end>start);
const block=source.slice(start,end);
assert.ok(block.includes("import('./mmhvault-budget-link-m002.mjs?v=m002')"));
const snippet=block.replace("import('./mmhvault-budget-link-m002.mjs?v=m002')","Promise.resolve(mockHelpers)");
const fixture=new Function('mockHelpers',[
"let activeOwner='mock-a',sessionOwner=activeOwner,selectedMonth='2027-01',state={},shown=true,queries=0,override=null,fx=true;",
"let MMHVAULT_CONFIG_OWNER=activeOwner,MMHVAULT_ACCOUNT_CURRENCY_CODES_V140=['USD','THB','JPY'],window={mmhWalletDataOwnerV191:activeOwner,mmhvaultDataStateV334:{status:'ready'}};",
"const nodes=new Map(),el=id=>{if(!nodes.has(id))nodes.set(id,{textContent:''});return nodes.get(id)};",
"const owner=()=>sessionOwner,active=()=>shown,language=()=> 'en',esc=s=>s,monthLabel=s=>s,validMonth=()=>true,validDisplayRate=()=>fx,displayMoney=n=>Number.isFinite(n)?n.toFixed(2)+' U':'—',displaySigned=displayMoney;",
"const calculate=()=>({fx:{THB:30},rows:[{date:selectedMonth,incomeU:1000,personalU:400}]});",
"const db={from(table){if(table!=='budgets')throw Error('wrong table');const q={};return {select(){return this},eq(k,v){q[k]=v;return this},maybeSingle(){if(q.user_id!==activeOwner||q.budget_month!==selectedMonth+'-01')throw Error('wrong owner/month');queries++;return override?override(q):Promise.resolve({data:{...q,currency:'THB',monthly_amount:15000},error:null})}}}};",
snippet,
"return {run:()=>renderBudgetReferenceM002(calculate()),invalidate:invalidateBudgetReferenceM002,value:k=>el('fc-budget-'+k+'-m002').textContent,queries:()=>queries,month:x=>selectedMonth=x,owner:x=>{activeOwner=sessionOwner=MMHVAULT_CONFIG_OWNER=window.mmhWalletDataOwnerV191=x;state={}},session:x=>sessionOwner=x,fx:x=>fx=x,response:x=>override=x,shown:x=>shown=x,markup:budgetPanelM002};"
].join('\n'))(mockHelpers);
const flush=async()=>{for(let i=0;i<50;i++)await Promise.resolve()};
fixture.run();await flush();
for(const [key,value] of Object.entries({income:'1000.00 U',personal:'400.00 U','personal-share':'40.0%',budget:'500.00 U','budget-share':'50.0%',difference:'100.00 U'}))assert.equal(fixture.value(key),value,key);
assert.equal(fixture.queries(),1);
fixture.run();await flush();assert.equal(fixture.queries(),1,'deduplicate same-month reads');
fixture.month('2027-02');fixture.run();await flush();assert.equal(fixture.queries(),2);assert.ok(fixture.value('note').startsWith('2027-02'));
fixture.response(()=>Promise.resolve({data:{user_id:'foreign',budget_month:'2027-02-01',currency:'USD',monthly_amount:900},error:null}));
fixture.invalidate();await flush();assert.equal(fixture.value('budget'),'—');
fixture.response(q=>Promise.resolve({data:{...q,budget_month:'2027-01-01',currency:'USD',monthly_amount:900},error:null}));
fixture.invalidate();await flush();assert.equal(fixture.value('budget'),'—');
fixture.response(()=>Promise.resolve({data:null,error:Error('mock failure')}));
fixture.invalidate();await flush();assert.equal(fixture.value('budget'),'—');
fixture.response(()=>Promise.resolve({data:null,error:null}));
fixture.invalidate();await flush();assert.ok(fixture.value('note').includes('No budget saved'));
fixture.response(q=>Promise.resolve({data:{...q,currency:'JPY',monthly_amount:15000},error:null}));
fixture.invalidate();await flush();assert.equal(fixture.value('budget'),'—');assert.ok(fixture.value('note').includes('exchange rate unavailable'));
let complete;
fixture.response(()=>new Promise(r=>complete=r));fixture.month('2027-03');fixture.run();await flush();
fixture.owner('mock-b');fixture.response(null);fixture.run();await flush();
complete({data:{user_id:'mock-a',budget_month:'2027-03-01',currency:'USD',monthly_amount:999},error:null});await flush();
assert.equal(fixture.value('budget'),'500.00 U','discard stale owner response');
let completeMonth;
fixture.response(()=>new Promise(r=>completeMonth=r));fixture.month('2027-04');fixture.run();await flush();
fixture.month('2027-05');fixture.response(null);fixture.run();await flush();
completeMonth({data:{user_id:'mock-b',budget_month:'2027-04-01',currency:'USD',monthly_amount:999},error:null});await flush();
assert.equal(fixture.value('budget'),'500.00 U','discard stale month response');
assert.ok(fixture.value('note').startsWith('2027-05'));
fixture.fx(false);fixture.run();assert.equal(fixture.value('budget'),'—');
fixture.fx(true);fixture.session('foreign');const before=fixture.queries();fixture.run();await flush();
assert.equal(fixture.queries(),before);assert.equal(fixture.value('budget'),'—');
assert.ok(fixture.markup().includes('Monthly budget comparison'));
console.log('PASS: M002 forecast reference controller: read-only request, ownership, stale month/owner, missing FX, no budget, and session guards');

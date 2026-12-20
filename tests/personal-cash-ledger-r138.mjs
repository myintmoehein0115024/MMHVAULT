import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const app=readFileSync(new URL('../app.html',import.meta.url),'utf8');
const start=app.indexOf('function isLinkedInvestmentTx(t)'), end=app.indexOf('function totalAssetMMK()',start);
const pagedStart=app.indexOf('async function mmhPersonalReadAllV191('),pagedEnd=app.indexOf('let mmhWalletReadPendingV191',pagedStart);
const historicalStart=app.indexOf('function nwBalanceAtV371('),historicalEnd=app.indexOf('function nwEstimateAtV371(',historicalStart);
assert.ok(start>=0&&end>start&&pagedStart>=0&&pagedEnd>pagedStart&&historicalStart>=0&&historicalEnd>historicalStart);
let count=0;
function equal(actual,expected,label){assert.equal(actual,expected,label);count++}
const owner='member-synthetic-a';
function environment({tx=[],legacy=[],custom=[],data={},updateResponse=null}={}){
 let currentSessionUser={id:owner};
 const window={transactions:tx,investments:legacy,mmhCustomInvestRecords:custom,__mmhSessionEpochV1239:1};
 const calls=[];
 const db={from(table){let requested,cursor=null;return {select(columns){assert.ok(columns.includes('user_id'));return this},eq(column,id){assert.equal(column,'user_id');assert.equal(id,owner);return this},order(col,opt){assert.equal(col,'id');assert.equal(opt.ascending,true);return this},gt(col,key){assert.equal(col,'id');cursor=key;return this},async limit(size){calls.push([table,cursor,size]);requested=data[table]||[];const response={data:requested.filter(x=>cursor===null||x.id>cursor).slice(0,size),error:null};return updateResponse?updateResponse(response,window,currentSessionUser,table,cursor):response}}}};
 const make=new Function('window','transactions','investments','db','currentSessionUser',app.slice(start,end)+app.slice(pagedStart,pagedEnd)+app.slice(historicalStart,historicalEnd)+';return {ledger:mmhPersonalCashLedgerR138,balance,investmentCashOut,history:nwBalanceAtV371,read:mmhPersonalReadBalanceRowsR138};');
 return {...make(window,tx,legacy,db,currentSessionUser),calls,window,currentSessionUser};
}
const tx=[
 {id:1,tx_date:'2026-01-01',to_account:' OKX ',to_amount:'1000'},
 {id:2,tx_date:'2026-01-02',from_account:'okx',from_amount:100,category:'Investment',note:'Investment: example'},
 {id:3,tx_date:'2026-01-03',from_account:'OKX',from_amount:50,to_account:'Bank',to_amount:1750,category:'Transfer'},
 {id:4,tx_date:'2026-02-02',from_account:'OKX',from_amount:20,category:'Loan Out'},
 {id:5,tx_date:'2026-02-03',to_account:'KPay',to_amount:1000},
 {id:6,tx_date:'2026-02-04',from_account:'OKX',from_amount:7,category:'Investment',note:'Actual cash movement, not linked'},
 {id:7,tx_date:'2026-02-05',to_account:'OKX',to_amount:30,category:'Loan Repayment'},
 {id:8,tx_date:'2026-02-06',from_account:'OKX',from_amount:5,category:'Data Adjustment'}
];
const legacy=[
 {id:2,inv_date:'2026-01-02',asset:'Crypto',source_account:null,amount:100,fee:5,other_cost:2},
 {id:3,inv_date:'2026-02-03',asset:'Crypto',source_account:'okx',amount:-30,fee:2},
 {id:4,inv_date:'2026-02-04',asset:'Gold',source_account:'',amount:300,fee:10},
];
const custom=[{id:2,inv_date:'2026-01-20',source_account:' OKX ',amount:80,fee:5,other_cost:2}];
const e=environment({tx,legacy,custom});
const ledger=e.ledger('OKX',tx,legacy,custom);
equal(ledger.transactionIn,1030,'native transaction inflows');
equal(ledger.transactionOut,82,'native outflows excluding linked mirror');
equal(ledger.investmentIn,28,'sale less fee');
equal(ledger.investmentOut,194,'legacy plus custom, all costs');
equal(ledger.net,782,'including transfer, loan, adjustment, actual unmatched cash movement');
equal(e.balance('OKX'),782,'Overview/Accounts balance');
equal(e.investmentCashOut('OKX'),166,'net investment cost');
equal(e.balance('KPay'),690,'old gold source fallback');
equal(e.balance('Bank'),1750,'actual transfer receipt, no FX recompute');
equal(e.history('OKX','2026-01'),756,'historical cutoff includes custom investment');
equal(e.ledger('OKX',tx,legacy,custom,{excludeLegacyId:2}).net,889,'edit legacy restores its cost only');
equal(e.ledger('OKX',tx,legacy,custom,{excludeCustomId:2}).net,869,'edit custom restores own cost only');
equal(e.ledger('OKX',tx,legacy,custom,{excludeTransactionId:3}).net,832,'exclude edited transaction once');
equal(e.ledger('OKX',tx,[{source_account:'OKX',amount:'bad'}],[]).net,NaN,'invalid matching cost cannot be considered valid');
equal(e.ledger('OKX',[{to_account:'OKX',to_amount:'NaN'}],[],[]).net,NaN,'invalid transaction amount cannot be considered valid');
const data={transactions:Array.from({length:1201},(_,i)=>({id:i+1,user_id:owner,to_account:'OKX',to_amount:1})),investments:[{id:1,user_id:owner,source_account:'OKX',amount:1}],custom_investments:[]};
const reader=environment({data});
const fresh=await reader.read(owner);
equal(fresh.tx.length,1201,'all pages loaded');
equal(reader.calls.filter(c=>c[0]==='transactions').length,4,'three transaction pages plus end marker');
equal(reader.ledger('OKX',fresh.tx,fresh.legacy,fresh.custom).net,1200,'complete balance >1000 rows');
const foreign=environment({data:{...data,investments:[{id:1,user_id:'foreign'}]}});
await assert.rejects(foreign.read(owner),/Account session changed/);count++;
const switched=environment({data,updateResponse:(r,w,u,t)=>{if(t==='transactions')u.id='other';return r}});
await assert.rejects(switched.read(owner),/Account session changed/);count++;
const renewed=environment({data,updateResponse:(r,w)=>{w.__mmhSessionEpochV1239++;return r}});
await assert.rejects(renewed.read(owner),/Account session changed/);count++;
const failed=environment({data,updateResponse:(r,w,u,t,lo)=>t==='transactions'&&lo===500?{error:Error('mock read failed')}:r});
await assert.rejects(failed.read(owner),/mock read failed/);count++;
assert.ok(app.includes('mmhPersonalCashLedgerR138(a.name,tx,legacy,custom,{excludeCustomId:original?.id})'));count++;
assert.ok(app.includes('mmhPersonalCashLedgerR138(a.name,tx,legacy,custom,{excludeLegacyId:original?.id})'));count++;
assert.ok(app.includes('function flow(rows,a,invRows,customRows){const {incoming,outgoing}=mmhPersonalCashLedgerR138'));count++;
console.log('PASS: '+count+' native cash ledger, source fallback, edit exclusions, historical dates, pagination and stale-owner checks');

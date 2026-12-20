import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const app=readFileSync(new URL('../app.html',import.meta.url),'utf8');
const cut=(a,b)=>{const i=app.indexOf(a),j=app.indexOf(b,i);assert(i>=0&&j>i);return app.slice(i,j)};
const reader=cut('async function mmhPersonalReadAllV191(', 'const mmhPersonalPreferenceKeysV191');
const load=cut('async function loadAll(opts={}){','let realtimeRefreshTimerV384');
let checks=0;
function equal(a,b,msg){assert.equal(a,b,msg);checks++;}
async function rejects(p,msg){await assert.rejects(p,msg);checks++;}
const owner='fixture-a', row=id=>({id,user_id:owner});
function makeReader(rows,respond,cap=500){
 const window={__mmhSessionEpochV1239:1},user={id:owner},calls=[];
 const db={from(table){let cursor=null,order,selected,own,filter;return {
   select(v){selected=v;return this},eq(k,v){if(k==='user_id')own=v;else filter=[k,v];return this},
   gt(k,v){cursor=v;return this},order(k){order=k;return this},
   async limit(n){const call={table,cursor,order,selected,own,filter,n};calls.push(call);const source=rows[table]||[];
     let data=source.filter(x=>(cursor===null||x[order]>cursor)&&(!filter||x[filter[0]]===filter[1])).slice(0,Math.min(cap,n));
     return respond?respond({data,error:null},call,window,user):{data,error:null};
   }
 } }};
 const f=new Function('window','currentSessionUser','db',reader+';return {read:mmhPersonalReadAllV191,wallet:mmhPersonalReadWalletV191,stamp:mmhPersonalSessionStampR139,current:mmhPersonalSessionCurrentR139};')(window,user,db);
 return {...f,window,user,calls};
}
const rows=Array.from({length:1201},(_,i)=>row(i+1));
let x=makeReader({transactions:rows},null,200);
equal((await x.read('transactions',owner)).length,1201,'server cap must not truncate');
equal(x.calls.length,8,'seven nonempty pages plus end marker');
x=makeReader({transactions:rows},(r,c)=>c.cursor===500?{data:[row(500)]}:r);
await rejects(x.read('transactions',owner),/repeated or unordered/);
x=makeReader({transactions:[row(2),row(1)]});
await rejects(x.read('transactions',owner),/repeated or unordered/);
x=makeReader({transactions:[{id:1,user_id:'foreign'}]});
await rejects(x.read('transactions',owner),/unexpected record owner/);
x=makeReader({transactions:[]},()=>({data:null,error:null}));
await rejects(x.read('transactions',owner),/Invalid cloud page/);
x=makeReader({transactions:[row(Number.MAX_SAFE_INTEGER+1)]});
await rejects(x.read('transactions',owner),/unsafe numeric ID/);
x=makeReader({transactions:rows},(r,c,w)=>{if(c.cursor===500)w.__mmhSessionEpochV1239+=2;return r;});
await rejects(x.read('transactions',owner),/Account session changed/);
x=makeReader({transactions:rows},(r,c,w,u)=>{if(c.cursor===500)u.id='fixture-b';return r;});
await rejects(x.read('transactions',owner),/Account session changed/);
x=makeReader({transactions:rows},(r,c)=>c.cursor===500?{error:Error('simulated network failure')}:r);
await rejects(x.read('transactions',owner),/simulated network failure/);
x=makeReader({budgets:[{user_id:owner,budget_month:'2026-01-01'},{user_id:owner,budget_month:'2026-02-01'}]},null,1);
equal((await x.read('budgets',owner,'monthly_amount')).length,2,'composite budget key');
equal(x.calls[0].selected,'monthly_amount,user_id,budget_month','mandatory projected keys');
x=makeReader({recurring_transactions:[{...row(1),status:'active'},{...row(2),status:'paused'}]},null,1);
equal((await x.read('recurring_transactions',owner,'id',q=>q.eq('status','active'))).length,1,'filter preserved on every page');
equal(x.calls[1].filter[1],'active','filter preserved on continuation');
x=makeReader({financial_goals:[{...row('00000000-0000-0000-0000-000000000001')},{...row('00000000-0000-0000-0000-000000000002')}]},null,1);
equal((await x.read('financial_goals',owner)).length,2,'UUID cursor');
x=makeReader({transactions:[row('9007199254740992'),row('9007199254740993')]},null,1);
equal((await x.read('transactions',owner)).length,2,'exact bigint strings');
let release;
x=makeReader({crypto_wallet_movements:[row(1)]},(r,c)=>c.cursor===null?new Promise(resolve=>release=()=>resolve(r)):r);
const p=x.wallet(owner);equal(x.wallet(owner),p,'same epoch wallet request coalesces');
x.window.__mmhSessionEpochV1239+=2;
const oldRelease=release,newP=x.wallet(owner);equal(newP===p,false,'same UID new epoch starts new read');
oldRelease();release();await rejects(p,/Account session changed/);equal((await newP).length,1,'new wallet read completes');
// Execute actual main loadAll with synthetic controlled pending reads, not a duplicate coordinator.
function makeMain(){
 const window={__mmhSessionEpochV1239:1},session={id:owner};
 const jobs=[],painted=[];
 const db={from(){return {select(){return this},eq(){return this},limit(){return this},async maybeSingle(){return {data:null,error:null}}}}};
 const env=new Function('window','currentSessionUser','db','jobs','painted',`
 let loadAllPromiseV384=null,loadAllPromiseOwnerV1239='',loadAllPromiseEpochV1239=-1,mmhLoadFollowupR139=null,transactions=[],investments=[],rates={};
 const document={documentElement:{classList:{contains:()=>false}}},CustomEvent=class{constructor(){}};
 window.dispatchEvent=()=>{};
 const setDataErrorV384=()=>{},setDataLoadingV384=()=>{},mmhVaultCanQuietVerifyV1239=()=>false,mmhVaultRecoverOwnedLegacyConfigV1=()=>{},mmhVaultRestoreReferencedBuiltinAccountsV1=()=>{},loadRateInputs=()=>{};
 function render(){painted.push(transactions.map(x=>x.id));}
 function mmhPersonalSessionCurrentR139(s){return !!s?.owner&&s.owner===currentSessionUser.id&&s.epoch===window.__mmhSessionEpochV1239}
 function mmhPersonalReadAllV191(table,owner){if(table!=='transactions')return Promise.resolve([]);return new Promise(resolve=>jobs.push(id=>resolve([{id,user_id:owner}])));}
 function mmhPersonalReadWalletV191(){return Promise.resolve([]);}
 `+load+';return loadAll;')(window,session,db,jobs,painted);
 return {load:env,window,session,jobs,painted};
}
const tick=()=>new Promise(r=>setImmediate(r));
let m=makeMain();
const first=m.load();const second=m.load();equal(m.jobs.length,1,'normal refresh coalesces');
const forced=m.load({force:true}),forced2=m.load({force:true});
equal(m.jobs.length,1,'forced refresh waits behind active read');
m.window.__mmhPersonalLedgerRevisionR139=1;m.jobs[0](1);equal((await first).superseded,true,'old snapshot suppressed');await second;await tick();
equal(m.painted.length,0,'stale data never painted');equal(m.jobs.length,2,'one follow-up for multiple force requests');
m.jobs[1](2);equal((await forced).ok,true,'forced refresh completes');await forced2;equal(m.painted[0][0],2,'fresh data painted');
m=makeMain();const old=m.load(),oldForce=m.load({force:true});m.window.__mmhSessionEpochV1239+=2;
const fresh=m.load();equal(m.jobs.length,2,'new epoch read independent');m.jobs[0](1);equal((await old).ok,false,'old epoch read rejected');equal((await oldForce).ok,false,'old epoch follow-up rejected');m.jobs[1](3);equal((await fresh).ok,true,'new epoch succeeds');equal(m.painted.length,1,'only new epoch paints');equal(m.painted[0][0],3,'new epoch row');
assert(!app.includes("window.addEventListener('mmhvault:data-loaded',reload);"));checks++;
assert(app.includes("window.mmhCustomInvestRecords=[];window.mmhCustomInvestLoaded=false;"));checks++;
assert(app.includes("mmhPersonalReadAllV191('transactions',owner,'from_account,to_account')"));checks++;
console.log('PASS: '+checks+' pagination, cloud cap, session epoch, wallet dedupe, forced refresh and stale snapshot checks');

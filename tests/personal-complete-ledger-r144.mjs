import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const app=readFileSync(new URL('../app.html',import.meta.url),'utf8');
const cut=(a,b)=>{const i=app.indexOf(a),j=app.indexOf(b,i);assert(i>=0&&j>i);return app.slice(i,j)};
const script=id=>cut('<script id="'+id+'">','</script>').replace(/^<script[^>]*>/,'');
const load=cut('async function loadAll(opts={}){','let realtimeRefreshTimerV384');
const owner='fixture-a',row=id=>({id,user_id:owner});
let checks=0;function eq(a,b,msg){assert.equal(a,b,msg);checks++;}
function create(){
  const win={__mmhSessionEpochV1239:1},session={id:owner},fixture={rows:{transactions:[],investments:[],custom_investments:[],crypto_wallet_movements:[]},fail:'',wait:null},rendered=[],messages=[],events=[],storageCalls=[];
  const db={from(){return {select(){return this},eq(){return this},limit(){return this},async maybeSingle(){return {data:null,error:null}}}}};
  const code=new Function('window','currentSessionUser','fixture','db','rendered','messages','events','storageCalls',`
  const globalThis=window,document={documentElement:{classList:{contains:()=>false},dataset:{}}},navigator={onLine:true},CustomEvent=class{constructor(type,options){this.type=type;this.detail=options?.detail}};
  const localStorage={getItem(){storageCalls.push('read');return '{"transactions":[{"id":999}],"investments":[]}'},setItem(){storageCalls.push('write')},removeItem(){storageCalls.push('delete')}};
  const console={error(){},warn(){}};
  const listeners={};window.addEventListener=(n,fn)=>(listeners[n]??=[]).push(fn);window.dispatchEvent=e=>{events.push(e);for(const fn of listeners[e.type]||[])fn(e)};
  let loadAllPromiseV384=null,loadAllPromiseOwnerV1239='',loadAllPromiseEpochV1239=-1,mmhLoadFollowupR139=null,transactions=[],investments=[],rates={};
  const setDataErrorV384=m=>messages.push(m),setDataLoadingV384=()=>{},mmhVaultCanQuietVerifyV1239=()=>false,mmhVaultRecoverOwnedLegacyConfigV1=()=>{},mmhVaultRestoreReferencedBuiltinAccountsV1=()=>{},loadRateInputs=()=>{};
  function render(){rendered.push([transactions.slice(),investments.slice(),window.mmhWalletMovementsV174?.slice(),window.mmhCustomInvestRecords?.slice()]);}
  function mmhPersonalSessionStampR139(){return {owner:currentSessionUser?.id||'',epoch:Number(window.__mmhSessionEpochV1239)||0};}
  function mmhPersonalSessionCurrentR139(s){return !!s?.owner&&s.owner===currentSessionUser.id&&s.epoch===window.__mmhSessionEpochV1239}
  async function mmhPersonalReadAllV191(table){if(fixture.wait&&table==='transactions')await fixture.wait;if(fixture.fail===table)throw Error('simulated '+table);return fixture.rows[table].slice()}
  function mmhPersonalReadWalletV191(){return mmhPersonalReadAllV191('crypto_wallet_movements')}
  `+load+';window.loadAll=loadAll;'+script('mmhvault-v336-offline-cache-kernel')+';'+script('mmhvault-v334-data-lifecycle-kernel')+';return (...args)=>window.loadAll(...args);');
  return {win,session,fixture,rendered,messages,events,storageCalls,load:code(win,session,fixture,db,rendered,messages,events,storageCalls)};
}
let t=create();t.fixture.fail='crypto_wallet_movements';
let r=await t.load();eq(r.ok,false,'cold wallet failure');eq(r.retained,false,'no complete ledger');eq(t.rendered.length,0,'no partial render');eq(t.win.mmhvaultDataStateV334.status,'error','cold failure not stale');eq(t.storageCalls.length,0,'no partial storage restore');
eq(t.win.mmhvaultRestoreCacheV336(),false,'legacy compatibility restore disabled');eq(t.win.mmhvaultCacheSnapshotV336(),false,'legacy write disabled');eq(t.storageCalls.length,0,'no legacy storage touched');
t=create();r=await t.load();eq(r.ok,true,'zero-record complete load');eq(t.win.mmhvaultDataStateV334.status,'ready','complete empty data ready');t.fixture.fail='custom_investments';r=await t.load();eq(r.retained,true,'verified empty snapshot retained');eq(t.win.mmhvaultDataStateV334.status,'stale','verified zero-data stale on failure');
t=create();t.fixture.rows.crypto_wallet_movements=[row(2)];t.fixture.rows.custom_investments=[row(3)];r=await t.load();eq(r.ok,true,'wallet/custom-only complete');eq(t.rendered[0][2][0].id,2,'wallet data preserved');eq(t.rendered[0][3][0].id,3,'custom data preserved');t.fixture.fail='transactions';r=await t.load();eq(r.retained,true,'wallet/custom-only snapshot retained');eq(t.win.mmhWalletMovementsV174[0].id,2,'wallet unchanged on failure');eq(t.rendered.length,1,'no stale repaint');
t.win.__mmhSessionEpochV1239++;r=await t.load();eq(r.retained,false,'prior epoch cannot count as retained');eq(t.win.mmhvaultDataStateV334.status,'error','old session cannot mark new data stale');
t=create();let release;t.fixture.wait=new Promise(res=>release=res);const p=t.load();t.win.__mmhSessionEpochV1239++;t.fixture.wait=null;t.fixture.rows.transactions=[row(4)];r=await t.load();eq(r.ok,true,'new session load completes');const at=t.win.mmhvaultDataStateV334.lastLoadedAt;release();r=await p;eq(r.ok,false,'old session result rejected');eq(t.win.mmhvaultDataStateV334.status,'ready','old result cannot overwrite new state');eq(t.win.mmhvaultDataStateV334.lastLoadedAt,at,'old result cannot overwrite new timestamp');eq(t.rendered.length,1,'only new session rendered');eq(t.storageCalls.length,0,'successful load no disk ledger write');
console.log('PASS: '+checks+' complete-ledger, legacy cache, stale-state and epoch checks');

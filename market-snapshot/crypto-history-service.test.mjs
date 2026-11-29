// Native local SQLite integration fixture. No external data or network.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHistoryStore,HISTORY_SCHEMA} from './crypto-history-store.mjs';
import {createQuoteHistoryReader} from './crypto-history-reader.mjs';
const day=86400000,end=60*day,source='fixture-only',symbol='TESTUSDT';
const allowedSymbols=new Set([symbol]);
const policy={source,retentionAllowed:true,publicationAllowed:true,maxRetentionMs:30*day};
const db=new DatabaseSync(':memory:');
let now=end-30*day,reads=0,writes=0;
function transaction(fn){
 db.exec('BEGIN IMMEDIATE');
 try{const result=fn({run:(sql,...p)=>{writes++;return db.prepare(sql).run(...p)},all:(sql,...p)=>{reads++;return db.prepare(sql).all(...p)}});db.exec('COMMIT');return result}
 catch(e){db.exec('ROLLBACK');throw e}
}
try{
 db.exec(HISTORY_SCHEMA);
 const store=createHistoryStore({transaction,allowedSymbols,policy,clock:()=>now});
 const reader=p=>createQuoteHistoryReader({readSnapshots:store.readSnapshots,allowedSymbols,policy:p,clock:()=>now});
 const snapshot=price=>({version:1,source,asOf:now,fetchedAt:now,quotes:[{symbol,unit:'USDT',price,at:now}]});
 for(const [offset,price] of [[30,1],[7,2],[1,3],[0,4]]){now=end-offset*day;assert.equal(await store.append(snapshot(price)),true)}
 const before=writes;
 const app=reader(policy),landing=reader(policy);
 for(const [range,expected] of [['24H',[3,4]],['7D',[2,3,4]],['30D',[1,2,3,4]]]){
  const a=await app.readHistory({symbol,range}),b=await landing.readHistory({symbol,range});
  assert.deepEqual(a,b);
  assert.deepEqual(a.observations.map(p=>p.price),expected);
  assert.equal(a.covered,true);
  assert.equal(a.unit,'USDT');
 }
 assert.equal(reads,6);
 assert.equal(writes,before);
 const oldReads=reads;
 assert.equal(await reader({...policy,retentionAllowed:false}).readHistory({symbol,range:'24H'}),null);
 assert.equal(await reader({...policy,maxRetentionMs:day}).readHistory({symbol,range:'7D'}),null);
 assert.equal(await app.readHistory({symbol:'OTHERUSDT',range:'24H'}),null);
 assert.equal(reads,oldReads);
 assert.equal(await store.append(snapshot(99)),true);
 assert.deepEqual((await app.readHistory({symbol,range:'24H'})).observations.map(p=>p.price),[3]);
 assert.equal((await landing.readHistory({symbol,range:'24H'})).covered,false);
 now+=31*day;
 assert.equal(await store.pruneExpired(),true);
 const expired=await app.readHistory({symbol,range:'30D'});
 assert.equal(expired.covered,false);
 assert.equal(expired.observations.length,0);
 console.log('history store + reader integration: 28 assertions passed');
}finally{db.close()}

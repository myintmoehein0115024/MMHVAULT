// Local SQLite fixture only. Node 22+; no cloud connection or credentials.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createQuoteCacheService} from './crypto-cache-service.mjs';
import {INTERVAL_MS,WINDOW_MS} from './crypto-budget.mjs';
const dir=mkdtempSync(join(tmpdir(),'quote-fixture-'));
const path=join(dir,'test.sqlite');
function open(){
 const db=new DatabaseSync(path);db.exec('CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY,v TEXT NOT NULL)');
 let queue=Promise.resolve();
 const store={transaction(fn){const run=queue.then(async()=>{
  db.exec('BEGIN IMMEDIATE');
  try{const result=await fn({get:async k=>{const row=db.prepare('SELECT v FROM kv WHERE k=?').get(k);return row?JSON.parse(row.v):undefined},put:async(k,v)=>{db.prepare('INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k,JSON.stringify(v))}});db.exec('COMMIT');return result}catch(e){db.exec('ROLLBACK');throw e}
 });queue=run.catch(()=>{});return run}};
 return {store,close:()=>db.close()};
}
let handle;
try{
 handle=open();let now=WINDOW_MS,calls=0;
 const policy={publicationAllowed:true,quotaVerified:true,scheduleEnabled:true,verifiedBudget:2};
 const allowedSymbols=new Set(['BTCUSDT']);
 const fetchQuotes=async()=>{calls++;now+=100;return [{symbol:'BTCUSDT',lastPrice:'1',priceChangePercent:'0',closeTime:now,count:1}]};
 const service=(p=policy)=>createQuoteCacheService({store:handle.store,fetchQuotes,allowedSymbols,policy:p,clock:()=>now});
 const disabled=service({});
 assert.equal(await disabled.refreshScheduled(),'disabled');
 assert.equal(await disabled.readPublic(),null);
 assert.equal(calls,0);
 assert.equal(await service().refreshScheduled(),'invalid-state');
 assert.equal(calls,0);
 await handle.store.transaction(tx=>tx.put('crypto-budget-v1',{version:1,paused:false,attempts:[]}));
 const start=now;
 assert.equal(await service().refreshScheduled(),'updated');
 const first=await service().readPublic();
 assert.equal(first.asOf,start+100);
 assert.equal(first.fetchedAt,start+100);
 assert.equal(first.quotes[0].stale,false);
 handle.close();handle=open();
 assert.deepEqual(await service().readPublic(),first);
 assert.equal(await service().refreshScheduled(),'too-soon');
 assert.equal(calls,1);
 now=start+INTERVAL_MS+100;
 assert.equal(await service().refreshScheduled(),'updated');
 now+=INTERVAL_MS;
 assert.equal(await service().refreshScheduled(),'exhausted');
 assert.equal(calls,2);
 assert.equal((await service().readPublic()).quotes[0].stale,true);
 await handle.store.transaction(async tx=>{const s=await tx.get('crypto-public-snapshot-v1');s.quotes[0].price=-1;await tx.put('crypto-public-snapshot-v1',s)});
 assert.equal(await service().readPublic(),null);
 console.log('quote service SQLite fixture: 17 assertions passed');
}finally{handle?.close();rmSync(dir,{recursive:true,force:true})}

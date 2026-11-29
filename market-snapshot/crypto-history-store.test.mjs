import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {HISTORY_SCHEMA,createHistoryStore} from './crypto-history-store.mjs';
const dir=mkdtempSync(join(tmpdir(),'history-fixture-')),file=join(dir,'fixture.sqlite');
const day=86400000,base=40*day,symbol='TESTUSDT',source='fixture-only';
let now=base,db,transactions=0;
const policy={source,retentionAllowed:true,publicationAllowed:true,maxRetentionMs:30*day};
function open(){db=new DatabaseSync(file);db.exec(HISTORY_SCHEMA)}
function transaction(fn){transactions++;db.exec('BEGIN IMMEDIATE');try{const value=fn({run:(sql,...p)=>db.prepare(sql).run(...p),all:(sql,...p)=>db.prepare(sql).all(...p)});db.exec('COMMIT');return value}catch(e){db.exec('ROLLBACK');throw e}}
const store=(p=policy)=>createHistoryStore({transaction,allowedSymbols:new Set([symbol]),policy:p,clock:()=>now});
const snap=(price=1,at=now-100)=>({version:1,source,asOf:at,fetchedAt:now,quotes:[{symbol,unit:'USDT',price,at}]});
const read=(s=store(),start=now-day)=>s.readSnapshots({source,symbol,start,end:now,limit:2976});
try{
 open();
 assert.equal(await store({}).append(snap()),false);
 assert.equal(await read(store({})),null);
 assert.equal(transactions,0);
 assert.equal(await store().append({...snap(),source:'other'}),false);
 assert.equal(await store().append(snap(-1)),false);
 assert.equal(await store().append(snap()),true);
 assert.equal(await store().append(snap()),true);
 assert.equal((await read()).length,1);
 assert.equal((await read())[0].fetchedAt,base);
 db.close();open();
 assert.equal((await read())[0].quotes[0].price,1);
 assert.equal(await store().append(snap(2)),true);
 assert.equal((await read()).length,0);
 assert.equal(await store().append(snap(1)),true);
 assert.equal((await read()).length,0);
 now+=900000;
 assert.equal(await store().append(snap(3)),true);
 assert.equal((await read())[0].quotes[0].price,3);
 assert.equal(await store().readSnapshots({source:'other',symbol,start:now-day,end:now,limit:2976}),null);
 assert.equal(await store().readSnapshots({source,symbol,start:now-31*day,end:now,limit:2976}),null);
 assert.equal(await store().readSnapshots({source,symbol,start:now-day,end:now,limit:2977}),null);
 assert.equal((await store().readSnapshots({source,symbol,start:now-30*day-1,end:now-1,limit:2976})).length,0);
 assert.equal((await store().readSnapshots({source,symbol,start:now-30*day,end:now,limit:2976})).length,1);
 now+=30*day;
 assert.equal(await store().pruneExpired(),true);
 assert.equal(db.prepare('SELECT count(*) AS n FROM crypto_history_observations_v1').get().n,0);
 // Stress point cap using synthetic high-frequency fixtures, not a proposed polling rate.
 now=base+60*day;
 for(let i=0;i<2980;i++){now++;await store().append(snap(1,now))}
 assert.equal(db.prepare('SELECT count(*) AS n FROM crypto_history_observations_v1').get().n,2976);
 assert.equal((await read()).length,2976);
 console.log('history storage: 25 assertions passed (isolated SQLite fixture)');
}finally{db?.close();rmSync(dir,{recursive:true,force:true})}

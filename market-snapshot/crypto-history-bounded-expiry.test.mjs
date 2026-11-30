// Disposable SQLite; seeded synthetic backlog only.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {HISTORY_SCHEMA,EXPIRY_BATCH_LIMIT,createHistoryStore} from './crypto-history-store.mjs';
const db=new DatabaseSync(':memory:'),day=86400000,now=60*day,cutoff=now-30*day,source='fixture',symbol='TESTUSDT';
const deletes=[];
const transaction=fn=>{db.exec('BEGIN IMMEDIATE');try{const result=fn({run:(sql,...args)=>{const r=db.prepare(sql).run(...args);if(sql.includes('crypto_history_expiry_v1'))deletes.push(Number(r.changes));return r},all:(sql,...args)=>db.prepare(sql).all(...args)});db.exec('COMMIT');return result}catch(e){db.exec('ROLLBACK');throw e}};
const count=(s)=>db.prepare('SELECT count(*) AS n FROM crypto_history_observations_v1 WHERE source=?').get(s).n;
try{
 db.exec(HISTORY_SCHEMA);
 const insert=db.prepare('INSERT INTO crypto_history_observations_v1(source,symbol,at,price,fetched_at) VALUES(?,?,?,?,?)');
 db.exec('BEGIN');
 for(let i=0;i<600;i++)insert.run(source,symbol,cutoff-600+i,1,cutoff-600+i);
 insert.run(source,symbol,cutoff,2,cutoff);
 insert.run('other',symbol,cutoff-1,3,cutoff-1);
 db.exec('COMMIT');
 const store=createHistoryStore({transaction,allowedSymbols:new Set([symbol]),clock:()=>now,policy:{source,retentionAllowed:true,publicationAllowed:true,maxRetentionMs:30*day}});
 const snap={version:1,source,asOf:now,fetchedAt:now,quotes:[{symbol,unit:'USDT',price:4,at:now}]};
 assert.equal(EXPIRY_BATCH_LIMIT,256);
 assert.equal(await store.append(snap),false);
 assert.equal(count(source),345);
 assert.equal(await store.pruneExpired(),false);
 assert.equal(count(source),89);
 const visible=await store.readSnapshots({source,symbol,start:cutoff,end:now,limit:2976});
 assert.deepEqual(visible.map(s=>s.asOf),[cutoff]);
 assert.equal(await store.append(snap),true);
 assert.equal(count(source),2);
 assert.equal(count('other'),1);
 assert.equal(await store.pruneExpired(),true);
 assert.deepEqual(deletes,[256,256,88,0]);
 const sql='DELETE FROM crypto_history_observations_v1 WHERE (source,symbol,at) IN (SELECT source,symbol,at FROM crypto_history_observations_v1 INDEXED BY crypto_history_expiry_v1 WHERE source=? AND at<? ORDER BY at LIMIT ?)';
 const plan=db.prepare('EXPLAIN QUERY PLAN '+sql).all(source,cutoff,256).map(r=>r.detail).join(' ');
 assert.match(plan,/crypto_history_expiry_v1/);
 assert.match(plan,/PRIMARY KEY/);
 console.log('Bounded expiry batch: SQLite fixture passed');
}finally{db.close()}

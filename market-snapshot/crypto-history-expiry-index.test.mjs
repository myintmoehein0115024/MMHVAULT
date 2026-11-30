// Isolated SQLite query-plan regression. No cloud binding or network.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
const db=new DatabaseSync(':memory:');
const table='crypto_history_observations_v1';
const schema='CREATE TABLE crypto_history_observations_v1 (source TEXT NOT NULL,symbol TEXT NOT NULL,at INTEGER NOT NULL,price REAL NOT NULL,fetched_at INTEGER NOT NULL,conflict INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(source,symbol,at)) WITHOUT ROWID';
const expiry='CREATE INDEX IF NOT EXISTS crypto_history_expiry_v1 ON crypto_history_observations_v1(source,at)';
const old='DELETE FROM crypto_history_observations_v1 WHERE source=? AND at<?';
const indexed='DELETE FROM crypto_history_observations_v1 INDEXED BY crypto_history_expiry_v1 WHERE source=? AND at<?';
try{
 db.exec(schema);
 const insert=db.prepare('INSERT INTO crypto_history_observations_v1 VALUES (?,?,?,?,?,0)');
 db.exec('BEGIN');
 for(let i=0;i<50;i++)for(let t=0;t<2880;t++)insert.run('fixture','S'+i+'USDT',t,1,t);
 insert.run('other','TESTUSDT',0,1,0);
 db.exec('COMMIT');
 const plan=sql=>db.prepare('EXPLAIN QUERY PLAN '+sql).all('fixture',1).map(x=>x.detail).join(' ');
 assert.match(plan(old),/PRIMARY KEY/);
 db.exec('SAVEPOINT baseline');
 assert.equal(db.prepare(old).run('fixture',1).changes,50);
 db.exec('ROLLBACK TO baseline; RELEASE baseline');
 db.exec(expiry);
 assert.match(plan(indexed),/crypto_history_expiry_v1.*source=\? AND at<\?/);
 assert.equal(db.prepare(indexed).run('fixture',1).changes,50);
 assert.equal(db.prepare('SELECT count(*) AS n FROM '+table+' WHERE source=?').get('fixture').n,143950);
 assert.equal(db.prepare('SELECT count(*) AS n FROM '+table+' WHERE source=?').get('other').n,1);
 assert.equal(db.prepare(indexed).run('fixture',1).changes,0);
 console.log('expiry index regression: 7 assertions passed');
}finally{db.close()}

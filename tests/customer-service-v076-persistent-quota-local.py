"""Offline synthetic persistent quota and attachment receipt contract; not production auth."""
import sqlite3, tempfile, hashlib, json, threading
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager

SCHEMA = '''
CREATE TABLE actor(id TEXT PRIMARY KEY, epoch INTEGER NOT NULL, enabled INTEGER NOT NULL);
CREATE TABLE thread(id TEXT PRIMARY KEY, owner TEXT NOT NULL, revision INTEGER NOT NULL, active INTEGER NOT NULL);
CREATE TABLE charge(month TEXT NOT NULL, actor TEXT NOT NULL, bytes INTEGER NOT NULL CHECK(bytes>=0), PRIMARY KEY(month,actor));
CREATE TABLE operation(actor TEXT NOT NULL, epoch INTEGER NOT NULL, thread TEXT NOT NULL, op TEXT NOT NULL, revision INTEGER NOT NULL, month TEXT NOT NULL, reserved INTEGER NOT NULL, state TEXT NOT NULL, digest TEXT, PRIMARY KEY(actor,epoch,thread,op));
CREATE TABLE message(actor TEXT NOT NULL, epoch INTEGER NOT NULL, thread TEXT NOT NULL, op TEXT NOT NULL, digest TEXT NOT NULL, revision INTEGER NOT NULL, PRIMARY KEY(actor,epoch,thread,op));
'''
class Ledger:
    def __init__(self,path,mode='closed'):
        self.db=sqlite3.connect(path,timeout=5,isolation_level=None)
        self.mode=mode
    @contextmanager
    def tx(self):
        self.db.execute('BEGIN IMMEDIATE')
        try:
            yield
            self.db.execute('COMMIT')
        except BaseException:
            self.db.execute('ROLLBACK');raise
    def row(self,sql,args=()):return self.db.execute(sql,args).fetchone()
    def valid(self,a,e,t):
        return self.mode=='synthetic-only' and self.row('SELECT revision FROM thread JOIN actor ON actor.id=thread.owner WHERE thread.id=? AND actor.id=? AND actor.epoch=? AND actor.enabled=1 AND thread.active=1',(t,a,e))
    def usage(self,month,a=None):
        return self.row('SELECT coalesce(sum(bytes),0) FROM charge WHERE month=?'+(' AND actor=?' if a else ''),(month,a) if a else (month,))[0]
    def reserve(self,a,e,t,op,rev,month,size):
        with self.tx():
            if self.valid(a,e,t)!=(rev,):return 'denied'
            if type(size) is not int or not 1<=size<=100 or month not in ('2026-12','2027-01'):return 'invalid'
            key=(a,e,t,op)
            old=self.row('SELECT revision,month,reserved,state FROM operation WHERE actor=? AND epoch=? AND thread=? AND op=?',key)
            if old:return 'duplicate' if old[:3]==(rev,month,size) else 'conflict'
            if self.row("SELECT 1 FROM operation WHERE actor=? AND thread=? AND state IN ('reserved','unknown')",(a,t)):return 'busy'
            if self.usage(month)+size>180 or self.usage(month,a)+size>100:return 'quota'
            self.db.execute('INSERT INTO charge VALUES(?,?,?) ON CONFLICT(month,actor) DO UPDATE SET bytes=bytes+excluded.bytes',(month,a,size))
            self.db.execute("INSERT INTO operation VALUES(?,?,?,?,?,?,?,'reserved',NULL)",(*key,rev,month,size))
            return 'reserved'
    def commit(self,a,e,t,op,rev,data,fail=False):
        with self.tx():
            if not self.valid(a,e,t):return 'denied'
            key=(a,e,t,op);old=self.row('SELECT revision,reserved,state,digest FROM operation WHERE actor=? AND epoch=? AND thread=? AND op=?',key)
            if not old or not isinstance(data,bytes) or not data or len(data)>old[1]:return 'invalid'
            digest=hashlib.sha256(data).hexdigest()
            if old[2]=='committed':return 'duplicate' if old[3]==digest else 'conflict'
            if old[2]!='reserved' or old[0]!=rev or self.valid(a,e,t)!=(rev,):return 'denied'
            self.db.execute('INSERT INTO message VALUES(?,?,?,?,?,?)',(*key,digest,rev+1))
            self.db.execute('UPDATE thread SET revision=revision+1 WHERE id=?',(t,))
            if fail:raise RuntimeError('injected rollback')
            self.db.execute("UPDATE operation SET state='committed',digest=? WHERE actor=? AND epoch=? AND thread=? AND op=?",(digest,*key))
            return 'committed'
    def uncertain(self,a,e,t,op):
        with self.tx():
            if not self.valid(a,e,t):return 'denied'
            n=self.db.execute("UPDATE operation SET state='unknown' WHERE actor=? AND epoch=? AND thread=? AND op=? AND state='reserved'",(a,e,t,op)).rowcount
            return 'unknown' if n else 'unchanged'
    def receipt(self,a,e,t,op):
        if not self.valid(a,e,t):return 'denied'
        r=self.row('SELECT state FROM operation WHERE actor=? AND epoch=? AND thread=? AND op=?',(a,e,t,op))
        return r[0] if r else 'unknown'
    def close(self):self.db.close()

def run():
    checks=[]
    def check(name,value):
        assert value,name;checks.append(name)
    with tempfile.TemporaryDirectory(prefix='mmh-v076-') as tmp:
        p=Path(tmp)/'ledger.db';l=Ledger(p,'synthetic-only');l.db.executescript(SCHEMA)
        l.db.executemany('INSERT INTO actor VALUES(?,?,1)', [('m1',1),('m2',1),('m3',1)])
        l.db.executemany('INSERT INTO thread VALUES(?,?,1,1)', [('t1','m1'),('t2','m2'),('t3','m3')])
        dec='2026-12';jan='2027-01';r=lambda a='m1',e=1,t='t1',op='a',rev=1,month=dec,size=60:l.reserve(a,e,t,op,rev,month,size)
        closed=Ledger(p);check('default closed',closed.reserve('m1',1,'t1','a',1,dec,60)=='denied');closed.close()
        check('member isolation',r('m2',t='t1')=='denied')
        check('invalid size',r(size=101)=='invalid')
        check('reservation',r()=='reserved')
        check('duplicate no second charge',r()=='duplicate' and l.usage(dec)==60)
        check('changed reservation conflict',r(size=61)=='conflict')
        check('pending blocks another op',r(op='b')=='busy')
        l.close();l=Ledger(p,'synthetic-only')
        check('reopen reservation and quota',l.receipt('m1',1,'t1','a')=='reserved' and l.usage(dec,'m1')==60)
        try:l.commit('m1',1,'t1','a',1,b'fixture',True)
        except RuntimeError:pass
        else:raise AssertionError('expected rollback')
        check('rollback all writes',l.row('SELECT count(*) FROM message')[0]==0 and l.valid('m1',1,'t1')==(1,) and l.receipt('m1',1,'t1','a')=='reserved')
        check('failed write charge retained',l.usage(dec)==60)
        check('oversized commit rejected',l.commit('m1',1,'t1','a',1,b'x'*61)=='invalid')
        check('atomic commit',l.commit('m1',1,'t1','a',1,b'fixture')=='committed')
        l.close();l=Ledger(p,'synthetic-only')
        check('receipt survives reopen',l.receipt('m1',1,'t1','a')=='committed')
        check('same digest no duplicate',l.commit('m1',1,'t1','a',1,b'fixture')=='duplicate' and l.row('SELECT count(*) FROM message')[0]==1)
        check('different digest conflict',l.commit('m1',1,'t1','a',1,b'other')=='conflict')
        check('actor cap',r(op='b',rev=2,size=41)=='quota')
        check('second actor reserved',r('m2',t='t2',size=80)=='reserved')
        check('global cap',r('m3',t='t3',size=41)=='quota')
        check('uncertain operation retains charge',l.uncertain('m2',1,'t2','a')=='unknown' and l.usage(dec)==140)
        l.close();l=Ledger(p,'synthetic-only')
        check('uncertain persists across reopen',l.receipt('m2',1,'t2','a')=='unknown')
        check('unknown prevents resend',l.commit('m2',1,'t2','a',1,b'fixture')=='denied' and r('m2',t='t2',op='b',month=jan,size=10)=='busy')
        l.db.execute("UPDATE actor SET epoch=2 WHERE id='m2'")
        check('revoked epoch denied',l.receipt('m2',1,'t2','a')=='denied')
        check('new epoch cannot bypass unknown',r('m2',2,'t2','b',1,jan,10)=='busy')
        check('new epoch does not reset charge',l.usage(dec,'m2')==80)
        check('new month independent',r(op='jan',rev=2,month=jan,size=90)=='reserved' and l.usage(jan)==90 and l.usage(dec)==140)
        l.db.execute("UPDATE thread SET revision=3 WHERE id='t1'")
        check('stale revision commit denied',l.commit('m1',1,'t1','jan',2,b'fixture')=='denied')
        l.db.execute("UPDATE thread SET active=0 WHERE id='t1'")
        check('closed thread receipt denied',l.receipt('m1',1,'t1','a')=='denied')
        check('other member intact',l.valid('m3',1,'t3')==(1,))
        # Two independent connections contend for 40 remaining global bytes.
        l.db.execute("INSERT INTO actor VALUES('m4',1,1)");l.db.execute("INSERT INTO thread VALUES('t4','m4',1,1)")
        barrier=threading.Barrier(2)
        def worker(a,t):
            q=Ledger(p,'synthetic-only')
            try:barrier.wait(timeout=5);return q.reserve(a,1,t,'race',1,dec,30)
            finally:q.close()
        with ThreadPoolExecutor(2) as pool:
            f=pool.submit(worker,'m3','t3');g=pool.submit(worker,'m4','t4');out=sorted([f.result(),g.result()])
        check('independent concurrent connections one admitted',out==['quota','reserved'])
        check('concurrent cap preserved',l.usage(dec)==170)
        l.close()
    check('fixture directory cleaned',not p.exists())
    print(json.dumps({'passed':len(checks),'checks':checks,'sqlite':sqlite3.sqlite_version}))
if __name__=='__main__':run()

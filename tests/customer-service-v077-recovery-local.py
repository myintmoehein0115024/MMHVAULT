"""Synthetic SQLite + local file recovery contract. Never deploy as cloud storage/auth.
All fixture file writers and recovery share the SQLite write lock. Cloud writers do not.
"""
import hashlib, json, re, sqlite3, tempfile
from pathlib import Path
from contextlib import contextmanager

class Recovery:
    def __init__(self, root, mode='closed'):
        self.root=Path(root); self.db=sqlite3.connect(self.root/'fixture.db',isolation_level=None,timeout=5)
        self.mode=mode
    @contextmanager
    def tx(self):
        self.db.execute('BEGIN IMMEDIATE')
        try:
            yield
            self.db.execute('COMMIT')
        except BaseException:
            self.db.execute('ROLLBACK'); raise
    def row(self, sql, args=()): return self.db.execute(sql,args).fetchone()
    def setup(self):
        self.db.executescript('''CREATE TABLE member(id TEXT PRIMARY KEY,epoch INTEGER NOT NULL,active INTEGER NOT NULL);
CREATE TABLE thread(id TEXT PRIMARY KEY,member TEXT NOT NULL,rev INTEGER NOT NULL,active INTEGER NOT NULL);
CREATE TABLE task(id TEXT PRIMARY KEY,member TEXT NOT NULL,thread TEXT NOT NULL,epoch INTEGER NOT NULL,rev INTEGER NOT NULL,deadline INTEGER NOT NULL,fence INTEGER NOT NULL,state TEXT NOT NULL,digest TEXT);
CREATE TABLE message(id TEXT PRIMARY KEY,thread TEXT NOT NULL,digest TEXT NOT NULL);
CREATE TABLE charge(member TEXT PRIMARY KEY,bytes INTEGER NOT NULL);
CREATE TABLE clock(now INTEGER NOT NULL);
INSERT INTO clock VALUES(1000); INSERT INTO member VALUES('m1',1,1),('m2',1,1); INSERT INTO thread VALUES('t1','m1',1,1),('t2','m2',1,1);''')
    def time(self): return self.row('SELECT now FROM clock')[0]
    def advance(self,n): self.db.execute('UPDATE clock SET now=now+?',(n,))
    def valid(self,a,e,t):
        return self.mode=='synthetic-only' and self.row('SELECT rev FROM thread JOIN member ON member.id=thread.member WHERE thread.id=? AND member.id=? AND epoch=? AND thread.active=1 AND member.active=1',(t,a,e))
    def task(self,k): return self.row('SELECT member,thread,epoch,rev,deadline,fence,state,digest FROM task WHERE id=?',(k,))
    def file(self,k):
        if not isinstance(k,str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,64}',k): raise ValueError('invalid id')
        return self.root/(k+'.bin')
    def reserve(self,a,e,t,rev,k):
        with self.tx():
            if self.valid(a,e,t)!=(rev,):return 'denied'
            try:self.file(k)
            except ValueError:return 'invalid'
            old=self.task(k)
            if old:return 'duplicate' if old[:4]==(a,t,e,rev) else 'conflict'
            if self.row("SELECT 1 FROM task WHERE thread=? AND state IN ('reserved','dispatched','recovering')",(t,)):return 'busy'
            if self.row('SELECT coalesce(sum(bytes),0) FROM charge')[0]+4>40:return 'quota'
            self.db.execute('INSERT INTO charge VALUES(?,4) ON CONFLICT(member) DO UPDATE SET bytes=bytes+4',(a,))
            self.db.execute("INSERT INTO task VALUES(?,?,?,?,?,?,1,'reserved',NULL)",(k,a,t,e,rev,self.time()+10))
            return 'reserved'
    def dispatch(self,a,e,t,k,f):
        with self.tx():
            x=self.task(k)
            if not x or x[:3]!=(a,t,e) or self.valid(a,e,t)!=(x[3],) or x[4]<=self.time() or x[5]!=f or x[6]!='reserved':return 'denied'
            self.db.execute("UPDATE task SET state='dispatched' WHERE id=?",(k,));return 'dispatched'
    def write(self,a,e,t,k,f,data,interrupt=False):
        with self.tx():
            x=self.task(k)
            if not x or x[:3]!=(a,t,e) or self.valid(a,e,t)!=(x[3],) or x[4]<=self.time() or x[5]!=f or x[6]!='dispatched':return 'denied'
            if type(data) is not bytes or len(data)!=4:return 'invalid'
            # Exclusive file creation; no overwrites. The lock spans the entire local side effect.
            try:
                with self.file(k).open('xb') as out:out.write(data)
            except FileExistsError:return 'unknown'
            if interrupt:raise RuntimeError('injected interruption after file write')
            digest=hashlib.sha256(data).hexdigest()
            self.db.execute('INSERT INTO message VALUES(?,?,?)',(k,t,digest))
            self.db.execute('UPDATE thread SET rev=rev+1 WHERE id=?',(t,))
            self.db.execute("UPDATE task SET state='committed',digest=? WHERE id=?",(digest,k));return 'committed'
    def recover(self,k,fail=False):
        # Trusted fixture worker only; NOT a client-callable authorization mechanism.
        with self.tx():
            if self.mode!='synthetic-only':return 'denied'
            x=self.task(k)
            if not x:return 'missing'
            if x[6] in ('committed','aborted'):return x[6]
            if x[4]>self.time():return 'not_due'
            if self.row('SELECT 1 FROM message WHERE id=?',(k,)):return 'inconsistent'
            # Fence previous writers under the same lock. No writer can start after this.
            if x[6]!='recovering':self.db.execute("UPDATE task SET state='recovering',fence=fence+1 WHERE id=?",(k,))
            if self.file(k).exists():self.file(k).unlink()
            if fail:raise RuntimeError('injected interruption after unlink')
            if self.file(k).exists():return 'pending'
            self.db.execute("UPDATE task SET state='aborted' WHERE id=?",(k,));return 'aborted'
    def receipt(self,a,e,t,k):
        if not self.valid(a,e,t):return 'denied'
        x=self.task(k)
        return x[6] if x and x[:3]==(a,t,e) else 'unknown'
    def close(self):self.db.close()

def run():
    checks=[]
    def check(n,v):assert v,n;checks.append(n)
    with tempfile.TemporaryDirectory(prefix='mmh-v077-') as tmp:
        r=Recovery(tmp,'synthetic-only');r.setup()
        closed=Recovery(tmp);check('default closed',closed.recover('a')=='denied');closed.close()
        check('other member denied',r.reserve('m2',1,'t1',1,'a')=='denied')
        check('unsafe id rejected',r.reserve('m1',1,'t1',1,'../x')=='invalid')
        check('reserve',r.reserve('m1',1,'t1',1,'a')=='reserved')
        check('before expiry held',r.recover('a')=='not_due')
        check('pending blocks another',r.reserve('m1',1,'t1',1,'b')=='busy')
        r.advance(10);check('expired cannot dispatch',r.dispatch('m1',1,'t1','a',1)=='denied')
        check('expired undispatched recovered',r.recover('a')=='aborted' and r.task('a')[5]==2)
        check('charge retained',r.row('SELECT bytes FROM charge WHERE member=?',('m1',))==(4,))
        check('old operation not resurrected',r.reserve('m1',1,'t1',1,'a')=='duplicate' and r.task('a')[6]=='aborted')
        check('next operation allowed',r.reserve('m1',1,'t1',1,'b')=='reserved')
        check('dispatch records intent',r.dispatch('m1',1,'t1','b',1)=='dispatched')
        try:r.write('m1',1,'t1','b',1,b'demo',True)
        except RuntimeError:pass
        else:raise AssertionError('missing interruption')
        check('orphan actual file, no message',r.file('b').read_bytes()==b'demo' and not r.row('SELECT 1 FROM message WHERE id=?',('b',)))
        r.close();r=Recovery(tmp,'synthetic-only')
        check('reopen preserves intent',r.receipt('m1',1,'t1','b')=='dispatched')
        check('no blind retry',r.write('m1',1,'t1','b',1,b'demo')=='unknown')
        check('no early cleanup',r.recover('b')=='not_due' and r.file('b').exists())
        r.advance(10)
        try:r.recover('b',True)
        except RuntimeError:pass
        else:raise AssertionError('missing interruption')
        check('unlink happened, transaction rolled back',not r.file('b').exists() and r.task('b')[6]=='dispatched')
        r.close();r=Recovery(tmp,'synthetic-only')
        check('late writer denied after interrupted cleanup',r.write('m1',1,'t1','b',1,b'demo')=='denied')
        check('recovery after reopen',r.recover('b')=='aborted' and r.task('b')[5]==2)
        check('duplicate recovery safe',r.recover('b')=='aborted' and r.task('b')[5]==2)
        check('other member isolated',r.receipt('m2',1,'t2','b')=='unknown')
        check('new send after reconciliation',r.reserve('m1',1,'t1',1,'c')=='reserved' and r.dispatch('m1',1,'t1','c',1)=='dispatched')
        check('wrong fence denied',r.write('m1',1,'t1','c',2,b'demo')=='denied')
        check('commit actual local file',r.write('m1',1,'t1','c',1,b'demo')=='committed' and r.file('c').read_bytes()==b'demo')
        check('committed receipt',r.receipt('m1',1,'t1','c')=='committed' and r.row('SELECT digest FROM message WHERE id=?',('c',))[0]==hashlib.sha256(b'demo').hexdigest())
        r.advance(20);check('committed file preserved',r.recover('c')=='committed' and r.file('c').exists())
        check('second member send',r.reserve('m2',1,'t2',1,'d')=='reserved' and r.dispatch('m2',1,'t2','d',1)=='dispatched')
        r.db.execute("UPDATE member SET epoch=2 WHERE id='m2'")
        check('revoked writer denied',r.write('m2',1,'t2','d',1,b'demo')=='denied')
        check('new epoch cannot bypass pending',r.reserve('m2',2,'t2',1,'e')=='busy')
        r.advance(10);check('trusted recovery after epoch change',r.recover('d')=='aborted')
        check('old receipt hidden',r.receipt('m2',1,'t2','d')=='denied')
        check('new epoch can reserve after recovery',r.reserve('m2',2,'t2',1,'e')=='reserved')
        check('no quota refund',r.row('SELECT sum(bytes) FROM charge')==(20,))
        check('only committed message remains',r.row('SELECT count(*) FROM message')==(1,))
        r.close()
    check('temporary directory removed',not Path(tmp).exists())
    print(json.dumps({'passed':len(checks),'checks':checks,'sqlite':sqlite3.sqlite_version}))
if __name__=='__main__':run()

"""V0.5.0 local SQLite concurrency evidence only; NOT a deployable auth service."""
import concurrent.futures as futures
import hashlib, json, secrets, sqlite3, tempfile, threading, time
from pathlib import Path


def digest(token):
    return hashlib.sha256(token.encode('ascii')).digest()


def token():
    return secrets.token_urlsafe(32)


def run():
    results = {}
    def check(name, value):
        results[name] = bool(value)
        if not value:
            raise AssertionError(name)
    with tempfile.TemporaryDirectory(prefix='mmh-cs-v050-') as tmp:
        db = Path(tmp) / 'fixture.sqlite'
        def connect():
            c = sqlite3.connect(db, timeout=5, isolation_level=None)
            c.execute('PRAGMA foreign_keys=ON')
            return c
        def txn(fn):
            c = connect()
            try:
                c.execute('BEGIN IMMEDIATE')
                out = fn(c)
                c.execute('COMMIT')
                return out
            except BaseException:
                c.execute('ROLLBACK')
                raise
            finally:
                c.close()
        c = connect()
        c.executescript('''CREATE TABLE staff(id TEXT PRIMARY KEY, epoch INTEGER NOT NULL, enabled INTEGER NOT NULL);
        CREATE TABLE challenge(digest BLOB PRIMARY KEY, staff TEXT REFERENCES staff(id), epoch INTEGER, used INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE session(digest BLOB PRIMARY KEY, staff TEXT REFERENCES staff(id), epoch INTEGER, revoked INTEGER NOT NULL DEFAULT 0);
        INSERT INTO staff VALUES('a',1,1),('b',1,1);''')
        c.close()
        def issue(staff):
            t = token()
            txn(lambda c: c.execute('INSERT INTO challenge(digest,staff,epoch) SELECT ?,id,epoch FROM staff WHERE id=? AND enabled=1',(digest(t),staff)))
            return t
        def admit(ch, sess):
            # Synthetic proof already verified; no actual MFA or password verification here.
            def op(c):
                row = c.execute('SELECT q.staff,q.epoch,q.used,a.epoch,a.enabled FROM challenge q JOIN staff a ON a.id=q.staff WHERE q.digest=?',(digest(ch),)).fetchone()
                if not row or row[2] or row[1]!=row[3] or not row[4]: return 'denied'
                c.execute('UPDATE challenge SET used=1 WHERE digest=?',(digest(ch),))
                if c.execute('SELECT count(*) FROM session WHERE staff=? AND epoch=? AND revoked=0',row[:2]).fetchone()[0]>=3: return 'capacity'
                c.execute('INSERT INTO session(digest,staff,epoch) VALUES(?,?,?)',(digest(sess),*row[:2]))
                return 'admitted'
            return txn(op)
        def revoke(staff):
            def op(c):
                c.execute('UPDATE staff SET epoch=epoch+1 WHERE id=?',(staff,))
                c.execute('UPDATE session SET revoked=1 WHERE staff=?',(staff,))
                c.execute('UPDATE challenge SET used=1 WHERE staff=?',(staff,))
            txn(op)
        def active(staff):
            return txn(lambda c: c.execute('SELECT count(*) FROM session s JOIN staff a ON a.id=s.staff WHERE s.staff=? AND s.epoch=a.epoch AND s.revoked=0 AND a.enabled=1',(staff,)).fetchone()[0])
        def race(jobs):
            barrier = threading.Barrier(len(jobs), timeout=5)
            def worker(fn):
                barrier.wait()
                return fn()
            with futures.ThreadPoolExecutor(max_workers=len(jobs)) as pool:
                pending = [pool.submit(worker, fn) for fn in jobs]
                return [f.result(timeout=10) for f in pending]
        ts = [token() for _ in range(128)]
        check('random 32-byte tokens unique in sample',len(set(ts))==128 and all(len(t)==43 for t in ts))
        check('digest format',all(len(digest(t))==32 for t in ts))
        ch=issue('a'); ss=[token() for _ in range(8)]
        a=race([lambda t=t:admit(ch,t) for t in ss])
        check('one challenge one concurrent admission',a.count('admitted')==1 and a.count('denied')==7)
        check('one active session after replay race',active('a')==1)
        # Deliberately seed separate current challenges to stress capacity independently of the
        # V0.4.3 single-outstanding-challenge rule. Not a full reproduction of PostgreSQL.
        pairs=[(issue('a'),token()) for _ in range(8)]
        b=race([lambda x=x,y=y:admit(x,y) for x,y in pairs])
        check('concurrent capacity exactly two remaining',b.count('admitted')==2 and b.count('capacity')==6)
        check('three active sessions total',active('a')==3)
        check('capacity rejection consumes challenge',admit(pairs[b.index('capacity')][0],token())=='denied')
        check('separate staff independent',admit(issue('b'),token())=='admitted' and active('b')==1)
        revoke('a')
        check('revocation clears active capacity',active('a')==0 and active('b')==1)
        late=issue('a'); new=token()
        c=race([lambda:admit(late,new),lambda:revoke('a')])
        check('reset race final state revoked',active('a')==0)
        check('reset race challenge cannot replay',admit(late,token())=='denied')
        check('other staff survives reset race',active('b')==1)
        fresh=issue('a'); new2=token()
        check('new epoch admission',admit(fresh,new2)=='admitted' and active('a')==1)
        check('stored session uses digest only',txn(lambda c:c.execute('SELECT digest FROM session WHERE digest=?',(digest(new2),)).fetchone()[0])==digest(new2))
        check('raw token not in database file',new2.encode('ascii') not in db.read_bytes())
    check('temporary database removed',not db.exists())
    print(json.dumps({'passed':sum(results.values()),'total':len(results),'checks':results,'sqlite':sqlite3.sqlite_version,'race_results':{'replay':a,'capacity':b,'reset':c}},sort_keys=True))

if __name__=='__main__':
    run()

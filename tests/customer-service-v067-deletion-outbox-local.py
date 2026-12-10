"""Synthetic SQLite + local filesystem deletion outbox. Not a production worker."""
import sqlite3, tempfile, json
from pathlib import Path


def run():
    checks = []
    def check(name, value):
        assert value, name
        checks.append(name)
    with tempfile.TemporaryDirectory(prefix='cs-v067-') as root:
        root = Path(root)
        db = root / 'fixture.db'
        store = root / 'objects'
        store.mkdir()
        def connect():
            c = sqlite3.connect(db, isolation_level=None)
            c.execute('PRAGMA foreign_keys=ON')
            return c
        c = connect()
        c.executescript('''
        CREATE TABLE thread(id TEXT PRIMARY KEY,owner TEXT,state TEXT,rev INTEGER,held INTEGER DEFAULT 0);
        CREATE TABLE content(thread TEXT REFERENCES thread(id),body TEXT);
        CREATE TABLE attachment(id TEXT PRIMARY KEY,thread TEXT REFERENCES thread(id));
        CREATE TABLE job(thread TEXT PRIMARY KEY REFERENCES thread(id),op TEXT,state TEXT);
        CREATE TABLE work(id TEXT PRIMARY KEY REFERENCES attachment(id),thread TEXT REFERENCES job(thread),fence INTEGER DEFAULT 0,until INTEGER DEFAULT 0,done INTEGER DEFAULT 0);
        INSERT INTO thread VALUES ('t1','m1','active',1,0),('t2','m2','active',1,0);
        INSERT INTO content VALUES ('t1','synthetic one'),('t2','synthetic two');
        INSERT INTO attachment VALUES ('a1','t1'),('a2','t1'),('b1','t2');
        ''')
        for key in ('a1','a2','b1'):
            (store/key).write_bytes(b'public synthetic bytes')
        def request(owner, thread, rev, op, confirmed=True, fail=False, mode='closed'):
            if mode != 'synthetic-only' or confirmed is not True:
                return 'denied'
            c.execute('BEGIN IMMEDIATE')
            try:
                t = c.execute('SELECT owner,state,rev FROM thread WHERE id=?',(thread,)).fetchone()
                if not t or t[0] != owner:
                    result = 'denied'
                elif t[1] != 'active':
                    old = c.execute('SELECT op FROM job WHERE thread=?',(thread,)).fetchone()
                    result = 'duplicate' if old == (op,) else 'conflict'
                elif t[2] != rev:
                    result = 'conflict'
                else:
                    c.execute("UPDATE thread SET state='pending',rev=rev+1 WHERE id=?",(thread,))
                    c.execute("INSERT INTO job VALUES (?,?,'pending')",(thread,op))
                    c.execute('INSERT INTO work(id,thread) SELECT id,thread FROM attachment WHERE thread=?',(thread,))
                    if fail:
                        raise RuntimeError('fixture injected failure')
                    result = 'accepted'
                c.execute('COMMIT')
                return result
            except BaseException:
                c.execute('ROLLBACK')
                if fail:
                    return 'failed'
                raise
        def claim(thread, now):
            c.execute('BEGIN IMMEDIATE')
            try:
                row = c.execute("SELECT w.id,w.fence FROM work w JOIN thread t ON t.id=w.thread WHERE w.thread=? AND t.state='pending' AND t.held=0 AND w.done=0 AND w.until<=? ORDER BY w.id LIMIT 1",(thread,now)).fetchone()
                if row:
                    c.execute('UPDATE work SET fence=fence+1,until=? WHERE id=?',(now+10,row[0]))
                c.execute('COMMIT')
                return (row[0],row[1]+1) if row else None
            except BaseException:
                c.execute('ROLLBACK'); raise
        def ack(key,fence,now):
            # Fixture only: verify local absence, then conditional fenced update.
            if (store/key).exists():
                return False
            return c.execute('UPDATE work SET done=1 WHERE id=? AND fence=? AND until>? AND done=0',(key,fence,now)).rowcount==1
        def finish(thread):
            c.execute('BEGIN IMMEDIATE')
            try:
                t=c.execute('SELECT state,held FROM thread WHERE id=?',(thread,)).fetchone()
                rows=c.execute('SELECT id,done FROM work WHERE thread=?',(thread,)).fetchall()
                if t!=('pending',0) or any(not done or (store/key).exists() for key,done in rows):
                    c.execute('ROLLBACK'); return False
                c.execute('DELETE FROM work WHERE thread=?',(thread,))
                c.execute('DELETE FROM attachment WHERE thread=?',(thread,))
                c.execute('DELETE FROM content WHERE thread=?',(thread,))
                c.execute("UPDATE thread SET state='deleted' WHERE id=?",(thread,))
                c.execute("UPDATE job SET state='done' WHERE thread=?",(thread,))
                c.execute('COMMIT'); return True
            except BaseException:
                c.execute('ROLLBACK'); raise
        def visible(thread):
            return c.execute("SELECT body FROM content JOIN thread ON thread.id=content.thread WHERE thread.id=? AND state='active'",(thread,)).fetchall()
        check('default closed',request('m1','t1',1,'op')=='denied')
        check('wrong owner denied',request('m2','t1',1,'op',mode='synthetic-only')=='denied')
        check('confirmation required',request('m1','t1',1,'op',confirmed=False,mode='synthetic-only')=='denied')
        check('stale revision denied',request('m1','t1',2,'op',mode='synthetic-only')=='conflict')
        check('injected failure rolls back',request('m1','t1',1,'op',fail=True,mode='synthetic-only')=='failed' and bool(visible('t1')) and c.execute('SELECT count(*) FROM job').fetchone()==(0,))
        check('request accepted',request('m1','t1',1,'op',mode='synthetic-only')=='accepted')
        check('hidden immediately',visible('t1')==[])
        check('duplicate request',request('m1','t1',1,'op',mode='synthetic-only')=='duplicate')
        check('different operation conflict',request('m1','t1',1,'other',mode='synthetic-only')=='conflict')
        c.close(); c=connect()
        check('job persists after database reopen',c.execute('SELECT state FROM job WHERE thread=?',('t1',)).fetchone()==('pending',))
        check('two object jobs persist',c.execute('SELECT count(*) FROM work').fetchone()==(2,))
        check('cannot finish before cleanup',not finish('t1'))
        c.execute("UPDATE thread SET held=1 WHERE id='t1'")
        check('hold blocks claims',claim('t1',100) is None)
        c.execute("UPDATE thread SET held=0 WHERE id='t1'")
        a=claim('t1',100)
        check('first claim',a==('a1',1))
        check('existing object cannot ack',not ack(*a,101))
        (store/a[0]).unlink()
        c.close(); c=connect()  # simulated interruption after file deletion, before acknowledgement
        check('interrupted deletion still pending',c.execute('SELECT done FROM work WHERE id=?',(a[0],)).fetchone()==(0,))
        b=claim('t1',101)
        check('leased object not reclaimed early',b==('a2',1))
        check('both leases block further claims',claim('t1',102) is None)
        a2=claim('t1',110)
        check('expired lease reclaims with higher fence',a2==('a1',2))
        check('old fence rejected',not ack(*a,111))
        check('missing object reconciled',ack(*a2,111))
        check('partial cleanup cannot finish',not finish('t1'))
        (store/b[0]).unlink()
        check('expired lease cannot acknowledge',not ack(*b,111))
        b2=claim('t1',111)
        check('second object reclaimed',b2==('a2',2) and ack(*b2,112))
        check('all verified absent finalizes',finish('t1'))
        check('content and work removed',c.execute("SELECT count(*) FROM content WHERE thread='t1'").fetchone()==(0,) and c.execute('SELECT count(*) FROM work').fetchone()==(0,))
        check('completed marker retained',c.execute("SELECT state FROM job WHERE thread='t1'").fetchone()==('done',))
        check('repeat completion denied',not finish('t1'))
        check('other member unaffected',bool(visible('t2')) and (store/'b1').exists())
        c.close()
    check('temporary fixture removed',not root.exists())
    print(json.dumps({'passed':len(checks),'checks':checks,'sqlite':sqlite3.sqlite_version}))


if __name__ == '__main__':
    run()

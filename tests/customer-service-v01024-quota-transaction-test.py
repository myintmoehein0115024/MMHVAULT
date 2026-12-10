"""Offline SQLite transaction-boundary test; not a PostgreSQL or production service."""
import hashlib
import json
import sqlite3
import tempfile
from pathlib import Path


def run():
    passed = []
    def check(name, condition):
        assert condition, name
        passed.append(name)
    with tempfile.TemporaryDirectory(prefix='cs-v01024-') as tmp:
        path = Path(tmp) / 'fixture.sqlite'
        admin = sqlite3.connect(path, isolation_level=None)
        admin.executescript('''
        CREATE TABLE quota(actor TEXT, bucket TEXT, used INTEGER NOT NULL,
          PRIMARY KEY(actor,bucket));
        CREATE TABLE session(id TEXT PRIMARY KEY, actor TEXT NOT NULL,
          epoch INTEGER NOT NULL, active INTEGER NOT NULL);
        CREATE TABLE receipt(actor TEXT, op TEXT, binding TEXT NOT NULL,
          PRIMARY KEY(actor,op));
        CREATE TABLE audit(actor TEXT, op TEXT, PRIMARY KEY(actor,op));
        INSERT INTO session VALUES('a1','a',1,1),('a2','a',1,1),('b1','b',1,1);
        ''')
        def connect():
            return sqlite3.connect(path, isolation_level=None)
        def charge(sid, bucket, inject=False):
            db = connect()
            try:
                db.execute('BEGIN IMMEDIATE')
                row = db.execute('SELECT actor,epoch FROM session WHERE id=? AND active=1',(sid,)).fetchone()
                if not row:
                    db.rollback(); return None
                a,e = row
                cap = {'write':3,'read':2,'close':1}[bucket]
                result = db.execute('INSERT INTO quota VALUES(?,?,1) ON CONFLICT(actor,bucket) DO UPDATE SET used=used+1 WHERE used<? RETURNING used',(a,bucket,cap)).fetchone()
                if not result or inject:
                    db.rollback(); return None
                db.commit()
                return (sid,a,e,bucket)
            finally:
                db.close()
        def mutate(admission, op, body, inject=False):
            # Trusted in-process admission tuple; NOT a network credential.
            if admission is None or admission[3] != 'write':
                return 'denied'
            sid,a,e,_ = admission
            db = connect()
            try:
                db.execute('BEGIN IMMEDIATE')
                if not db.execute('SELECT 1 FROM session WHERE id=? AND actor=? AND epoch=? AND active=1',(sid,a,e)).fetchone():
                    db.rollback(); return 'denied'
                binding = hashlib.sha256(body.encode('utf-8')).hexdigest()
                old = db.execute('SELECT binding FROM receipt WHERE actor=? AND op=?',(a,op)).fetchone()
                if old:
                    db.rollback(); return 'duplicate' if old[0] == binding else 'conflict'
                db.execute('INSERT INTO receipt VALUES(?,?,?)',(a,op,binding))
                db.execute('INSERT INTO audit VALUES(?,?)',(a,op))
                if inject:
                    db.rollback(); return 'failed'
                db.commit(); return 'saved'
            finally:
                db.close()
        def used(a,b):
            row = admin.execute('SELECT used FROM quota WHERE actor=? AND bucket=?',(a,b)).fetchone()
            return row[0] if row else 0
        def count(table):
            assert table in ('receipt','audit')
            return admin.execute('SELECT count(*) FROM '+table).fetchone()[0]
        check('failed quota transaction leaves no charge', charge('a1','write',True) is None and used('a','write')==0)
        first=charge('a1','write')
        check('quota committed before mutation', first is not None and used('a','write')==1)
        check('business rollback', mutate(first,'op1','one',True)=='failed' and count('receipt')==count('audit')==0)
        check('committed quota survives business rollback',used('a','write')==1)
        second=charge('a2','write')
        check('same actor shares quota',second is not None and used('a','write')==2)
        admin.execute("UPDATE session SET active=0 WHERE id='a2'")
        check('revoke between commits denies mutation',mutate(second,'op1','one')=='denied' and used('a','write')==2)
        third=charge('a1','write')
        check('third write saved',mutate(third,'op1','one')=='saved' and count('receipt')==count('audit')==1)
        check('quota cap blocks next write',charge('a1','write') is None and used('a','write')==3)
        check('read independent',charge('a1','read') is not None and used('a','read')==1)
        check('close independent',charge('a1','close') is not None and used('a','close')==1)
        check('other actor separate',charge('b1','write') is not None and used('b','write')==1)
        check('revoked session cannot charge',charge('a2','read') is None and used('a','read')==1)
        admin.close()
        admin=connect()
        check('committed quota survives new connection',used('a','write')==3)
        check('receipt and audit survive new connection',count('receipt')==count('audit')==1)
        admin.close()
    check('temporary fixture removed',not path.exists())
    return passed


if __name__ == '__main__':
    result=run()
    print(json.dumps({'passed':len(result),'assertions':result},ensure_ascii=False))

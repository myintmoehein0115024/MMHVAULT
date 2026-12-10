"""Offline public-vector acceptance only. Never deploy as authentication."""
import concurrent.futures
import importlib.metadata
import json
import sqlite3
import tempfile
import threading
from pathlib import Path
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.twofactor import InvalidToken
from cryptography.hazmat.primitives.twofactor.totp import TOTP

# RFC 6238 Appendix B public SHA-1 test vector seed, never a live factor.
SEED = b'12345678901234567890'
VECTORS = [(59,b'94287082'),(1111111109,b'07081804'),(1111111111,b'14050471'),(1234567890,b'89005924'),(2000000000,b'69279037'),(20000000000,b'65353130')]

def run():
    checks = []
    def check(name, ok):
        if not ok:
            raise AssertionError(name)
        checks.append(name)
    for t, expected in VECTORS:
        TOTP(SEED, 8, hashes.SHA1(), 30).verify(expected,t)
        check('RFC6238 SHA1 vector '+str(t), True)
    with tempfile.TemporaryDirectory(prefix='mmh-v054-') as tmp:
        db = Path(tmp)/'fixture.sqlite'
        def connect():
            return sqlite3.connect(db, timeout=5, isolation_level=None)
        with connect() as c:
            c.executescript('CREATE TABLE factor(id TEXT PRIMARY KEY,epoch INTEGER NOT NULL,last_step INTEGER NOT NULL,enabled INTEGER NOT NULL); INSERT INTO factor VALUES("a",1,-1,1),("b",1,-1,1);')
        c.close()
        def accept(factor, epoch, code, now, mode='closed'):
            # Fixed caller time and shared public seed are test-only, never trust client input in production.
            if mode != 'synthetic-only' or not isinstance(code,bytes) or len(code)!=6 or not code.isdigit():
                return False
            try:
                TOTP(SEED,6,hashes.SHA1(),30).verify(code,now)
            except InvalidToken:
                return False
            c = connect()
            try:
                c.execute('BEGIN IMMEDIATE')
                cur = c.execute('UPDATE factor SET last_step=? WHERE id=? AND epoch=? AND enabled=1 AND last_step<?',(now//30,factor,epoch,now//30))
                c.execute('COMMIT')
                return cur.rowcount==1
            finally:
                c.close()
        def admit(factor,epoch,code,now):
            return accept(factor,epoch,code,now,'synthetic-only')
        code = VECTORS[0][1][-6:]
        check('default closed',not accept('a',1,code,59))
        check('production closed',not accept('a',1,code,59,'production'))
        check('wrong code',not admit('a',1,b'000000',59))
        check('malformed code',not admit('a',1,b'12345x',59))
        check('wrong epoch',not admit('a',2,code,59))
        check('unknown factor',not admit('missing',1,code,59))
        check('expired time step rejected',not admit('a',1,code,90))
        barrier=threading.Barrier(8,timeout=5)
        def contender(_):
            barrier.wait()
            return admit('a',1,code,59)
        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
            results=list(pool.map(contender,range(8)))
        check('eight independent calls one accepted',sum(results)==1)
        check('same step replay rejected',not admit('a',1,code,59))
        check('separate factor independent',admit('b',1,code,59))
        later=VECTORS[1]
        check('newer step accepted',admit('a',1,later[1][-6:],later[0]))
        check('older step rejected',not admit('a',1,code,59))
        with connect() as c:
            c.execute('UPDATE factor SET enabled=0,epoch=2 WHERE id="a"')
        c.close()
        check('disabled factor rejected',not admit('a',2,VECTORS[3][1][-6:],VECTORS[3][0]))
        check('other factor unaffected',admit('b',1,later[1][-6:],later[0]))
        check('no public seed stored',SEED not in db.read_bytes())
    check('fixture removed',not db.exists())
    print(json.dumps(dict(passed=len(checks),checks=checks,concurrent_accepted=sum(results),concurrent_denied=8-sum(results),cryptography=importlib.metadata.version('cryptography'),sqlite=sqlite3.sqlite_version)))

if __name__=='__main__':
    run()

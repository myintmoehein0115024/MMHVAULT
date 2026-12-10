"""Offline SQLite draft lifecycle prototype; no network, credentials or live retrieval."""
import hashlib, json, re, sqlite3, tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def pairs(items):
    d = {}
    for k, v in items:
        if k in d:
            raise ValueError('duplicate-key')
        d[k] = v
    return d


def exact(d, keys):
    return type(d) is dict and set(d) == set(keys.split())


def text(v, limit):
    return type(v) is str and 0 < len(v.strip()) and len(v) <= limit


def hex40(v):
    return type(v) is str and re.fullmatch('[0-9a-f]{40}', v) is not None


def validate(raw, manifest):
    if type(raw) is not bytes or not 0 < len(raw) <= 200000:
        raise ValueError('size')
    h = sha(raw)
    if h not in manifest:
        raise ValueError('untrusted-catalog')
    release, generation, evidence = manifest[h]
    d = json.loads(raw.decode(), object_pairs_hook=pairs)
    if not exact(d, 'schema_version mode source_commit prior_catalog_blob verification articles') or type(d['schema_version']) is not int or d['schema_version'] != 1 or d['mode'] != 'draft-only' or d['source_commit'] != release or not hex40(release) or not hex40(d['prior_catalog_blob']) or not text(d['verification'], 2000):
        raise ValueError('catalog-policy')
    if type(d['articles']) is not list or not 0 < len(d['articles']) <= 100:
        raise ValueError('count')
    ids, fingerprints, sources = set(), set(), set()
    for a in d['articles']:
        if not exact(a, 'id category state publication_allowed review_required validation source content') or not text(a['id'], 80) or not re.fullmatch('[a-z][a-z0-9-]*', a['id']) or not text(a['category'], 120) or a['state'] != 'draft' or a['publication_allowed'] is not False or a['review_required'] is not True or a['validation'] != 'source-markup-only':
            raise ValueError('draft-policy')
        if a['id'] in ids:
            raise ValueError('duplicate-id')
        ids.add(a['id'])
        s = a['source']
        if not exact(s, 'commit path git_blob line_start line_end anchors') or s['commit'] != release or not hex40(s['git_blob']) or type(s['path']) is not str or s['path'] not in {'app.html','business.html','business-legacy.html','business-v2/index.html','register/index.html','login.html','security.html','privacy.html'} or type(s['line_start']) is not int or type(s['line_end']) is not int or not 1 <= s['line_start'] <= s['line_end'] <= s['line_start']+1000 or type(s['anchors']) is not list or not 1 <= len(s['anchors']) <= 20 or not all(text(v,500) for v in s['anchors']) or len(set(s['anchors'])) != len(s['anchors']):
            raise ValueError('source-policy')
        key = (s['commit'],s['path'],s['git_blob'],s['line_start'],s['line_end'],tuple(sorted(s['anchors'])))
        if key in fingerprints:
            raise ValueError('duplicate-source')
        fingerprints.add(key)
        # Trusted evidence maps exact source descriptor to independently computed whole-file SHA256.
        source_hash = evidence.get(key)
        if type(source_hash) is not str or not re.fullmatch('[0-9a-f]{64}', source_hash):
            raise ValueError('source-evidence')
        sources.add(source_hash)
        if not exact(a['content'], 'en zh my') or any(not exact(v,'title answer') or not text(v['title'],300) or not text(v['answer'],5000) for v in a['content'].values()):
            raise ValueError('language')
    return h, release, generation, sources


class Store:
    def __init__(self, path, manifest, releases):
        self.manifest = manifest  # trusted host configuration, never a request parameter
        self.releases = frozenset(releases)
        self.db = sqlite3.connect(path, timeout=10, isolation_level=None)
        self.db.execute('PRAGMA journal_mode=WAL')
        self.db.execute('PRAGMA synchronous=FULL')
        self.db.executescript('''
        CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY, kind TEXT NOT NULL,
          release TEXT NOT NULL, generation INTEGER NOT NULL, subject TEXT NOT NULL,
          raw BLOB, target INTEGER, publish INTEGER NOT NULL DEFAULT 0 CHECK(publish=0));
        CREATE TRIGGER IF NOT EXISTS immutable_update BEFORE UPDATE ON events
          BEGIN SELECT RAISE(ABORT,'immutable'); END;
        CREATE TRIGGER IF NOT EXISTS immutable_delete BEFORE DELETE ON events
          BEGIN SELECT RAISE(ABORT,'immutable'); END;
        ''')

    def replay(self):
        release, generation, retired, history, imported = None, 0, set(), {}, set()
        rows = self.db.execute('SELECT * FROM events ORDER BY seq').fetchall()
        for i,(seq,kind,r,g,subject,raw,target,publish) in enumerate(rows,1):
            if seq != i or publish != 0:
                raise ValueError('history')
            if kind == 'activate':
                if r not in self.releases or r == release or g != generation+1 or subject != r or raw is not None or target is not None:
                    raise ValueError('history-activation')
                release,generation = r,g
            elif r != release or g != generation or generation == 0:
                raise ValueError('history-generation')
            elif kind == 'retire':
                if not re.fullmatch('[0-9a-f]{64}',subject) or subject in retired or raw is not None or target is not None:
                    raise ValueError('history-retirement')
                retired.add(subject)
            elif kind in ('import','restore'):
                h, cr, cg, sources = validate(raw,self.manifest)
                if (h,cr,cg) != (subject,r,g) or sources & retired:
                    raise ValueError('history-source')
                if kind == 'import':
                    if target is not None or h in imported:
                        raise ValueError('history-import')
                    imported.add(h)
                elif target not in history or history[target] != (h,cr,cg,sources,raw):
                    raise ValueError('history-restore')
                history[i] = (h,cr,cg,sources,raw)
            else:
                raise ValueError('history-kind')
        return len(rows),release,generation,retired,history,imported

    def change(self, expected, kind, value, abort=False):
        if type(expected) is not int or expected < 0:
            raise ValueError('revision')
        self.db.execute('BEGIN IMMEDIATE')
        try:
            n,r,g,retired,history,imported = self.replay()
            if n != expected:
                raise ValueError('conflict')
            raw,target = None,None
            if kind == 'activate':
                if value not in self.releases or value == r:
                    raise ValueError('release')
                r,g,subject = value,g+1,value
            elif g == 0:
                raise ValueError('no-release')
            elif kind == 'retire':
                if type(value) is not str or not re.fullmatch('[0-9a-f]{64}',value) or value in retired:
                    raise ValueError('retirement')
                subject = value
            elif kind in ('import','restore'):
                if kind == 'import':
                    raw = value
                    h,cr,cg,sources = validate(raw,self.manifest)
                else:
                    if type(value) is not int or value not in history:
                        raise ValueError('target')
                    target = value
                    h,cr,cg,sources,raw = history[target]
                if (cr,cg) != (r,g) or sources & retired:
                    raise ValueError('source-unavailable')
                if kind == 'import' and h in imported:
                    self.db.execute('COMMIT')
                    return 'duplicate',n
                subject = h
            else:
                raise ValueError('action')
            self.db.execute('INSERT INTO events VALUES(?,?,?,?,?,?,?,0)',(n+1,kind,r,g,subject,raw,target))
            if abort:
                raise ValueError('abort')
            self.db.execute('COMMIT')
            return kind,n+1
        except BaseException:
            if self.db.in_transaction:
                self.db.execute('ROLLBACK')
            raise

    def eligible(self):
        _,r,g,retired,history,_ = self.replay()
        return [i for i,(_,cr,cg,sources,_) in history.items() if (cr,cg)==(r,g) and not sources & retired]

    def close(self):
        self.db.close()


def fixture(release, generation, label, source_hash, publish=False, path='app.html'):
    s = dict(commit=release,path=path,git_blob='a'*40,line_start=1,line_end=1,anchors=['demo'])
    a = dict(id='demo',category='demo',state='draft',publication_allowed=publish,review_required=True,validation='source-markup-only',source=s,content={l:dict(title=label,answer='synthetic') for l in ('en','zh','my')})
    raw = json.dumps(dict(schema_version=1,mode='draft-only',source_commit=release,prior_catalog_blob='b'*40,verification='synthetic',articles=[a]),sort_keys=True).encode()
    key=(release,path,'a'*40,1,1,('demo',))
    return raw,(release,generation,{key:source_hash})


def run():
    r1,r2='1'*40,'2'*40
    h1,h2=sha(b'fixture-source-one'),sha(b'fixture-source-two')
    a,b,c,d,bad,alias = [fixture(*x) for x in [(r1,1,'a',h1),(r1,1,'b',h2),(r2,2,'c',h2),(r1,3,'d',h2),(r1,1,'bad',h2,True),(r2,2,'alias',h1,False,'business.html')]]
    manifest={sha(raw):entry for raw,entry in (a,b,c,d,bad,alias)}
    a,b,c,d,bad,alias=[x[0] for x in (a,b,c,d,bad,alias)]
    checks=[]
    def ok(name, cond):
        if not cond: raise AssertionError(name)
        checks.append(name)
    def reject(name,fn,code):
        try: fn()
        except (ValueError,sqlite3.IntegrityError) as e: ok(name,str(e)==code)
        else: raise AssertionError(name)
    with tempfile.TemporaryDirectory(prefix='cs-v0103-') as root:
        p=str(Path(root)/'events.db')
        s=Store(p,manifest,(r1,r2))
        reject('no active release',lambda:s.change(0,'import',a),'no-release')
        ok('activate',s.change(0,'activate',r1)==('activate',1))
        reject('untrusted release',lambda:s.change(1,'activate','3'*40),'release')
        reject('publication blocked',lambda:s.change(1,'import',bad),'draft-policy')
        reject('tampered digest',lambda:s.change(1,'import',a+b' '),'untrusted-catalog')
        reject('wrong generation',lambda:s.change(1,'import',c),'source-unavailable')
        ok('import',s.change(1,'import',a)==('import',2))
        ok('duplicate no-op',s.change(2,'import',a)==('duplicate',2))
        ok('restore new record',s.change(2,'restore',2)==('restore',3))
        reject('retire rollback',lambda:s.change(3,'retire',h1,True),'abort')
        ok('rollback retains eligibility',s.eligible()==[2,3])
        ok('retire',s.change(3,'retire',h1)==('retire',4))
        ok('retired drafts excluded',s.eligible()==[])
        reject('retired duplicate refused',lambda:s.change(4,'import',a),'source-unavailable')
        reject('retired restore refused',lambda:s.change(4,'restore',2),'source-unavailable')
        reject('retire twice',lambda:s.change(4,'retire',h1),'retirement')
        ok('new source accepted',s.change(4,'import',b)==('import',5))
        reject('activation rollback',lambda:s.change(5,'activate',r2,True),'abort')
        ok('rollback keeps current',s.eligible()==[5])
        ok('advance release',s.change(5,'activate',r2)==('activate',6))
        ok('previous generation excluded',s.eligible()==[])
        reject('alias retired fingerprint',lambda:s.change(6,'import',alias),'source-unavailable')
        reject('old generation restore',lambda:s.change(6,'restore',5),'source-unavailable')
        ok('current generation accepted',s.change(6,'import',c)==('import',7))
        ok('release rollback increments generation',s.change(7,'activate',r1)==('activate',8))
        reject('rollback cannot revive old draft',lambda:s.change(8,'restore',5),'source-unavailable')
        ok('fresh generation accepted',s.change(8,'import',d)==('import',9))
        reject('stale revision',lambda:s.change(8,'retire',h2),'conflict')
        reject('history immutable',lambda:s.db.execute('DELETE FROM events'),'immutable')
        ok('publish never enabled',s.db.execute('SELECT sum(publish) FROM events').fetchone()[0]==0)
        s.close(); s=Store(p,manifest,(r1,r2))
        ok('reopen retirement persists',s.replay()[3]=={h1} and s.eligible()==[9])
        s.close()
        q=str(Path(root)/'race.db')
        s=Store(q,manifest,(r1,r2)); s.change(0,'activate',r1); s.close()
        barrier=Barrier(2)
        def race(kind,value):
            t=Store(q,manifest,(r1,r2)); barrier.wait(timeout=10)
            try: return t.change(1,kind,value)[0]
            except ValueError as e: return str(e)
            finally: t.close()
        with ThreadPoolExecutor(2) as pool:
            x=pool.submit(race,'import',a); y=pool.submit(race,'retire',h1)
            results=[x.result(timeout=15),y.result(timeout=15)]
        ok('parallel import-retire CAS',results.count('conflict')==1 and any(v in results for v in ('import','retire')))
        s=Store(q,manifest,(r1,r2))
        if results[0]=='import': s.change(2,'retire',h1)
        ok('after retirement no eligible draft',s.eligible()==[])
        s.close()
    print(json.dumps(dict(passed=len(checks),checks=checks,synthetic_only=True)))


if __name__=='__main__':
    run()

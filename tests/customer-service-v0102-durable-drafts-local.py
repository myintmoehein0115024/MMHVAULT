"""Local-only draft storage prototype. No production credentials or network."""
import hashlib
import json
import multiprocessing as mp
import os
import sqlite3
import tempfile
from pathlib import Path

CATALOG = "f3538e45a60599ea8b5b8bc4b63bb27b834446f67740a3593d36a94484e7cff7"
SOURCE = "50febe9d891888988039a30d3260ee438db84b0f"
# Independently verified GitHub bytes; not a signed manifest.
MANIFEST = {CATALOG: (1, SOURCE, 24)}

def digest(raw):
    return hashlib.sha256(raw).hexdigest()

def unique_pairs(pairs):
    result = {}
    for k, v in pairs:
        if k in result:
            raise ValueError("duplicate-key")
        result[k] = v
    return result

class Store:
    """Trusted manifest is supplied by the host, never by an import request."""
    def __init__(self, path, manifest=MANIFEST):
        self.manifest = dict(manifest)
        self.db = sqlite3.connect(path, timeout=10, isolation_level=None)
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("PRAGMA synchronous=FULL")
        self.db.executescript("""
        CREATE TABLE IF NOT EXISTS revisions(
          rev INTEGER PRIMARY KEY CHECK(rev>0),
          hash TEXT NOT NULL, raw BLOB NOT NULL,
          seq INTEGER NOT NULL CHECK(seq>0),
          kind TEXT NOT NULL CHECK(kind IN ('import','restore')),
          target INTEGER REFERENCES revisions(rev),
          publish INTEGER NOT NULL DEFAULT 0 CHECK(publish=0),
          CHECK((kind='import' AND target IS NULL) OR
                (kind='restore' AND target IS NOT NULL AND target<rev))
        );
        CREATE UNIQUE INDEX IF NOT EXISTS once_import
          ON revisions(hash) WHERE kind='import';
        CREATE TRIGGER IF NOT EXISTS no_update BEFORE UPDATE ON revisions
          BEGIN SELECT RAISE(ABORT,'immutable'); END;
        CREATE TRIGGER IF NOT EXISTS no_delete BEFORE DELETE ON revisions
          BEGIN SELECT RAISE(ABORT,'immutable'); END;
        """)
        self.db.execute("PRAGMA foreign_keys=ON")

    def validate(self, raw):
        if type(raw) is not bytes or not 0 < len(raw) <= 200000:
            raise ValueError("size")
        h = digest(raw)
        if h not in self.manifest:
            raise ValueError("untrusted-digest")
        seq, source, count = self.manifest[h]
        d = json.loads(raw.decode("utf-8"), object_pairs_hook=unique_pairs)
        if d.get("schema_version") != 1 or d.get("mode") != "draft-only" or d.get("source_commit") != source:
            raise ValueError("catalog-policy")
        articles = d.get("articles")
        if type(articles) is not list or len(articles) != count:
            raise ValueError("article-count")
        ids = set()
        for a in articles:
            if a.get("state") != "draft" or a.get("publication_allowed") is not False or a.get("review_required") is not True:
                raise ValueError("draft-policy")
            if not isinstance(a.get("id"), str) or not a["id"] or a["id"] in ids:
                raise ValueError("article-id")
            ids.add(a["id"])
            if a.get("source", {}).get("commit") != source:
                raise ValueError("source")
            content = a.get("content", {})
            if set(content) != {"en", "zh", "my"} or any(
                not isinstance(content[k].get(f), str) or not content[k][f].strip()
                for k in content for f in ("title", "answer")
            ):
                raise ValueError("language")
        return h, seq

    def checked_history(self):
        rows = self.db.execute("SELECT rev,hash,raw,seq,kind,target,publish FROM revisions ORDER BY rev").fetchall()
        seen = {}
        max_seq = 0
        for i, (rev, h, raw, seq, kind, target, publish) in enumerate(rows, 1):
            if rev != i or publish != 0 or self.validate(raw) != (h, seq):
                raise ValueError("history-integrity")
            if kind == "import":
                if seq <= max_seq or target is not None:
                    raise ValueError("history-order")
                max_seq = seq
            elif kind == "restore":
                if target not in seen or seen[target] != (h, seq):
                    raise ValueError("history-target")
            else:
                raise ValueError("history-kind")
            seen[rev] = (h, seq)
        return rows, max_seq

    def write(self, expected, raw=None, target=None, fail=None):
        if type(expected) is not int or expected < 0:
            raise ValueError("revision")
        if (raw is None) == (target is None):
            raise ValueError("operation")
        self.db.execute("BEGIN IMMEDIATE")
        try:
            rows, max_seq = self.checked_history()
            if expected != len(rows):
                raise ValueError("conflict")
            if target is not None:
                if type(target) is not int or not 1 <= target <= len(rows):
                    raise ValueError("target")
                _, h, raw, seq, _, _, _ = rows[target-1]
                kind = "restore"
            else:
                h, seq = self.validate(raw)
                if any(r[1] == h and r[4] == "import" for r in rows):
                    self.db.execute("COMMIT")
                    return "duplicate", expected
                if seq <= max_seq:
                    raise ValueError("stale-catalog")
                kind = "import"
            self.db.execute("INSERT INTO revisions VALUES(?,?,?,?,?,?,0)",
                            (expected+1,h,raw,seq,kind,target))
            if fail == "crash":
                os._exit(73)
            if fail == "abort":
                raise ValueError("abort")
            self.db.execute("COMMIT")
            return kind, expected+1
        except BaseException:
            if self.db.in_transaction:
                self.db.execute("ROLLBACK")
            raise

    def close(self):
        self.db.close()

def fixture(label, publish=False):
    item = {"id":"synthetic","state":"draft","publication_allowed":publish,
            "review_required":True,"source":{"commit":SOURCE},
            "content":{k:{"title":label,"answer":"synthetic only"} for k in ("en","zh","my")}}
    return json.dumps({"schema_version":1,"mode":"draft-only","source_commit":SOURCE,
                       "articles":[item]}, sort_keys=True).encode()

def worker(path, manifest, raw, start, queue):
    s = Store(path, manifest)
    start.wait()
    try:
        queue.put(s.write(0, raw=raw))
    except ValueError as e:
        queue.put(str(e))
    finally:
        s.close()

def crash_worker(path, manifest, raw):
    Store(path, manifest).write(0, raw=raw, fail="crash")

def run():
    a,b,c,bad = [fixture(k) for k in ("a","b","c")] + [fixture("bad", True)]
    manifest = {digest(x):(n,SOURCE,1) for n,x in enumerate((a,b,c,bad),1)}
    manifest[digest(c)] = (1,SOURCE,1)
    checks = []
    def ok(name, condition):
        if not condition:
            raise AssertionError(name)
        checks.append(name)
    def reject(name, f, code):
        try:
            f()
        except (ValueError, sqlite3.IntegrityError) as e:
            ok(name, str(e)==code)
        else:
            raise AssertionError(name)
    with tempfile.TemporaryDirectory(prefix="cs-v0102-") as root:
        p = str(Path(root)/"drafts.db")
        s = Store(p,manifest)
        ok("sha256 known vector",digest(b"abc")=="ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
        ok("first import",s.write(0,raw=a)==("import",1))
        ok("duplicate no-op",s.write(1,raw=a)==("duplicate",1))
        reject("stale revision",lambda:s.write(0,raw=b),"conflict")
        reject("tampered bytes",lambda:s.write(1,raw=a+b" "),"untrusted-digest")
        reject("publish flag",lambda:s.write(1,raw=bad),"draft-policy")
        reject("same generation different digest",lambda:s.write(1,raw=c),"stale-catalog")
        reject("rollback after insert",lambda:s.write(1,raw=b,fail="abort"),"abort")
        ok("rollback unchanged",len(s.checked_history()[0])==1)
        ok("next generation",s.write(1,raw=b)==("import",2))
        ok("explicit restore appends",s.write(2,target=1)==("restore",3))
        ok("restore retains versions",[r[1] for r in s.checked_history()[0]]==[digest(a),digest(b),digest(a)])
        reject("invalid restore target",lambda:s.write(3,target=99),"target")
        reject("immutable update",lambda:s.db.execute("UPDATE revisions SET publish=1 WHERE rev=1"),"immutable")
        reject("immutable delete",lambda:s.db.execute("DELETE FROM revisions WHERE rev=1"),"immutable")
        s.close()
        s=Store(p,manifest)
        ok("reopen durable history",len(s.checked_history()[0])==3)
        ok("old import still duplicate",s.write(3,raw=a)==("duplicate",3))
        reject("restore cannot reset high-water generation",lambda:s.write(3,raw=c),"stale-catalog")
        s.close()
        q=str(Path(root)/"race.db")
        Store(q,manifest).close()
        ctx=mp.get_context("spawn")
        start=ctx.Event()
        out=ctx.Queue()
        jobs=[ctx.Process(target=worker,args=(q,manifest,x,start,out)) for x in (a,b)]
        for job in jobs:
            job.start()
        start.set()
        outcomes=[out.get(timeout=15) for _ in jobs]
        for job in jobs:
            job.join(15)
        ok("parallel processes exit",all(job.exitcode==0 for job in jobs))
        ok("only one CAS winner",outcomes.count("conflict")==1 and outcomes.count(("import",1))==1)
        s=Store(q,manifest)
        ok("race persisted one revision",len(s.checked_history()[0])==1)
        s.close()
        r=str(Path(root)/"crash.db")
        Store(r,manifest).close()
        job=ctx.Process(target=crash_worker,args=(r,manifest,a))
        job.start()
        job.join(15)
        ok("process actually terminated",job.exitcode==73)
        s=Store(r,manifest)
        ok("uncommitted crash recovered",s.checked_history()[0]==[])
        ok("post-crash write succeeds",s.write(0,raw=a)==("import",1))
        s.close()
    print(json.dumps({"passed":len(checks),"checks":checks,"synthetic_only":True}))

if __name__=="__main__":
    run()

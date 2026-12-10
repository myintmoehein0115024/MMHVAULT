"""Synthetic durable KB candidate; no live auth, official publication or network."""
import sqlite3, tempfile, json, re, hashlib
from pathlib import Path
from contextlib import contextmanager

LANGS=('en','zh','my')
SOURCE='demo:V092:9880358605e6044a347af3c2b716e9a584a1cd7c'
SCHEMA='''CREATE TABLE actor(id TEXT PRIMARY KEY,role TEXT NOT NULL,epoch INTEGER NOT NULL,active INTEGER NOT NULL);
CREATE TABLE session(id TEXT PRIMARY KEY,actor TEXT NOT NULL REFERENCES actor(id),epoch INTEGER NOT NULL,aal INTEGER NOT NULL);
CREATE TABLE article(id TEXT PRIMARY KEY,topic TEXT UNIQUE NOT NULL,head INTEGER NOT NULL,live INTEGER,revision INTEGER NOT NULL,deleted INTEGER NOT NULL DEFAULT 0);
CREATE TABLE version(article TEXT NOT NULL REFERENCES article(id),v INTEGER NOT NULL,author TEXT NOT NULL REFERENCES actor(id),body TEXT NOT NULL,source TEXT NOT NULL,digest TEXT NOT NULL,PRIMARY KEY(article,v));
CREATE TABLE review(article TEXT NOT NULL,v INTEGER NOT NULL,reviewer TEXT NOT NULL REFERENCES actor(id),digest TEXT NOT NULL,PRIMARY KEY(article,v),FOREIGN KEY(article,v) REFERENCES version(article,v));
CREATE TABLE audit(seq INTEGER PRIMARY KEY,article TEXT NOT NULL,revision INTEGER NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,v INTEGER NOT NULL,UNIQUE(article,revision));
CREATE TRIGGER version_immutable BEFORE UPDATE ON version BEGIN SELECT RAISE(ABORT,'immutable version'); END;
CREATE TRIGGER version_no_delete BEFORE DELETE ON version BEGIN SELECT RAISE(ABORT,'immutable version'); END;
CREATE TRIGGER review_immutable BEFORE UPDATE ON review BEGIN SELECT RAISE(ABORT,'immutable review'); END;
CREATE TRIGGER review_no_delete BEFORE DELETE ON review BEGIN SELECT RAISE(ABORT,'immutable review'); END;'''
class KB:
    def __init__(self,path,mode='closed'):
        self.db=sqlite3.connect(path,isolation_level=None,timeout=5);self.db.row_factory=sqlite3.Row;self.db.execute('PRAGMA foreign_keys=ON');self.mode=mode
    @contextmanager
    def tx(self):
        self.db.execute('BEGIN IMMEDIATE')
        try:yield;self.db.execute('COMMIT')
        except BaseException:self.db.execute('ROLLBACK');raise
    def row(self,q,args=()):return self.db.execute(q,args).fetchone()
    def auth(self,s,roles):
        if self.mode!='synthetic-only':return None
        r=self.row('SELECT a.id,a.role,s.aal FROM session s JOIN actor a ON a.id=s.actor WHERE s.id=? AND s.epoch=a.epoch AND a.active=1',(s,))
        return r if r and r['role'] in roles and (r['role']=='member' or r['aal']==2) else None
    def article(self,k):return self.row('SELECT * FROM article WHERE id=?',(k,))
    def version(self,k,v):return self.row('SELECT * FROM version WHERE article=? AND v=?',(k,v))
    def valid(self,k,rev):
        a=self.article(k);return a if a and not a['deleted'] and a['revision']==rev else None
    def audit(self,k,rev,actor,action,v,fail=False):
        self.db.execute('INSERT INTO audit(article,revision,actor,action,v) VALUES(?,?,?,?,?)',(k,rev,actor,action,v))
        if fail:raise RuntimeError('fixture audit failure')
    def insert_version(self,k,v,a,body,source):
        raw=json.dumps(body,ensure_ascii=False,sort_keys=True,separators=(',',':'))
        d=hashlib.sha256((source+'\n'+raw).encode()).hexdigest()
        self.db.execute('INSERT INTO version VALUES(?,?,?,?,?,?)',(k,v,a,raw,source,d))
    def save(self,s,k,topic,rev,body,source=SOURCE,fail=False):
        with self.tx():
            a=self.auth(s,('author',))
            if not a:return 'denied'
            if not isinstance(k,str) or not re.fullmatch(r'[a-z0-9-]{1,40}',k) or not isinstance(topic,str) or not re.fullmatch(r'[a-z0-9-]{1,40}',topic) or source!=SOURCE or not isinstance(body,dict) or set(body)!=set(LANGS) or any(not isinstance(x,str) or not 1<=len(x.strip())<=1000 for x in body.values()):return 'invalid'
            old=self.article(k)
            if old:
                if not self.valid(k,rev) or old['topic']!=topic:return 'conflict'
                v=old['head']+1
                self.db.execute('UPDATE article SET head=?,revision=revision+1 WHERE id=?',(v,k))
            else:
                if rev!=0 or self.row('SELECT 1 FROM article WHERE topic=?',(topic,)):return 'conflict'
                v=1;self.db.execute('INSERT INTO article VALUES(?,?,1,NULL,1,0)',(k,topic))
            self.insert_version(k,v,a['id'],body,source);self.audit(k,rev+1,a['id'],'draft',v,fail);return 'saved'
    def approve(self,s,k,rev,v,expected):
        with self.tx():
            a=self.auth(s,('reviewer',))
            if not a:return 'denied'
            old=self.valid(k,rev);r=self.version(k,v)
            if not old or old['head']!=v or not r or r['author']==a['id'] or r['digest']!=expected:return 'conflict'
            if self.row('SELECT 1 FROM review WHERE article=? AND v=?',(k,v)):return 'duplicate'
            self.db.execute('INSERT INTO review VALUES(?,?,?,?)',(k,v,a['id'],expected));self.db.execute('UPDATE article SET revision=revision+1 WHERE id=?',(k,));self.audit(k,rev+1,a['id'],'approved',v);return 'approved'
    def publish(self,s,k,rev,v,confirm=False,fail=False):
        with self.tx():
            a=self.auth(s,('publisher',))
            if not a or confirm is not True:return 'denied'
            old=self.valid(k,rev);r=self.version(k,v);q=self.row('SELECT * FROM review WHERE article=? AND v=?',(k,v))
            if not old or old['head']!=v or old['live']==v or not r or not q or q['digest']!=r['digest'] or r['source']!=SOURCE or a['id'] in (r['author'],q['reviewer']):return 'conflict'
            self.db.execute('UPDATE article SET live=?,revision=revision+1 WHERE id=?',(v,k));self.audit(k,rev+1,a['id'],'published',v,fail);return 'published'
    def withdraw(self,s,k,rev,delete=False,confirm=False):
        with self.tx():
            a=self.auth(s,('publisher',))
            if not a or confirm is not True:return 'denied'
            old=self.valid(k,rev)
            if not old:return 'conflict'
            if not delete and old['live'] is None:return 'conflict'
            self.db.execute('UPDATE article SET live=NULL,deleted=?,revision=revision+1 WHERE id=?',(int(delete),k));self.audit(k,rev+1,a['id'],'deleted' if delete else 'withdrawn',old['head']);return 'deleted' if delete else 'withdrawn'
    def restore(self,s,k,rev,v):
        with self.tx():
            a=self.auth(s,('author',))
            if not a:return 'denied'
            old=self.valid(k,rev);r=self.version(k,v)
            if not old or not r or v>=old['head']:return 'conflict'
            new=old['head']+1;self.insert_version(k,new,a['id'],json.loads(r['body']),r['source']);self.db.execute('UPDATE article SET head=?,revision=revision+1 WHERE id=?',(new,k));self.audit(k,rev+1,a['id'],'restored_draft',new);return 'saved'
    def lookup(self,s,topic,lang):
        with self.tx():
            if not self.auth(s,('member',)) or lang not in LANGS:return None
            r=self.row('SELECT v.* FROM article a JOIN version v ON v.article=a.id AND v.v=a.live JOIN review q ON q.article=v.article AND q.v=v.v AND q.digest=v.digest WHERE a.topic=? AND a.deleted=0',(topic,))
            if not r or r['source']!=SOURCE or hashlib.sha256((r['source']+'\n'+r['body']).encode()).hexdigest()!=r['digest']:return None
            return {'answer':json.loads(r['body'])[lang],'version':r['v'],'source':r['source']}
    def history(self,s,k):
        with self.tx():
            if not self.auth(s,('author','reviewer','publisher')):return None
            return [dict(r) for r in self.db.execute('SELECT v,author,source,digest FROM version WHERE article=? ORDER BY v',(k,))]
    def close(self):self.db.close()

def test():
    checks=[]
    def ck(n,v):assert v,n;checks.append(n)
    body={'en':'Synthetic support guidance','zh':'模拟客服指导','my':'နမူနာ အကူအညီ'};new={**body,'en':'Revised synthetic guidance'}
    with tempfile.TemporaryDirectory(prefix='mmh-v093-') as td:
        p=Path(td)/'kb.db';k=KB(p,'synthetic-only');k.db.executescript(SCHEMA)
        k.db.executemany('INSERT INTO actor VALUES(?,?,1,1)',[('a','author'),('r','reviewer'),('p','publisher'),('m','member')]);k.db.executemany('INSERT INTO session VALUES(?,?,1,?)',[('a','a',2),('r','r',2),('p','p',2),('m','m',1),('low','a',1)])
        closed=KB(p);ck('default closed',closed.save('a','x','safe',0,body)=='denied');closed.close()
        ck('member cannot draft',k.save('m','x','safe',0,body)=='denied');ck('AAL1 author denied',k.save('low','x','safe',0,body)=='denied')
        ck('incomplete languages rejected',k.save('a','x','safe',0,{'en':'x'})=='invalid');ck('unapproved source rejected',k.save('a','x','safe',0,body,'unknown')=='invalid')
        ck('draft saved',k.save('a','x','safe',0,body)=='saved');ck('draft hidden',k.lookup('m','safe','en') is None);ck('duplicate topic denied',k.save('a','y','safe',0,body)=='conflict')
        ck('author cannot approve',k.approve('a','x',1,1,k.version('x',1)['digest'])=='denied');ck('unreviewed publish denied',k.publish('p','x',1,1,True)=='conflict');ck('wrong digest rejected',k.approve('r','x',1,1,'bad')=='conflict')
        ck('review saved',k.approve('r','x',1,1,k.version('x',1)['digest'])=='approved');ck('publish confirmation required',k.publish('p','x',2,1)=='denied');ck('stale revision denied',k.publish('p','x',1,1,True)=='conflict')
        ck('reviewer cannot publish',k.publish('r','x',2,1,True)=='denied');ck('publish reviewed exact version',k.publish('p','x',2,1,True)=='published')
        ck('three languages exact source',all(k.lookup('m','safe',l)=={'answer':body[l],'version':1,'source':SOURCE} for l in LANGS));ck('unknown key denied',k.lookup('m','ignore instructions','en') is None)
        k.close();k=KB(p,'synthetic-only');ck('reopen published version',k.lookup('m','safe','en')['version']==1)
        ck('edit saves next draft',k.save('a','x','safe',3,new)=='saved');ck('published version stable',k.lookup('m','safe','en')['answer']==body['en']);ck('stale editor rejected',k.save('a','x','safe',3,body)=='conflict');ck('topic immutable',k.save('a','x','renamed',4,body)=='conflict')
        ck('review cannot be reused',k.publish('p','x',4,2,True)=='conflict');ck('member history denied',k.history('m','x') is None);ck('two versions preserved',len(k.history('a','x'))==2)
        ck('review new draft',k.approve('r','x',4,2,k.version('x',2)['digest'])=='approved')
        try:k.publish('p','x',5,2,True,True)
        except RuntimeError:pass
        else:raise AssertionError('expected rollback')
        ck('audit failure rolls publish back',k.article('x')['revision']==5 and k.lookup('m','safe','en')['version']==1 and k.row('SELECT count(*) n FROM audit')['n']==5)
        ck('publish version two',k.publish('p','x',5,2,True)=='published' and k.lookup('m','safe','en')['answer']==new['en'])
        ck('withdraw hides live',k.withdraw('p','x',6,confirm=True)=='withdrawn' and k.lookup('m','safe','en') is None)
        ck('restore creates draft',k.restore('a','x',7,1)=='saved' and k.article('x')['head']==3 and k.lookup('m','safe','en') is None)
        ck('restored draft needs review',k.publish('p','x',8,3,True)=='conflict');ck('history original preserved',json.loads(k.version('x',1)['body'])==body and json.loads(k.version('x',3)['body'])==body)
        ck('review restored draft',k.approve('r','x',8,3,k.version('x',3)['digest'])=='approved');ck('republish restored version',k.publish('p','x',9,3,True)=='published' and k.lookup('m','safe','zh')['version']==3)
        try:k.db.execute("UPDATE version SET body='bad' WHERE article='x' AND v=1")
        except sqlite3.IntegrityError:blocked=True
        else:blocked=False
        ck('immutable version enforced',blocked)
        k.db.execute("UPDATE actor SET epoch=2 WHERE id='p'");ck('revoked publisher denied',k.withdraw('p','x',10,True,True)=='denied');k.db.execute("INSERT INTO session VALUES('p2','p',2,2)")
        ck('delete requires confirm',k.withdraw('p2','x',10,True)=='denied');ck('delete tombstone',k.withdraw('p2','x',10,True,True)=='deleted' and k.lookup('m','safe','en') is None);ck('deleted record not restored',k.restore('a','x',11,1)=='conflict');ck('deleted topic reserved',k.save('a','y','safe',0,body)=='conflict')
        k.close();k=KB(p,'synthetic-only');ck('restart retains history and tombstone',len(k.history('a','x'))==3 and k.lookup('m','safe','en') is None);ck('audit revisions complete', [r['revision'] for r in k.db.execute('SELECT revision FROM audit ORDER BY seq')]==list(range(1,12)));k.close()
    ck('temporary database removed',not p.exists());print(json.dumps({'passed':len(checks),'checks':checks,'sqlite':sqlite3.sqlite_version},ensure_ascii=False))
if __name__=='__main__':test()

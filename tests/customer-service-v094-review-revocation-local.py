"""V094 local synthetic review withdrawal guard; no live publication or auth."""
import importlib.util, hashlib, json, sqlite3, tempfile, sys
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
BASE='c1030e6643da22dac7c03a38f2e7c2b18075ba9e'
base=Path(sys.argv[1]) if len(sys.argv)>1 else Path(__file__).with_name('customer-service-v093-versioned-kb-local.py')
raw=base.read_bytes();assert hashlib.sha1(('blob '+str(len(raw))+'\0').encode()+raw).hexdigest()==BASE
spec=importlib.util.spec_from_file_location('v093',base);mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
EXTRA='''CREATE TABLE review_revocation(article TEXT NOT NULL,v INTEGER NOT NULL,actor TEXT NOT NULL REFERENCES actor(id),reason TEXT NOT NULL CHECK(reason IN ('withdrawn','revoked','deleted')),PRIMARY KEY(article,v),FOREIGN KEY(article,v) REFERENCES version(article,v));
CREATE TRIGGER revoke_immutable BEFORE UPDATE ON review_revocation BEGIN SELECT RAISE(ABORT,'immutable revocation'); END;
CREATE TRIGGER revoke_no_delete BEFORE DELETE ON review_revocation BEGIN SELECT RAISE(ABORT,'immutable revocation'); END;'''
class Guard(mod.KB):
    def blocked(self,k,v):return self.row('SELECT 1 FROM review_revocation WHERE article=? AND v=?',(k,v)) is not None
    def invalidate(self,k,v,a,reason):
        self.db.execute('INSERT OR IGNORE INTO review_revocation VALUES(?,?,?,?)',(k,v,a,reason))
    def approve(self,s,k,rev,v,expected):
        # Parent transaction remains authoritative; no nested transaction.
        with self.tx():
            a=self.auth(s,('reviewer',));old=self.valid(k,rev);r=self.version(k,v)
            if not a:return 'denied'
            if not old or old['head']!=v or not r or r['author']==a['id'] or r['digest']!=expected or self.blocked(k,v):return 'conflict'
            if self.row('SELECT 1 FROM review WHERE article=? AND v=?',(k,v)):return 'duplicate'
            self.db.execute('INSERT INTO review VALUES(?,?,?,?)',(k,v,a['id'],expected));self.db.execute('UPDATE article SET revision=revision+1 WHERE id=?',(k,));self.audit(k,rev+1,a['id'],'approved',v);return 'approved'
    def publish(self,s,k,rev,v,confirm=False,fail=False):
        with self.tx():
            a=self.auth(s,('publisher',));old=self.valid(k,rev);r=self.version(k,v);q=self.row('SELECT * FROM review WHERE article=? AND v=?',(k,v))
            if not a or confirm is not True:return 'denied'
            if not old or old['head']!=v or old['live']==v or not r or not q or self.blocked(k,v) or q['digest']!=r['digest'] or r['source']!=mod.SOURCE or a['id'] in (r['author'],q['reviewer']):return 'conflict'
            self.db.execute('UPDATE article SET live=?,revision=revision+1 WHERE id=?',(v,k));self.audit(k,rev+1,a['id'],'published',v,fail);return 'published'
    def withdraw(self,s,k,rev,delete=False,confirm=False,fail=False):
        with self.tx():
            a=self.auth(s,('publisher',));old=self.valid(k,rev)
            if not a or confirm is not True:return 'denied'
            if not old or (not delete and old['live'] is None):return 'conflict'
            if old['live'] is not None:self.invalidate(k,old['live'],a['id'],'deleted' if delete else 'withdrawn')
            self.db.execute('UPDATE article SET live=NULL,deleted=?,revision=revision+1 WHERE id=?',(int(delete),k));self.audit(k,rev+1,a['id'],'deleted' if delete else 'withdrawn',old['head'],fail);return 'deleted' if delete else 'withdrawn'
    def revoke(self,s,k,rev,v,confirm=False,fail=False):
        with self.tx():
            a=self.auth(s,('reviewer','publisher'));old=self.valid(k,rev);q=self.row('SELECT * FROM review WHERE article=? AND v=?',(k,v))
            if not a or confirm is not True:return 'denied'
            if not old or not q or self.blocked(k,v):return 'conflict'
            if a['role']=='reviewer' and a['id']!=q['reviewer']:return 'denied'
            self.invalidate(k,v,a['id'],'revoked');self.db.execute('UPDATE article SET live=CASE WHEN live=? THEN NULL ELSE live END,revision=revision+1 WHERE id=?',(v,k));self.audit(k,rev+1,a['id'],'revoked',v,fail);return 'revoked'
    def lookup(self,s,topic,lang):
        with self.tx():
            if not self.auth(s,('member',)) or lang not in mod.LANGS:return None
            r=self.row('SELECT v.* FROM article a JOIN version v ON v.article=a.id AND v.v=a.live JOIN review q ON q.article=v.article AND q.v=v.v AND q.digest=v.digest WHERE a.topic=? AND a.deleted=0 AND NOT EXISTS(SELECT 1 FROM review_revocation x WHERE x.article=v.article AND x.v=v.v)',(topic,))
            if not r or r['source']!=mod.SOURCE or hashlib.sha256((r['source']+'\n'+r['body']).encode()).hexdigest()!=r['digest']:return None
            return {'answer':json.loads(r['body'])[lang],'version':r['v'],'source':r['source']}

def test():
    checks=[]
    def ck(n,v):assert v,n;checks.append(n)
    body={'en':'Demo answer','zh':'示例回答','my':'နမူနာ'}
    with tempfile.TemporaryDirectory(prefix='mmh-v094-') as td:
        path=Path(td)/'kb.db';k=Guard(path,'synthetic-only');k.db.executescript(mod.SCHEMA+EXTRA)
        for actor,role in [('a','author'),('r','reviewer'),('r2','reviewer'),('p','publisher'),('m','member')]:
            k.db.execute('INSERT INTO actor VALUES(?,?,1,1)',(actor,role));k.db.execute('INSERT INTO session VALUES(?,?,1,2)',(actor,actor))
        def approve(v,rev):return k.approve('r','x',rev,v,k.version('x',v)['digest'])
        ck('draft and review',k.save('a','x','topic',0,body)=='saved' and approve(1,1)=='approved')
        ck('member cannot revoke',k.revoke('m','x',2,1,True)=='denied')
        ck('other reviewer cannot revoke',k.revoke('r2','x',2,1,True)=='denied')
        ck('confirmation required',k.revoke('r','x',2,1)=='denied')
        ck('stale revocation rejected',k.revoke('r','x',1,1,True)=='conflict')
        ck('revoke approved unpublished version',k.revoke('r','x',2,1,True)=='revoked')
        ck('revoked approval cannot publish',k.publish('p','x',3,1,True)=='conflict')
        ck('same version cannot be reviewed again',approve(1,3)=='conflict')
        ck('new draft independently reviewed',k.save('a','x','topic',3,body)=='saved' and approve(2,4)=='approved')
        ck('new reviewed version published',k.publish('p','x',5,2,True)=='published' and k.lookup('m','topic','en')['version']==2)
        try:k.revoke('p','x',6,2,True,True)
        except RuntimeError:pass
        else:raise AssertionError('expected failure')
        ck('audit failure rolls revoke back',not k.blocked('x',2) and k.lookup('m','topic','en')['version']==2 and k.article('x')['revision']==6)
        ck('publisher emergency revoke hides live',k.revoke('p','x',6,2,True)=='revoked' and k.lookup('m','topic','en') is None)
        ck('duplicate revoke denied',k.revoke('p','x',7,2,True)=='conflict')
        ck('old approval preserved but unusable',k.row('SELECT count(*) n FROM review')['n']==2 and k.publish('p','x',7,2,True)=='conflict')
        ck('restore needs new review',k.restore('a','x',7,1)=='saved' and k.publish('p','x',8,3,True)=='conflict')
        ck('restored new version published',approve(3,8)=='approved' and k.publish('p','x',9,3,True)=='published')
        try:k.withdraw('p','x',10,confirm=True,fail=True)
        except RuntimeError:pass
        else:raise AssertionError('expected failure')
        ck('withdraw rollback atomic',not k.blocked('x',3) and k.lookup('m','topic','en')['version']==3)
        ck('withdraw invalidates published version',k.withdraw('p','x',10,confirm=True)=='withdrawn' and k.blocked('x',3) and k.lookup('m','topic','en') is None)
        ck('withdrawn version cannot republish',k.publish('p','x',11,3,True)=='conflict')
        ck('withdrawn version cannot reapprove',approve(3,11)=='conflict')
        ck('fresh draft and approval',k.save('a','x','topic',11,body)=='saved' and approve(4,12)=='approved')
        barrier=Barrier(2)
        def compete(action):
            other=Guard(path,'synthetic-only')
            try:
                barrier.wait(timeout=5)
                return other.publish('p','x',13,4,True) if action=='publish' else other.revoke('r','x',13,4,True)
            finally:other.close()
        with ThreadPoolExecutor(max_workers=2) as pool:results=list(pool.map(compete,['publish','revoke']))
        ck('concurrent same revision only one succeeds',results in (['published','conflict'],['conflict','revoked']))
        if results[0]=='published':ck('fresh revision revoke clears publication',k.revoke('r','x',14,4,True)=='revoked')
        else:ck('revocation winner prevents publication',k.publish('p','x',14,4,True)=='conflict')
        ck('revoked concurrent version hidden',k.lookup('m','topic','en') is None)
        k.close();k=Guard(path,'synthetic-only');ck('revocation survives reopen',all(k.blocked('x',v) for v in range(1,5)) and k.lookup('m','topic','en') is None)
        for sql in ('UPDATE review_revocation SET reason=\'deleted\'','DELETE FROM review_revocation'):
            try:k.db.execute(sql)
            except sqlite3.IntegrityError:blocked=True
            else:blocked=False
            ck('revocation trigger '+sql.split()[0],blocked)
        rev=k.article('x')['revision'];ck('deleted tombstone retained',k.withdraw('p','x',rev,delete=True,confirm=True)=='deleted' and k.save('a','y','topic',0,body)=='conflict')
        ck('audit continuous revisions',[r['revision'] for r in k.db.execute('SELECT revision FROM audit ORDER BY seq')]==list(range(1,rev+2)))
        k.close()
    ck('temporary database removed',not path.exists());print(json.dumps({'passed':len(checks),'checks':checks,'race':results,'sqlite':sqlite3.sqlite_version}))
if __name__=='__main__':test()

"""V096 synthetic source lifecycle and lookup fence. No live auth, network or AI."""
import hashlib, json, re, sqlite3, tempfile, sys, importlib.util
from pathlib import Path
base=Path(sys.argv[1]) if len(sys.argv)>1 else Path(__file__).with_name('customer-service-v093-versioned-kb-local.py')
guard=Path(sys.argv[2]) if len(sys.argv)>2 else Path(__file__).with_name('customer-service-v094-review-revocation-local.py')
for p,sha in [(base,'c1030e6643da22dac7c03a38f2e7c2b18075ba9e'),(guard,'6e41ed7ac020d7f290a103a705d0e81541417268')]:
    raw=p.read_bytes();assert hashlib.sha1(('blob '+str(len(raw))+'\0').encode()+raw).hexdigest()==sha
spec=importlib.util.spec_from_file_location('v094',guard);mod=importlib.util.module_from_spec(spec)
oldargv=sys.argv[:]
try:
    sys.argv=[str(guard),str(base)];spec.loader.exec_module(mod)
finally:sys.argv=oldargv
EXTRA='''CREATE TABLE source_registry(id TEXT PRIMARY KEY,release TEXT NOT NULL,sha TEXT NOT NULL CHECK(length(sha)=64));
CREATE TABLE source_retirement(id TEXT PRIMARY KEY REFERENCES source_registry(id),actor TEXT NOT NULL REFERENCES actor(id));
CREATE TABLE release_manifest(id INTEGER PRIMARY KEY CHECK(id=1),release TEXT NOT NULL,generation INTEGER NOT NULL CHECK(generation>0));
CREATE TABLE source_audit(seq INTEGER PRIMARY KEY,actor TEXT NOT NULL REFERENCES actor(id),action TEXT NOT NULL,subject TEXT NOT NULL,generation INTEGER NOT NULL);
CREATE TRIGGER source_immutable BEFORE UPDATE ON source_registry BEGIN SELECT RAISE(ABORT,'immutable source'); END;
CREATE TRIGGER source_no_delete BEFORE DELETE ON source_registry BEGIN SELECT RAISE(ABORT,'immutable source'); END;
CREATE TRIGGER retirement_immutable BEFORE UPDATE ON source_retirement BEGIN SELECT RAISE(ABORT,'immutable retirement'); END;
CREATE TRIGGER retirement_no_delete BEFORE DELETE ON source_retirement BEGIN SELECT RAISE(ABORT,'immutable retirement'); END;
CREATE TRIGGER manifest_monotonic BEFORE UPDATE ON release_manifest WHEN NEW.id<>OLD.id OR NEW.generation<>OLD.generation+1 BEGIN SELECT RAISE(ABORT,'generation conflict'); END;
CREATE TRIGGER manifest_no_delete BEFORE DELETE ON release_manifest BEGIN SELECT RAISE(ABORT,'immutable manifest'); END;
CREATE TRIGGER source_audit_immutable BEFORE UPDATE ON source_audit BEGIN SELECT RAISE(ABORT,'immutable audit'); END;
CREATE TRIGGER source_audit_no_delete BEFORE DELETE ON source_audit BEGIN SELECT RAISE(ABORT,'immutable audit'); END;'''
class SourceGuard(mod.Guard):
    def manifest(self):return self.row('SELECT release,generation FROM release_manifest WHERE id=1')
    def binding(self,source):
        m=self.manifest();r=self.row('SELECT * FROM source_registry WHERE id=? AND NOT EXISTS(SELECT 1 FROM source_retirement WHERE id=source_registry.id)',(source,))
        if not m or not r or r['release']!=m['release']:return None
        return json.dumps([r['id'],r['release'],r['sha'],m['generation']],separators=(',',':'))
    def current(self,r):
        if not r:return False
        try:x=json.loads(r['source'])
        except (ValueError,TypeError):return False
        return isinstance(x,list) and len(x)==4 and isinstance(x[0],str) and self.binding(x[0])==r['source'] and hashlib.sha256((r['source']+'\n'+r['body']).encode()).hexdigest()==r['digest']
    def source_event(self,a,action,subject,g,fail):
        self.db.execute('INSERT INTO source_audit(actor,action,subject,generation) VALUES(?,?,?,?)',(a,action,subject,g))
        if fail:raise RuntimeError('fixture audit failure')
    def activate(self,s,release,g,confirm=False,fail=False):
        with self.tx():
            a=self.auth(s,('publisher',));m=self.manifest()
            if not a or confirm is not True:return 'denied'
            if not m or m['generation']!=g or m['release']==release:return 'conflict'
            if not self.row('SELECT 1 FROM source_registry WHERE release=? AND NOT EXISTS(SELECT 1 FROM source_retirement WHERE id=source_registry.id)',(release,)):return 'source_unavailable'
            self.db.execute('UPDATE release_manifest SET release=?,generation=generation+1 WHERE id=1',(release,));self.source_event(a['id'],'activate',release,g+1,fail);return 'activated'
    def retire(self,s,source,g,confirm=False,fail=False):
        with self.tx():
            a=self.auth(s,('publisher',));m=self.manifest()
            if not a or confirm is not True:return 'denied'
            if not m or m['generation']!=g or not self.row('SELECT 1 FROM source_registry WHERE id=?',(source,)) or self.row('SELECT 1 FROM source_retirement WHERE id=?',(source,)):return 'conflict'
            self.db.execute('INSERT INTO source_retirement VALUES(?,?)',(source,a['id']));self.source_event(a['id'],'retire',source,g,fail);return 'retired'
    def save(self,s,k,topic,rev,body,source,fail=False):
        with self.tx():
            a=self.auth(s,('author',))
            if not a:return 'denied'
            if not isinstance(k,str) or not re.fullmatch('[a-z0-9-]{1,40}',k) or not isinstance(topic,str) or not re.fullmatch('[a-z0-9-]{1,40}',topic) or not isinstance(body,dict) or set(body)!=set(mod.mod.LANGS) or any(not isinstance(x,str) or not 1<=len(x.strip())<=1000 for x in body.values()):return 'invalid'
            binding=self.binding(source)
            if not binding:return 'source_unavailable'
            old=self.article(k)
            if old:
                if not self.valid(k,rev) or old['topic']!=topic:return 'conflict'
                v=old['head']+1;self.db.execute('UPDATE article SET head=?,revision=revision+1 WHERE id=?',(v,k))
            else:
                if rev!=0 or self.row('SELECT 1 FROM article WHERE topic=?',(topic,)):return 'conflict'
                v=1;self.db.execute('INSERT INTO article VALUES(?,?,1,NULL,1,0)',(k,topic))
            self.insert_version(k,v,a['id'],body,binding);self.audit(k,rev+1,a['id'],'draft',v,fail);return 'saved'
    def restore(self,s,k,rev,v):
        with self.tx():
            a=self.auth(s,('author',));old=self.valid(k,rev);r=self.version(k,v)
            if not a:return 'denied'
            if not old or not r or v>=old['head']:return 'conflict'
            if not self.current(r):return 'source_unavailable'
            new=old['head']+1;self.insert_version(k,new,a['id'],json.loads(r['body']),r['source']);self.db.execute('UPDATE article SET head=?,revision=revision+1 WHERE id=?',(new,k));self.audit(k,rev+1,a['id'],'restored_draft',new);return 'saved'
    def approve(self,s,k,rev,v,expected):
        with self.tx():
            a=self.auth(s,('reviewer',));old=self.valid(k,rev);r=self.version(k,v)
            if not a:return 'denied'
            if not old or old['head']!=v or not r or r['author']==a['id'] or r['digest']!=expected or self.blocked(k,v):return 'conflict'
            if not self.current(r):return 'source_unavailable'
            if self.row('SELECT 1 FROM review WHERE article=? AND v=?',(k,v)):return 'duplicate'
            self.db.execute('INSERT INTO review VALUES(?,?,?,?)',(k,v,a['id'],expected));self.db.execute('UPDATE article SET revision=revision+1 WHERE id=?',(k,));self.audit(k,rev+1,a['id'],'approved',v);return 'approved'
    def publish(self,s,k,rev,v,confirm=False,fail=False):
        with self.tx():
            a=self.auth(s,('publisher',));old=self.valid(k,rev);r=self.version(k,v);q=self.row('SELECT * FROM review WHERE article=? AND v=?',(k,v))
            if not a or confirm is not True:return 'denied'
            if not old or old['head']!=v or old['live']==v or not r or not q or self.blocked(k,v) or q['digest']!=r['digest'] or a['id'] in (r['author'],q['reviewer']):return 'conflict'
            if not self.current(r):return 'source_unavailable'
            self.db.execute('UPDATE article SET live=?,revision=revision+1 WHERE id=?',(v,k));self.audit(k,rev+1,a['id'],'published',v,fail);return 'published'
    def candidate(self,s,topic,lang):
        a=self.auth(s,('member',))
        if not a or lang not in mod.mod.LANGS:return None
        r=self.row('SELECT v.*,a.revision FROM article a JOIN version v ON v.article=a.id AND v.v=a.live JOIN review q ON q.article=v.article AND q.v=v.v AND q.digest=v.digest WHERE a.topic=? AND a.deleted=0 AND NOT EXISTS(SELECT 1 FROM review_revocation x WHERE x.article=v.article AND x.v=v.v)',(topic,))
        if not self.current(r):return None
        # Internal descriptor only, no cached answer. Never expose as client authority.
        fence=(s,topic,lang,r['article'],r['revision'],r['v'],r['source'],r['digest'])
        return fence,{'answer':json.loads(r['body'])[lang],'version':r['v'],'source':json.loads(r['source'])[0],'generation':self.manifest()['generation']}
    def prepare(self,s,topic,lang):
        with self.tx():
            x=self.candidate(s,topic,lang);return x[0] if x else None
    def deliver(self,s,topic,lang,fence):
        with self.tx():
            x=self.candidate(s,topic,lang);return x[1] if x and x[0]==fence else None
    def lookup(self,s,topic,lang):
        with self.tx():
            x=self.candidate(s,topic,lang);return x[1] if x else None

def test():
    checks=[]
    def ck(n,v):assert v,n;checks.append(n)
    b={'en':'Synthetic answer','zh':'示例回答','my':'နမူနာ'}
    with tempfile.TemporaryDirectory(prefix='mmh-v096-') as td:
        path=Path(td)/'kb.db';k=SourceGuard(path,'synthetic-only');k.db.executescript(mod.mod.SCHEMA+mod.EXTRA+EXTRA)
        for a,r in [('a','author'),('r','reviewer'),('p','publisher'),('m','member'),('n','member')]:
            k.db.execute('INSERT INTO actor VALUES(?,?,1,1)',(a,r));k.db.execute('INSERT INTO session VALUES(?,?,1,2)',(a,a))
        k.db.executemany('INSERT INTO source_registry VALUES(?,?,?)',[('s1','r1','a'*64),('s2','r2','b'*64),('s3','r1','c'*64)])
        k.db.execute("INSERT INTO release_manifest VALUES(1,'r1',1)")
        def approve(v,rev):return k.approve('r','x',rev,v,k.version('x',v)['digest'])
        ck('unknown source denied',k.save('a','x','topic',0,b,'missing')=='source_unavailable')
        ck('wrong release draft denied',k.save('a','x','topic',0,b,'s2')=='source_unavailable')
        ck('first reviewed source published',k.save('a','x','topic',0,b,'s1')=='saved' and approve(1,1)=='approved' and k.publish('p','x',2,1,True)=='published')
        f=k.prepare('m','topic','en');ck('internal fence contains no answer',f is not None and b['en'] not in f)
        ck('fenced result delivered',k.deliver('m','topic','en',f)['answer']==b['en'])
        ck('cross session fence denied',k.deliver('n','topic','en',f) is None)
        ck('cross language fence denied',k.deliver('m','topic','zh',f) is None)
        ck('member cannot activate',k.activate('m','r2',1,True)=='denied')
        ck('confirmation required',k.activate('p','r2',1)=='denied')
        ck('stale activation denied',k.activate('p','r2',0,True)=='conflict')
        ck('unknown release denied',k.activate('p','r9',1,True)=='source_unavailable')
        try:k.activate('p','r2',1,True,True)
        except RuntimeError:pass
        else:raise AssertionError('expected rollback')
        ck('activation audit rollback',k.manifest()['generation']==1 and k.deliver('m','topic','en',f) is not None)
        ck('release activation increments generation',k.activate('p','r2',1,True)=='activated' and k.manifest()['generation']==2)
        ck('old knowledge and pending descriptor invalid',k.lookup('m','topic','en') is None and k.deliver('m','topic','en',f) is None)
        ck('new release draft and review',k.save('a','x','topic',3,b,'s2')=='saved' and approve(2,4)=='approved')
        ck('rollback to old release increments generation',k.activate('p','r1',2,True)=='activated' and k.manifest()['generation']==3)
        ck('old release never restores previous binding',k.lookup('m','topic','en') is None and k.deliver('m','topic','en',f) is None)
        ck('pending old generation approval not usable',k.publish('p','x',5,2,True)=='source_unavailable')
        ck('old generation restore denied',k.restore('a','x',5,1)=='source_unavailable')
        ck('new generation requires fresh review',k.save('a','x','topic',5,b,'s1')=='saved' and k.publish('p','x',6,3,True)=='conflict')
        ck('fresh review publishes current generation',approve(3,6)=='approved' and k.publish('p','x',7,3,True)=='published' and k.lookup('m','topic','my')['generation']==3)
        f2=k.prepare('m','topic','en');ck('unauthorized retirement denied',k.retire('r','s1',3,True)=='denied')
        try:k.retire('p','s1',3,True,True)
        except RuntimeError:pass
        else:raise AssertionError('expected rollback')
        ck('retirement rollback preserves source',k.deliver('m','topic','en',f2) is not None and not k.row("SELECT 1 FROM source_retirement WHERE id='s1'"))
        ck('permanent retirement',k.retire('p','s1',3,True)=='retired')
        ck('retired answer and descriptor hidden',k.lookup('m','topic','en') is None and k.deliver('m','topic','en',f2) is None)
        ck('retired source cannot create draft',k.save('a','x','topic',8,b,'s1')=='source_unavailable')
        ck('duplicate retirement denied',k.retire('p','s1',3,True)=='conflict')
        for sql in ["UPDATE source_registry SET sha='"+'d'*64+"' WHERE id='s1'","DELETE FROM source_retirement WHERE id='s1'","UPDATE source_retirement SET actor='r' WHERE id='s1'","UPDATE release_manifest SET generation=1 WHERE id=1","DELETE FROM release_manifest WHERE id=1","DELETE FROM source_audit"]:
            try:k.db.execute(sql)
            except sqlite3.IntegrityError:ok=True
            else:ok=False
            ck('blocked '+sql.split()[0]+' '+sql.split()[1],ok)
        ck('replacement source separately reviewed',k.save('a','x','topic',8,b,'s3')=='saved' and approve(4,9)=='approved' and k.publish('p','x',10,4,True)=='published')
        f3=k.prepare('m','topic','en');ck('old source fence cannot return replacement',k.deliver('m','topic','en',f2) is None)
        k.db.execute("UPDATE actor SET epoch=2 WHERE id='m'");ck('revoked session fence denied',k.deliver('m','topic','en',f3) is None)
        k.db.execute("INSERT INTO session VALUES('m2','m',2,1)");ck('new session needs fresh fence',k.deliver('m2','topic','en',f3) is None and k.lookup('m2','topic','en')['source']=='s3')
        f4=k.prepare('m2','topic','en');ck('review revocation invalidates fence',k.revoke('r','x',11,4,True)=='revoked' and k.deliver('m2','topic','en',f4) is None)
        k.close();k=SourceGuard(path,'synthetic-only');ck('reopen preserves retirement and generation',k.manifest()['generation']==3 and k.binding('s1') is None and k.lookup('m2','topic','en') is None)
        ck('source audit exact successful events',[tuple(r) for r in k.db.execute('SELECT action,subject,generation FROM source_audit ORDER BY seq')]==[('activate','r2',2),('activate','r1',3),('retire','s1',3)])
        k.close()
    ck('fixture removed',not path.exists());print(json.dumps({'passed':len(checks),'checks':checks,'sqlite':sqlite3.sqlite_version}))
if __name__=='__main__':test()

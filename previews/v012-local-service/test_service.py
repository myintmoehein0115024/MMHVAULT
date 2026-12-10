import json, tempfile, threading, urllib.request, urllib.error, http.cookiejar, sqlite3
from pathlib import Path
from service import LocalDemo,opaque

def run():
    checks=[]
    def ck(name,v):assert v,name;checks.append(name)
    with tempfile.TemporaryDirectory() as tmp:
        db=Path(tmp)/'fixture.db';server=LocalDemo(db);thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
        class Client:
            def __init__(self):self.jar=http.cookiejar.CookieJar();self.op=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar))
            def call(self,r,p=None,origin=None):
                req=urllib.request.Request(server.origin+'/api/'+r,data=json.dumps(p or {}).encode(),headers={'Content-Type':'application/json','Origin':server.origin if origin is None else origin,'X-MMH-Demo':'1'})
                try:response=self.op.open(req,timeout=5)
                except urllib.error.HTTPError as e:response=e
                with response:return response.status,json.load(response)
            def data(self,r,p=None):status,x=self.call(r,p);assert x['ok'],(r,status,x);return x.get('data')
            def write(self,r,**p):return self.data(r,dict(key=opaque('req-'),**p))
        a,b,g,l,anon=Client(),Client(),Client(),Client(),Client()
        ck('anonymous denied',anon.call('list')[0]==401)
        ck('cross-origin blocked',a.call('login',{'identity':'member-a'},'http://bad.invalid')[0]==403)
        for client,identity in [(a,'member-a'),(b,'member-b'),(g,'agent'),(l,'lead')]:ck('session '+identity,client.data('login',{'identity':identity})['identity']==identity)
        ck('initial empty',a.data('list')['cases']==[])
        p=dict(key=opaque('req-'),topic='Fictional question',body='First message');x=a.data('create',p);cid=x['id'];rev=x['rev']
        ck('member creates',rev==1);ck('create exact replay',a.data('create',p)['id']==cid and len(a.data('list')['cases'])==1)
        ck('changed replay blocked',a.call('create',dict(p,body='different'))[0]==409)
        ck('member B list isolated',b.data('list')['cases']==[]);ck('member B detail denied',b.call('detail',{'id':cid})[0]==404)
        ck('member cannot note',a.call('note',dict(key=opaque('req-'),id=cid,rev=rev,body='x'))[0]==403)
        ck('member cannot assign',a.call('assign',dict(key=opaque('req-'),id=cid,rev=rev,target='agent'))[0]==403)
        ck('member cannot audit',a.call('audit')[0]==403);ck('member cannot list agents',a.call('agents')[0]==403)
        ck('unassigned agent cannot send',g.call('send',dict(key=opaque('req-'),id=cid,rev=rev,body='x'))[0]==403)
        ck('staff queue sees unread',g.data('list')['cases'][0]['unread']==1)
        rev=l.write('assign',id=cid,rev=rev,target='agent')['rev'];ck('assigned',g.data('detail',{'id':cid})['owner']=='agent')
        ck('stale revision blocked',g.call('send',dict(key=opaque('req-'),id=cid,rev=1,body='old'))[0]==409)
        ck('non-owner supervisor cannot send',l.call('send',dict(key=opaque('req-'),id=cid,rev=rev,body='x'))[0]==403)
        rev=g.write('note',id=cid,rev=rev,body='INTERNAL ONLY')['rev'];ck('note staff visible',any(m['kind']=='note' for m in g.data('detail',{'id':cid})['messages']))
        ck('member projection excludes notes and owner','INTERNAL ONLY' not in json.dumps(a.data('detail',{'id':cid})) and 'owner' not in a.data('detail',{'id':cid}))
        p=dict(key=opaque('req-'),id=cid,rev=rev,body='Public answer');rev=g.data('send',p)['rev'];ck('reply exact replay',g.data('send',p)['replayed'])
        d=a.data('detail',{'id':cid});ck('member receives reply',len(d['messages'])==2 and d['messages'][-1]['body']=='Public answer');ck('member unread',d['unread']==1)
        a.write('seen',id=cid,seq=d['lastSeq']);ck('seen cursor',a.data('detail',{'id':cid})['unread']==0)
        a.write('seen',id=cid,seq=0);ck('seen cursor monotonic',a.data('detail',{'id':cid})['unread']==0)
        rev=a.write('send',id=cid,rev=rev,body='Followup')['rev'];ck('followup visible',g.data('detail',{'id':cid})['messages'][-1]['body']=='Followup')
        ck('other member write denied',b.call('send',dict(key=opaque('req-'),id=cid,rev=rev,body='x'))[0]==404)
        # Force a synthetic audit write failure; receipt, message and revision must roll back together.
        failed=dict(key=opaque('req-'),id=cid,rev=rev,body='Atomic retry')
        with sqlite3.connect(db) as conn:conn.execute("CREATE TRIGGER fail_audit BEFORE INSERT ON audit WHEN NEW.action='send' BEGIN SELECT RAISE(ABORT,'fixture failure'); END")
        ck('audit failure fails closed',g.call('send',failed)[0]==503)
        ck('atomic failure leaves no message or revision',g.data('detail',{'id':cid})['rev']==rev and 'Atomic retry' not in json.dumps(g.data('detail',{'id':cid})))
        with sqlite3.connect(db) as conn:
            ck('failed mutation leaves no receipt',conn.execute('SELECT count(*) FROM receipts WHERE key=?',(failed['key'],)).fetchone()[0]==0)
            conn.execute('DROP TRIGGER fail_audit')
        rev=g.data('send',failed)['rev'];ck('same request succeeds after confirmed rollback',g.data('send',failed)['replayed'])
        # Two independent requests at the same revision: exactly one succeeds.
        results=[]
        def concurrent(body):results.append(g.call('send',dict(key=opaque('req-'),id=cid,rev=rev,body=body))[0])
        t1=threading.Thread(target=concurrent,args=('Race one',));t2=threading.Thread(target=concurrent,args=('Race two',));t1.start();t2.start();t1.join();t2.join();ck('same revision race one winner',sorted(results)==[200,409]);rev=g.data('detail',{'id':cid})['rev']
        rev=g.write('resolve',id=cid,rev=rev)['rev'];ck('resolved rejects member send',a.call('send',dict(key=opaque('req-'),id=cid,rev=rev,body='late'))[0]==409)
        rev=l.write('close',id=cid,rev=rev)['rev'];ck('closed persisted',a.data('detail',{'id':cid})['state']=='closed')
        ck('audit has no message content','INTERNAL ONLY' not in json.dumps(l.data('audit')) and 'Public answer' not in json.dumps(l.data('audit')))
        ck('agent cannot edit other presence',g.call('presence',dict(key=opaque('req-'),target='lead',state='offline'))[0]==403)
        g.write('presence',target='agent',state='offline');other=b.write('create',topic='Other case',body='Other message');ck('offline assignment blocked',l.call('assign',dict(key=opaque('req-'),id=other['id'],rev=1,target='agent'))[0]==409)
        old_cookie=next(iter(a.jar)).value;a.data('logout');ck('logout denies next read',a.call('list')[0]==401)
        ck('old token revoked',old_cookie not in server.sessions)
        server.shutdown();server.server_close();thread.join();server=LocalDemo(db);thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start();a2=Client();a2.data('login',{'identity':'member-a'});ck('restart preserves case and messages',a2.data('detail',{'id':cid})['state']=='closed' and len(a2.data('detail',{'id':cid})['messages'])==5)
        with sqlite3.connect(db) as conn:ck('database integrity',conn.execute('PRAGMA integrity_check').fetchone()[0]=='ok');ck('foreign keys valid',conn.execute('PRAGMA foreign_key_check').fetchall()==[])
        server.shutdown();server.server_close();thread.join()
    ck('temporary database removed',not db.exists());return checks
if __name__=='__main__':
    checks=run();print(json.dumps({'passed':len(checks),'checks':checks},indent=2))

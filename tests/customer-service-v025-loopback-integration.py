"""Loopback-only synthetic HTTPS integration test. Never deploy this fixture."""
import hashlib, http.client, ipaddress, json, secrets, sqlite3, ssl, subprocess, tempfile, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError


def run():
    db = sqlite3.connect(':memory:', check_same_thread=False)
    db.executescript('''CREATE TABLE staff(id TEXT PRIMARY KEY, hash TEXT NOT NULL, enabled INTEGER, epoch INTEGER, denied TEXT);
    CREATE TABLE sessions(digest TEXT PRIMARY KEY, staff TEXT, epoch INTEGER, expires REAL);
    CREATE TABLE threads(id TEXT PRIMARY KEY, staff TEXT, uid TEXT);
    CREATE TABLE messages(id INTEGER PRIMARY KEY, thread TEXT, body TEXT);
    CREATE TABLE receipts(staff TEXT, op TEXT, thread TEXT, digest TEXT, PRIMARY KEY(staff,op));
    CREATE TABLE rate(kind TEXT, k TEXT, bucket INTEGER, n INTEGER, PRIMARY KEY(kind,k,bucket));
    CREATE TABLE audit(action TEXT, staff TEXT, ip TEXT, at REAL);''')
    lock = threading.RLock()
    ph = PasswordHasher(time_cost=3, memory_cost=65536, parallelism=1)
    dummy = ph.hash(secrets.token_urlsafe(32))
    admin_key = secrets.token_urlsafe(32)  # synthetic local admin assertion, NOT real MFA
    digest = lambda x: hashlib.sha256(x.encode()).hexdigest()
    ip = '127.0.0.1'
    def reserve(account, addr):
        bucket = 1  # fixed synthetic window; rollover tested separately in V0.2.4
        db.execute('DELETE FROM rate WHERE bucket<>?', (bucket,))
        keys = [('account',account,5),('ip',addr,10),('global','all',100)]
        for kind,key,limit in keys:
            row = db.execute('SELECT n FROM rate WHERE kind=? AND k=? AND bucket=?',(kind,key,bucket)).fetchone()
            if row and row[0]>=limit: return False
        for kind,key,_ in keys:
            db.execute('INSERT INTO rate VALUES(?,?,?,1) ON CONFLICT(kind,k,bucket) DO UPDATE SET n=n+1',(kind,key,bucket))
        return True
    def audit(action, staff, addr):
        db.execute('INSERT INTO audit VALUES(?,?,?,?)',(action,staff,addr,time.time()))
    def dispatch(route,b,headers,addr):
        if addr != ip: return 403, {}, None
        if route.startswith('/admin/'):
            if not secrets.compare_digest(headers.get('X-Fixture-Admin',''),admin_key): return 403,{},None
            staff=b.get('account')
            if staff not in ('staff-a','staff-b'): return 400,{},None
            if route=='/admin/create':
                if db.execute('SELECT 1 FROM staff WHERE id=?',(staff,)).fetchone(): return 409,{},None
                db.execute('INSERT INTO staff VALUES(?,?,1,1,NULL)',(staff,ph.hash(b['password'])))
                db.execute('INSERT INTO threads VALUES(?,?,?)',('thread-'+staff[-1],staff,'000'+str(1 if staff=='staff-a' else 2)))
            elif route=='/admin/reset': db.execute('UPDATE staff SET hash=?,epoch=epoch+1 WHERE id=?',(ph.hash(b['password']),staff))
            elif route=='/admin/disable': db.execute('UPDATE staff SET enabled=0,epoch=epoch+1 WHERE id=?',(staff,))
            elif route=='/admin/enable': db.execute('UPDATE staff SET enabled=1,epoch=epoch+1 WHERE id=?',(staff,))
            elif route=='/admin/ip':
                denied=b.get('deny')
                if denied is not None: denied=str(ipaddress.ip_network(denied,strict=True))
                db.execute('UPDATE staff SET denied=?,epoch=epoch+1 WHERE id=?',(denied,staff))
            else: return 404,{},None
            audit(route,staff,addr); return 200,{'ok':True},None
        if route=='/login':
            if set(b)!={'account','password'} or not isinstance(b['account'],str) or not isinstance(b['password'],str) or len(b['account'])>32 or len(b['password'])>256: return 400,{},None
            account=b['account']; row=db.execute('SELECT hash,enabled,epoch,denied FROM staff WHERE id=?',(account,)).fetchone()
            if not reserve(account,addr): return 429,{},None
            try: valid=ph.verify(row[0] if row else dummy,b['password'])
            except VerifyMismatchError: valid=False
            if not valid or not row or not row[1] or (row[3] and ipaddress.ip_address(addr) in ipaddress.ip_network(row[3])):
                audit('denied',account if row else None,addr); return 403,{},None
            token=secrets.token_urlsafe(32)
            db.execute('INSERT INTO sessions VALUES(?,?,?,?)',(digest(token),account,row[2],time.time()+3600))
            audit('allowed',account,addr); return 200,{'ok':True},'__Host-mmh_staff='+token+'; Path=/; Secure; HttpOnly; SameSite=Strict'
        if route not in ('/list','/reply','/logout'): return 404,{},None
        raw=headers.get('Cookie',''); token=raw.removeprefix('__Host-mmh_staff=') if raw.startswith('__Host-mmh_staff=') else ''
        s=db.execute('SELECT s.staff,g.enabled,g.epoch,g.denied FROM sessions s JOIN staff g ON g.id=s.staff WHERE s.digest=? AND s.epoch=g.epoch AND s.expires>?',(digest(token),time.time())).fetchone()
        if not s or not s[1] or (s[3] and ipaddress.ip_address(addr) in ipaddress.ip_network(s[3])): return 403,{},None
        if route=='/logout':
            db.execute('DELETE FROM sessions WHERE digest=?',(digest(token),)); return 200,{'ok':True},'__Host-mmh_staff=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0'
        if route=='/list': return 200,{'threads':[{'id':r[0],'uid':r[1]} for r in db.execute('SELECT id,uid FROM threads WHERE staff=?',(s[0],))]},None
        thread,op,body=b.get('thread'),b.get('op'),b.get('text')
        if not all(isinstance(x,str) and x.strip() for x in (thread,op,body)) or len(body)>2000 or len(op)>64: return 400,{},None
        if not db.execute('SELECT 1 FROM threads WHERE id=? AND staff=?',(thread,s[0])).fetchone(): return 403,{},None
        old=db.execute('SELECT thread,digest FROM receipts WHERE staff=? AND op=?',(s[0],op)).fetchone()
        if old: return (200,{'replayed':True},None) if old==(thread,digest(body)) else (409,{},None)
        db.execute('INSERT INTO messages(thread,body) VALUES(?,?)',(thread,body)); db.execute('INSERT INTO receipts VALUES(?,?,?,?)',(s[0],op,thread,digest(body)))
        return 200,{'replayed':False},None
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*args): pass
        def do_POST(self):
            status,body,cookie=403,{},None
            if self.headers.get('Origin')==origin and self.headers.get('Content-Type')=='application/json':
                try:
                    size=int(self.headers.get('Content-Length','0'))
                    if not 0<size<=8192: raise ValueError()
                    b=json.loads(self.rfile.read(size)); assert isinstance(b,dict)
                    with lock,db: status,body,cookie=dispatch(self.path,b,self.headers,self.client_address[0])
                except Exception: status,body,cookie=400,{},None
            payload=json.dumps(body).encode(); self.send_response(status); self.send_header('Content-Type','application/json'); self.send_header('Cache-Control','no-store')
            if cookie: self.send_header('Set-Cookie',cookie)
            self.send_header('Content-Length',str(len(payload))); self.end_headers(); self.wfile.write(payload)
    results={}
    def check(name,condition):
        results[name]=bool(condition)
        if not condition: raise AssertionError(name)
    with tempfile.TemporaryDirectory() as tmp:
        cert,key=Path(tmp)/'cert.pem',Path(tmp)/'key.pem'
        subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1','-keyout',str(key),'-out',str(cert)],check=True,capture_output=True)
        server=ThreadingHTTPServer((ip,0),Handler); origin='https://'+ip+':'+str(server.server_port)
        tls=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); tls.load_cert_chain(cert,key); server.socket=tls.wrap_socket(server.socket,server_side=True)
        worker=threading.Thread(target=server.serve_forever,daemon=True); worker.start()
        client_tls=ssl.create_default_context(cafile=str(cert))
        def call(route,b=None,cookie=None,admin=False,extra=None):
            headers={'Origin':origin,'Content-Type':'application/json'}
            if cookie: headers['Cookie']=cookie
            if admin: headers['X-Fixture-Admin']=admin_key
            headers.update(extra or {}); c=http.client.HTTPSConnection(ip,server.server_port,context=client_tls,timeout=5)
            try:
                c.request('POST',route,json.dumps(b or {}),headers); r=c.getresponse(); return r.status,json.loads(r.read()),r.getheader('Set-Cookie')
            finally: c.close()
        def login(account,password): return call('/login',{'account':account,'password':password})
        def cookie(r): return r[2].split(';')[0]
        a,b='fixture-password-a','fixture-password-b'; new='fixture-password-new'
        try:
            check('staff cannot create',call('/admin/create',{'account':'staff-a','password':a})[0]==403)
            check('admin creates A',call('/admin/create',{'account':'staff-a','password':a},admin=True)[0]==200)
            check('admin creates B',call('/admin/create',{'account':'staff-b','password':b},admin=True)[0]==200)
            check('duplicate denied',call('/admin/create',{'account':'staff-a','password':a},admin=True)[0]==409)
            check('real Argon2id hash stored',db.execute('SELECT hash FROM staff WHERE id=?',('staff-a',)).fetchone()[0].startswith('$argon2id$'))
            check('wrong password rejected',login('staff-a','wrong')[0]==403)
            aa,bb=login('staff-a',a),login('staff-b',b)
            check('two logins over TLS',aa[0]==bb[0]==200)
            ca,cb=cookie(aa),cookie(bb)
            check('secure cookie',all(x in aa[2] for x in ('Secure','HttpOnly','SameSite=Strict')))
            check('only digest stored',db.execute('SELECT 1 FROM sessions WHERE digest=?',(digest(ca.split('=',1)[1]),)).fetchone() is not None)
            check('A only A',call('/list',cookie=ca)[1]=={'threads':[{'id':'thread-a','uid':'0001'}]})
            check('B only B',call('/list',cookie=cb)[1]=={'threads':[{'id':'thread-b','uid':'0002'}]})
            check('cross thread blocked',call('/reply',{'thread':'thread-b','op':'x','text':'fixture'},ca)[0]==403)
            msg={'thread':'thread-a','op':'one','text':'fixture reply'}
            check('reply saved locally',call('/reply',msg,ca)[1]=={'replayed':False})
            check('duplicate replay',call('/reply',msg,ca)[1]=={'replayed':True})
            check('changed payload denied',call('/reply',{**msg,'text':'different'},ca)[0]==409)
            check('one message row',db.execute('SELECT count(*) FROM messages').fetchone()[0]==1)
            concurrent=[]; barrier=threading.Barrier(2)
            def concurrent_reply():
                barrier.wait(); concurrent.append(call('/reply',{**msg,'op':'two'},ca))
            pair=[threading.Thread(target=concurrent_reply) for _ in range(2)]
            for t in pair: t.start()
            for t in pair: t.join()
            check('parallel HTTPS duplicate serialized',len(concurrent)==2 and all(r[0]==200 for r in concurrent) and sorted(r[1]['replayed'] for r in concurrent)==[False,True])
            check('parallel request stored once',db.execute('SELECT count(*) FROM messages').fetchone()[0]==2)
            check('self reset absent',call('/reset',{'password':new},ca)[0]==404)
            check('admin reset denied to staff',call('/admin/reset',{'account':'staff-a','password':new},ca)[0]==403)
            check('foreign origin denied',call('/list',cookie=ca,extra={'Origin':'https://example.invalid'})[0]==403)
            check('admin IP block',call('/admin/ip',{'account':'staff-a','deny':'127.0.0.1/32'},admin=True)[0]==200)
            check('old session denied',call('/list',cookie=ca)[0]==403)
            check('forwarded header ignored',call('/login',{'account':'staff-a','password':a},extra={'X-Forwarded-For':'192.0.2.1'})[0]==403)
            check('B unaffected',call('/list',cookie=cb)[0]==200)
            check('admin unblocks',call('/admin/ip',{'account':'staff-a','deny':None},admin=True)[0]==200)
            check('old session stays revoked',call('/list',cookie=ca)[0]==403)
            check('admin reset',call('/admin/reset',{'account':'staff-a','password':new},admin=True)[0]==200)
            check('old password denied',login('staff-a',a)[0]==403)
            fresh=login('staff-a',new); check('new password works',fresh[0]==200); cf=cookie(fresh)
            check('account rate cap',login('staff-a',new)[0]==429)
            check('admin disables',call('/admin/disable',{'account':'staff-a'},admin=True)[0]==200)
            check('disable revokes',call('/list',cookie=cf)[0]==403)
            check('admin enables',call('/admin/enable',{'account':'staff-a'},admin=True)[0]==200)
            check('enable does not restore session',call('/list',cookie=cf)[0]==403)
            check('logout clears cookie', 'Max-Age=0' in call('/logout',cookie=cb)[2])
            check('logout revokes',call('/list',cookie=cb)[0]==403)
            check('IP stored from socket',db.execute('SELECT count(*) FROM audit WHERE ip<>?',(ip,)).fetchone()[0]==0)
            check('audit no password',new not in str(db.execute('SELECT * FROM audit').fetchall()))
        finally: server.shutdown(); server.server_close(); worker.join(); db.close()
    print(json.dumps({'passed':sum(results.values()),'total':len(results),'checks':results},ensure_ascii=False))

if __name__=='__main__': run()

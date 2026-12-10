"""MMHVAULT V0.12 isolated LOCAL demo. Never deploy this fixture or use real data.
Run only in an isolated test runtime: synthetic identity picker is NOT authentication.
"""
import hashlib, json, secrets, sqlite3, threading, time, re
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from contextlib import contextmanager
from urllib.parse import urlsplit

HERE=Path(__file__).resolve().parent
IDENTITIES={'member-a':'member','member-b':'member','agent':'agent','lead':'lead'}
SCHEMA='''
CREATE TABLE IF NOT EXISTS conversations(id TEXT PRIMARY KEY, member TEXT NOT NULL, topic TEXT NOT NULL, owner TEXT, state TEXT NOT NULL CHECK(state IN ('open','human','resolved','closed')), rev INTEGER NOT NULL DEFAULT 1, CHECK((state='open' AND owner IS NULL) OR (state<>'open' AND owner IS NOT NULL)));
CREATE TABLE IF NOT EXISTS messages(seq INTEGER PRIMARY KEY AUTOINCREMENT, cid TEXT NOT NULL REFERENCES conversations(id), actor TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('member','staff','note')), body TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS receipts(actor TEXT NOT NULL, key TEXT NOT NULL, digest TEXT NOT NULL, result TEXT NOT NULL, PRIMARY KEY(actor,key));
CREATE TABLE IF NOT EXISTS audit(seq INTEGER PRIMARY KEY AUTOINCREMENT, actor TEXT NOT NULL, cid TEXT NOT NULL REFERENCES conversations(id), action TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS seen(actor TEXT NOT NULL, cid TEXT NOT NULL REFERENCES conversations(id), seq INTEGER NOT NULL, PRIMARY KEY(actor,cid));
CREATE TABLE IF NOT EXISTS presence(actor TEXT PRIMARY KEY, state TEXT NOT NULL CHECK(state IN ('online','busy','offline')));
INSERT OR IGNORE INTO presence VALUES('agent','online'),('lead','online');
'''
class Rejection(Exception):
    def __init__(self,code,status=400): self.code=code; self.status=status

def require(v,code='invalid',status=400):
    if not v: raise Rejection(code,status)

def opaque(prefix): return prefix+secrets.token_hex(16)
def bodytext(v,limit):
    require(isinstance(v,str) and 0<len(v.strip())<=limit and '\x00' not in v)
    return v.strip()

def shape(p, keys): require(type(p) is dict and set(p)==set(keys))

class Store:
    def __init__(self,path):
        self.path=str(path)
        with self.tx() as c: c.executescript(SCHEMA)
    @contextmanager
    def tx(self):
        c=sqlite3.connect(self.path,timeout=3,isolation_level=None);c.row_factory=sqlite3.Row
        c.execute('PRAGMA foreign_keys=ON');c.execute('BEGIN IMMEDIATE')
        try: yield c; c.commit()
        except BaseException: c.rollback();raise
        finally:c.close()
    def visible(self,c,a,cid=None):
        role=IDENTITIES[a]; cond={'member':'member=?','agent':'(owner=? OR owner IS NULL)','lead':'1=1'}[role];args=[] if role=='lead' else [a]
        if cid is not None: cond+=' AND id=?';args.append(cid)
        return c.execute('SELECT * FROM conversations WHERE '+cond+' ORDER BY id',args).fetchall()
    def get(self,c,a,cid):
        rows=self.visible(c,a,cid);require(len(rows)==1,'not-found',404);return rows[0]
    def unread(self,c,a,cid):
        role=IDENTITIES[a]; kind='staff' if role=='member' else 'member'
        return c.execute('SELECT count(*) FROM messages WHERE cid=? AND kind=? AND seq>coalesce((SELECT seq FROM seen WHERE actor=? AND cid=?),0)',(cid,kind,a,cid)).fetchone()[0]
    def summary(self,c,a,row):
        d={k:row[k] for k in ('id','topic','state','rev')};d['unread']=self.unread(c,a,row['id']);d['support']='human' if row['owner'] else 'waiting'
        if IDENTITIES[a]!='member':d.update(member=row['member'],owner=row['owner'])
        return d
    def read(self,a,route,p):
        with self.tx() as c:
            if route=='list':
                shape(p,());return {'cases':[self.summary(c,a,z) for z in self.visible(c,a)]}
            if route=='detail':
                shape(p,('id',));require(isinstance(p['id'],str));z=self.get(c,a,p['id']);d=self.summary(c,a,z)
                rows=c.execute('SELECT seq,kind,body FROM messages WHERE cid=? '+("AND kind<>'note'" if IDENTITIES[a]=='member' else '')+' ORDER BY seq LIMIT 500',(z['id'],)).fetchall()
                d['messages']=[dict(x) for x in rows];d['lastSeq']=rows[-1]['seq'] if rows else 0;return d
            if route=='agents':
                shape(p,());require(IDENTITIES[a]!='member','denied',403);return {'agents':[dict(x) for x in c.execute('SELECT * FROM presence ORDER BY actor')]}
            if route=='audit':
                shape(p,());require(IDENTITIES[a]=='lead','denied',403);return {'events':[dict(x) for x in c.execute('SELECT * FROM audit ORDER BY seq DESC LIMIT 100')]}
            raise Rejection('invalid')
    def write(self,a,route,p):
        keys={'create':('key','topic','body'),'send':('key','id','rev','body'),'note':('key','id','rev','body'),'assign':('key','id','rev','target'),'take':('key','id','rev'),'resolve':('key','id','rev'),'close':('key','id','rev'),'seen':('key','id','seq'),'presence':('key','target','state')}
        require(route in keys);shape(p,keys[route]);key=p['key'];require(isinstance(key,str) and re.fullmatch(r'req-[a-f0-9]{32}',key) is not None)
        binding=hashlib.sha256(json.dumps([route,p],sort_keys=True,ensure_ascii=False,separators=(',',':')).encode()).hexdigest();role=IDENTITIES[a]
        with self.tx() as c:
            old=c.execute('SELECT digest,result FROM receipts WHERE actor=? AND key=?',(a,key)).fetchone()
            if old:
                require(old['digest']==binding,'receipt-conflict',409)
                result=json.loads(old['result'])
                # Do not replay a case receipt after authorization has been lost.
                if 'id' in result:self.get(c,a,result['id'])
                return dict(result,replayed=True)
            cid=None
            if route=='create':
                require(role=='member','denied',403);topic=bodytext(p['topic'],80);body=bodytext(p['body'],1500);cid=opaque('cs-')
                c.execute('INSERT INTO conversations VALUES(?,?,?,NULL,\'open\',1)',(cid,a,topic));c.execute('INSERT INTO messages(cid,actor,kind,body) VALUES(?,?,\'member\',?)',(cid,a,body));result={'id':cid,'rev':1}
            elif route=='presence':
                require(role in ('lead','agent') and (role=='lead' or p['target']==a),'denied',403);require(p['target'] in ('agent','lead') and p['state'] in ('online','busy','offline'));c.execute('UPDATE presence SET state=? WHERE actor=?',(p['state'],p['target']));result={'state':p['state']}
            else:
                require(isinstance(p['id'],str));z=self.get(c,a,p['id']);cid=z['id']
                if route=='seen':
                    require(type(p['seq']) is int and p['seq']>=0);maxseq=c.execute('SELECT coalesce(max(seq),0) FROM messages WHERE cid=? AND kind<>\'note\'',(cid,)).fetchone()[0];require(p['seq']<=maxseq)
                    c.execute('INSERT INTO seen VALUES(?,?,?) ON CONFLICT(actor,cid) DO UPDATE SET seq=max(seen.seq,excluded.seq)',(a,cid,p['seq']));result={'id':cid,'rev':z['rev']}
                else:
                    require(type(p['rev']) is int and p['rev']==z['rev'],'revision-conflict',409)
                    if route=='send' or route=='note':
                        require(z['state'] in ('open','human'),'closed',409);body=bodytext(p['body'],1500)
                        if role=='member':require(route=='send','denied',403);kind='member'
                        else:require(z['owner']==a and z['state']=='human','denied',403);kind='note' if route=='note' else 'staff'
                        require(c.execute('SELECT count(*) FROM messages WHERE cid=?',(cid,)).fetchone()[0]<500,'conversation-full',409)
                        c.execute('INSERT INTO messages(cid,actor,kind,body) VALUES(?,?,?,?)',(cid,a,kind,body))
                    elif route in ('assign','take'):
                        require(role!='member','denied',403);target=a if route=='take' else p['target'];require(target in ('agent','lead'));require(z['state'] in ('open','human'),'closed',409)
                        require((route=='take' and z['owner'] is None) or (route=='assign' and role=='lead'),'denied',403)
                        require(c.execute('SELECT state FROM presence WHERE actor=?',(target,)).fetchone()[0]!='offline','offline',409);c.execute("UPDATE conversations SET owner=?,state='human' WHERE id=?",(target,cid))
                    elif route=='resolve':
                        require(role!='member' and z['owner']==a and z['state']=='human','denied',403);c.execute("UPDATE conversations SET state='resolved' WHERE id=?",(cid,))
                    elif route=='close':
                        require(role=='lead' and z['state']=='resolved','denied',403);c.execute("UPDATE conversations SET state='closed' WHERE id=?",(cid,))
                    c.execute('UPDATE conversations SET rev=rev+1 WHERE id=?',(cid,));result={'id':cid,'rev':z['rev']+1}
            if cid and route!='seen':c.execute('INSERT INTO audit(actor,cid,action) VALUES(?,?,?)',(a,cid,route))
            c.execute('INSERT INTO receipts VALUES(?,?,?,?)',(a,key,binding,json.dumps(result)));return dict(result,replayed=False)

class LocalDemo(ThreadingHTTPServer):
    daemon_threads=True
    def __init__(self,path):
        self.store=Store(path);self.sessions={};self.guard=threading.RLock();super().__init__(('127.0.0.1',0),Handler)
    @property
    def origin(self):return 'http://127.0.0.1:'+str(self.server_port)

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def response(self,status,obj,cookie=None):
        data=json.dumps(obj,ensure_ascii=False).encode();self.send_response(status);self.send_header('Content-Type','application/json; charset=utf-8');self.send_header('Cache-Control','no-store');self.send_header('X-Content-Type-Options','nosniff');self.send_header('Content-Length',str(len(data)))
        if cookie:self.send_header('Set-Cookie',cookie)
        self.end_headers();self.wfile.write(data)
    def host_ok(self):require(self.headers.get('Host')==self.server.origin.split('//')[1],'denied',403)
    def do_GET(self):
        try:
            self.host_ok();url=urlsplit(self.path);require(not url.query and url.path in ('/','/support','/app-entry'),'not-found',404)
            data=(HERE/('app-entry.html' if url.path=='/app-entry' else 'support.html')).read_bytes();self.send_response(200);self.send_header('Content-Type','text/html; charset=utf-8');self.send_header('Content-Security-Policy',"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");self.send_header('Cache-Control','no-store');self.send_header('X-Content-Type-Options','nosniff');self.send_header('Content-Length',str(len(data)));self.end_headers();self.wfile.write(data)
        except Rejection as e:self.response(e.status,{'ok':False,'code':e.code})
    def do_POST(self):
        try:
            self.host_ok();require(self.headers.get('Origin')==self.server.origin and self.headers.get('X-MMH-Demo')=='1','denied',403);require(self.headers.get('Content-Type')=='application/json')
            length=int(self.headers.get('Content-Length','0'));require(0<length<=12000);p=json.loads(self.rfile.read(length));require(type(p) is dict);route=self.path.removeprefix('/api/');require(self.path=='/api/'+route and '/' not in route)
            token=next((s.strip()[5:] for s in self.headers.get('Cookie','').split(';') if s.strip().startswith('demo=')),None)
            # Serializes synthetic identity revocation against dispatch in this local process.
            with self.server.guard:
                if route=='login':
                    shape(p,('identity',));require(p['identity'] in IDENTITIES);self.server.sessions={k:v for k,v in self.server.sessions.items() if v[1]>time.monotonic()};require(token not in self.server.sessions,'sign-out-first',409);new=secrets.token_hex(32);self.server.sessions[new]=(p['identity'],time.monotonic()+1800);self.response(200,{'ok':True,'data':{'identity':p['identity'],'role':IDENTITIES[p['identity']]}},f'demo={new}; HttpOnly; SameSite=Strict; Path=/');return
                if route=='logout':
                    shape(p,());self.server.sessions.pop(token,None);self.response(200,{'ok':True},'demo=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');return
                session=self.server.sessions.get(token);require(session and session[1]>time.monotonic(),'denied',401);a=session[0]
                if route=='me':shape(p,());data={'identity':a,'role':IDENTITIES[a]}
                elif route in ('list','detail','agents','audit'):data=self.server.store.read(a,route,p)
                else:data=self.server.store.write(a,route,p)
                self.response(200,{'ok':True,'data':data})
        except Rejection as e:self.response(e.status,{'ok':False,'code':e.code})
        except (ValueError,TypeError,KeyError):self.response(400,{'ok':False,'code':'invalid'})
        except Exception:self.response(503,{'ok':False,'code':'unavailable'})

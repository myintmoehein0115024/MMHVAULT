"""V0.5.5 offline synthetic integration fixture; never deploy."""
import hashlib, hmac, secrets, sqlite3, tempfile, json
from pathlib import Path
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.twofactor.totp import TOTP
from cryptography.hazmat.primitives.twofactor import InvalidToken
from cryptography.hazmat.primitives import hashes

P='fixture-password-v055'; Q='fixture-replacement-v055'; T=59
SEED=b'12345678901234567890'
def digest(v): return hashlib.sha256(v.encode()).digest()
def kdf(p,s): return hashlib.scrypt(p.encode(),salt=s,n=131072,r=8,p=1,dklen=32,maxmem=192*1024*1024)
def run():
    checks=[]
    def check(name,ok):
        assert ok,name
        checks.append(name)
    with tempfile.TemporaryDirectory(prefix='mmh-v055-') as tmp:
        path=Path(tmp)/'fixture.db'; c=sqlite3.connect(path,isolation_level=None)
        c.executescript('''CREATE TABLE staff(id TEXT PRIMARY KEY,salt BLOB,hash BLOB,nonce BLOB,seed BLOB,epoch INTEGER,last_step INTEGER,enabled INTEGER);
        CREATE TABLE challenge(d BLOB PRIMARY KEY,staff TEXT,epoch INTEGER,expires INTEGER,used INTEGER DEFAULT 0);
        CREATE TABLE session(d BLOB PRIMARY KEY,staff TEXT,epoch INTEGER,expires INTEGER,revoked INTEGER DEFAULT 0);''')
        key=AESGCM.generate_key(bit_length=256); aes=AESGCM(key)
        def aad(id): return ('mmh-v055-fixture:'+id).encode()
        def insert(id,seed):
            salt=secrets.token_bytes(32); nonce=secrets.token_bytes(12)
            c.execute('INSERT INTO staff VALUES(?,?,?,?,?,1,-1,1)',(id,salt,kdf(P,salt),nonce,aes.encrypt(nonce,seed,aad(id))))
        insert('a',SEED); insert('b',b'09876543210987654321')
        def begin(id,p,now,mode='closed'):
            if mode!='synthetic-only': return None
            row=c.execute('SELECT salt,hash,epoch,enabled FROM staff WHERE id=?',(id,)).fetchone()
            if not row or not row[3] or not hmac.compare_digest(kdf(p,row[0]),row[1]): return None
            token=secrets.token_urlsafe(32)
            c.execute('INSERT INTO challenge(d,staff,epoch,expires) VALUES(?,?,?,?)',(digest(token),id,row[2],now+300))
            return token
        def finish(ch,code,now,inject=False,mode='synthetic-only'):
            if mode!='synthetic-only' or not ch or not isinstance(code,bytes) or len(code)!=6 or not code.isdigit(): return None
            c.execute('BEGIN IMMEDIATE')
            try:
                r=c.execute('SELECT q.staff,q.epoch,q.expires,q.used,s.epoch,s.last_step,s.enabled,s.nonce,s.seed FROM challenge q JOIN staff s ON s.id=q.staff WHERE q.d=?',(digest(ch),)).fetchone()
                if not r or r[2]<=now or r[3] or r[1]!=r[4] or not r[6] or r[5]>=now//30:
                    c.execute('ROLLBACK'); return None
                TOTP(aes.decrypt(r[7],r[8],aad(r[0])),6,hashes.SHA1(),30).verify(code,now)
                c.execute('UPDATE staff SET last_step=? WHERE id=?',(now//30,r[0])); c.execute('UPDATE challenge SET used=1 WHERE d=?',(digest(ch),))
                if inject: raise RuntimeError('synthetic failure')
                token=secrets.token_urlsafe(32)
                c.execute('INSERT INTO session(d,staff,epoch,expires) VALUES(?,?,?,?)',(digest(token),r[0],r[1],now+3600))
                c.execute('COMMIT'); return token
            except (InvalidTag,InvalidToken,RuntimeError):
                c.execute('ROLLBACK'); return None
            except BaseException:
                c.execute('ROLLBACK'); raise
        def active(token,now):
            return bool(c.execute('SELECT 1 FROM session q JOIN staff s ON s.id=q.staff WHERE q.d=? AND q.revoked=0 AND q.expires>? AND q.epoch=s.epoch AND s.enabled=1',(digest(token),now)).fetchone())
        def reset(id,p,admin):
            if admin!='synthetic-aal2': return False
            salt=secrets.token_bytes(32); value=kdf(p,salt)
            c.execute('BEGIN IMMEDIATE')
            try:
                c.execute('UPDATE staff SET salt=?,hash=?,epoch=epoch+1 WHERE id=?',(salt,value,id)); c.execute('UPDATE challenge SET used=1 WHERE staff=?',(id,)); c.execute('UPDATE session SET revoked=1 WHERE staff=?',(id,)); c.execute('COMMIT'); return True
            except BaseException: c.execute('ROLLBACK'); raise
        def start(id,p=P,now=T): return begin(id,p,now,'synthetic-only')
        def code(seed,now): return TOTP(seed,6,hashes.SHA1(),30).generate(now)
        otp=code(SEED,T)
        check('closed default',begin('a',P,T) is None)
        check('production closed',begin('a',P,T,'production') is None)
        check('wrong password',start('a','wrong') is None)
        ch=start('a'); check('password only challenge',bool(ch) and c.execute('SELECT count(*) FROM session').fetchone()[0]==0)
        check('wrong MFA denied',finish(ch,b'000000',T) is None)
        check('injected failure rolled back',finish(ch,otp,T,True) is None and c.execute('SELECT last_step FROM staff WHERE id="a"').fetchone()[0]==-1 and c.execute('SELECT used FROM challenge WHERE d=?',(digest(ch),)).fetchone()[0]==0)
        token=finish(ch,otp,T); check('actual two stage admission',bool(token) and active(token,T))
        check('challenge replay',finish(ch,otp,T) is None)
        check('cross challenge step replay',finish(start('a'),otp,T) is None)
        b=finish(start('b'),code(b'09876543210987654321',T),T); check('other factor admitted',bool(b) and active(b,T))
        check('expired challenge',finish(start('a'),code(SEED,T+301),T+301) is None)
        nonce,ct=c.execute('SELECT nonce,seed FROM staff WHERE id="a"').fetchone()
        check('encrypted seed stored',ct!=SEED and aes.decrypt(nonce,ct,aad('a'))==SEED)
        try: aes.decrypt(nonce,ct,aad('b')); swapped=False
        except InvalidTag: swapped=True
        check('cross identity ciphertext rejected',swapped)
        try: aes.decrypt(nonce,ct[:-1]+bytes([ct[-1]^1]),aad('a')); tampered=False
        except InvalidTag: tampered=True
        check('tampered ciphertext rejected',tampered)
        pending=start('a',now=90)
        check('non-admin reset denied',not reset('a',Q,'synthetic-aal1') and active(token,T))
        check('synthetic admin reset',reset('a',Q,'synthetic-aal2'))
        check('old session revoked',not active(token,T))
        check('old challenge revoked',finish(pending,code(SEED,90),90) is None)
        check('old password rejected',start('a') is None)
        check('same step preserved on reset',finish(start('a',Q),otp,T) is None)
        new=finish(start('a',Q,90),code(SEED,90),90); check('new password and new step admitted',bool(new) and active(new,90))
        check('other staff unaffected',active(b,90))
        check('session expiry',not active(new,3690))
        c.close(); raw=path.read_bytes()
        check('no raw key seed passwords or session tokens in fixture file',all(v not in raw for v in [key,SEED,P.encode(),Q.encode(),token.encode(),new.encode()]))
    check('temporary database removed',not path.exists())
    print(json.dumps({'passed':len(checks),'checks':checks,'sqlite':sqlite3.sqlite_version}))
if __name__=='__main__': run()

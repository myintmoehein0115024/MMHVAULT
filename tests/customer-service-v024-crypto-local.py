from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from argon2.low_level import Type
import secrets,hashlib,hmac,time
p=PasswordHasher(time_cost=3,memory_cost=65536,parallelism=1,hash_len=32,salt_len=16,type=Type.ID)
checks={}
start=time.monotonic(); password='synthetic-fixture-only-not-a-real-password'; a=p.hash(password); b=p.hash(password);checks['argon2id_format']=a.startswith('$argon2id$'); checks['unique_salts']=a!=b;checks['correct_password']=p.verify(a,password)
try:p.verify(a,'incorrect-fixture');checks['wrong_password_rejected']=False
except VerifyMismatchError:checks['wrong_password_rejected']=True
checks['current_parameters']=not p.check_needs_rehash(a); token=secrets.token_urlsafe(32); token2=secrets.token_urlsafe(32); digest=lambda x:hashlib.sha256(x.encode()).digest();checks['random_session_distinct']=token!=token2;checks['digest_match']=hmac.compare_digest(digest(token),digest(token));checks['different_token_rejected']=not hmac.compare_digest(digest(token),digest(token2));checks['no_plaintext_in_hash']=password not in a
print({'checks':checks,'passed':sum(checks.values()),'total':len(checks),'elapsed_ms':round((time.monotonic()-start)*1000)});assert all(checks.values())

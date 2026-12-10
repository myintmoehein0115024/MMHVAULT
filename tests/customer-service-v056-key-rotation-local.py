"""Offline synthetic AES-GCM key rotation acceptance; not a deployable service."""
import json
import secrets
import sqlite3
import tempfile
from pathlib import Path
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM


def run():
    checks = []
    def check(name, condition):
        assert condition, name
        checks.append(name)
    keys = {1: AESGCM.generate_key(bit_length=256), 2: AESGCM.generate_key(bit_length=256)}
    original_keys = tuple(keys.values())
    seeds = {'a': b'public-fixture-factor-a', 'b': b'public-fixture-factor-b'}
    def aad(staff, factor, version):
        return f'cs-v056|{staff}|{factor}|{version}'.encode('ascii')
    def seal(staff, factor, version, seed):
        nonce = secrets.token_bytes(12)
        return nonce, AESGCM(keys[version]).encrypt(nonce, seed, aad(staff, factor, version))
    def open_row(row):
        staff, factor, version, nonce, ciphertext, step = row
        return AESGCM(keys[version]).decrypt(nonce, ciphertext, aad(staff, factor, version))
    def rejected(row):
        try:
            open_row(row)
            return False
        except (InvalidTag, KeyError):
            return True
    with tempfile.TemporaryDirectory(prefix='cs-v056-') as tmp:
        path = Path(tmp) / 'rotation.sqlite'
        c = sqlite3.connect(path, isolation_level=None)
        try:
            c.execute('CREATE TABLE factors(staff TEXT PRIMARY KEY,factor INTEGER NOT NULL,key_version INTEGER NOT NULL,nonce BLOB NOT NULL,ciphertext BLOB NOT NULL,last_step INTEGER NOT NULL)')
            for staff, seed in seeds.items():
                nonce, ciphertext = seal(staff, 1, 1, seed)
                c.execute('INSERT INTO factors VALUES(?,?,?,?,?,?)', (staff, 1, 1, nonce, ciphertext, 42))
            def snapshot():
                return c.execute('SELECT * FROM factors ORDER BY staff').fetchall()
            def rotate(expected, target, fail=False, mode='closed'):
                if mode != 'synthetic-only' or target <= expected or target not in keys or expected not in keys:
                    return False
                c.execute('BEGIN IMMEDIATE')
                try:
                    rows = snapshot()
                    if not rows or any(row[2] != expected for row in rows):
                        c.execute('ROLLBACK')
                        return False
                    for i, row in enumerate(rows):
                        staff, factor, version, nonce, ciphertext, step = row
                        new_nonce, new_ciphertext = seal(staff, factor, target, open_row(row))
                        result = c.execute('UPDATE factors SET key_version=?,nonce=?,ciphertext=? WHERE staff=? AND factor=? AND key_version=? AND last_step=?', (target, new_nonce, new_ciphertext, staff, factor, expected, step))
                        if result.rowcount != 1 or (fail and i == 0):
                            raise RuntimeError('fixture failure')
                    c.execute('COMMIT')
                    return True
                except (InvalidTag, KeyError, RuntimeError):
                    c.execute('ROLLBACK')
                    return False
                except BaseException:
                    c.execute('ROLLBACK')
                    raise
            old = snapshot()
            check('initial encrypted records decrypt', all(open_row(r) == seeds[r[0]] for r in old))
            check('unique nonce sample', old[0][3] != old[1][3])
            check('staff substitution denied', rejected(('b', *old[0][1:])))
            check('factor revision substitution denied', rejected((old[0][0], 2, *old[0][2:])))
            check('key version substitution denied', rejected((*old[0][:2], 2, *old[0][3:])))
            check('tampered ciphertext denied', rejected((*old[0][:4], old[0][4][:-1] + bytes([old[0][4][-1] ^ 1]), old[0][5])))
            check('default closed', not rotate(1, 2))
            check('production mode closed', not rotate(1, 2, mode='production'))
            check('unknown target key denied', not rotate(1, 3, mode='synthetic-only'))
            check('injected rotation failure denied', not rotate(1, 2, fail=True, mode='synthetic-only'))
            check('all rows rolled back unchanged', snapshot() == old)
            check('actual rotation committed', rotate(1, 2, mode='synthetic-only'))
            new = snapshot()
            check('all records use new key', all(r[2] == 2 for r in new))
            check('factor identity and revision preserved', all(a[:2] == b[:2] for a, b in zip(old, new)))
            check('last accepted steps preserved', all(a[5] == b[5] == 42 for a, b in zip(old, new)))
            check('new nonce and ciphertext', all(a[3] != b[3] and a[4] != b[4] for a, b in zip(old, new)))
            check('new ciphertext decrypts', all(open_row(r) == seeds[r[0]] for r in new))
            check('stale rotation rejected', not rotate(1, 2, mode='synthetic-only') and snapshot() == new)
            check('downgrade rejected', not rotate(2, 1, mode='synthetic-only') and snapshot() == new)
            del keys[1]
            check('retired key unavailable in active registry', all(rejected(r) for r in old))
            check('current records survive key retirement', all(open_row(r) == seeds[r[0]] for r in new))
        finally:
            c.close()
        check('no raw fixture seeds or keys in database bytes', all(v not in path.read_bytes() for v in (*original_keys, *seeds.values())))
    check('temporary database removed', not path.exists())
    print(json.dumps({'passed': len(checks), 'checks': checks, 'sqlite': sqlite3.sqlite_version}))


if __name__ == '__main__':
    run()

#!/usr/bin/env python3
"""Generate public DB-IP Country Lite lookup data. No dependencies."""
import csv,gzip,hashlib,ipaddress,io,struct,sys,pathlib
SOURCE_SHA256='e6737dffa9fa0b5586ae25ccfebfd8fcc3d81bcc85e842735d414495a1c50fa0'
SOURCE_SHA1='54e57bdfda449e0be2dc91c3331e1a6aa6f5d7ac'
source=pathlib.Path(sys.argv[1])
raw=gzip.decompress(source.read_bytes())
assert hashlib.sha256(raw).hexdigest()==SOURCE_SHA256
assert hashlib.sha1(raw).hexdigest()==SOURCE_SHA1
ranges={4:[],6:[]}; end={4:-1,6:-1}
for a,b,c in csv.reader(io.StringIO(raw.decode('ascii'))):
    x,y=ipaddress.ip_address(a),ipaddress.ip_address(b)
    v=x.version
    assert v==y.version and int(x)==end[v]+1 and int(y)>=int(x)
    assert len(c)==2 and c.isascii() and c.isupper()
    end[v]=int(y)
    # R87 treats unknown and non-ISO codes as unavailable at presentation.
    if not ranges[v] or ranges[v][-1][1]!=c:
        ranges[v].append((int(x),c))
assert end=={4:2**32-1,6:2**128-1}
assert sum(len(v) for v in ranges.values())<=711243
codes=sorted({c for arr in ranges.values() for _,c in arr})
assert len(codes)<256
idx={c:i for i,c in enumerate(codes)}
data=bytearray(b'MMHG1'+struct.pack('>BII',len(codes),len(ranges[4]),len(ranges[6])))
data.extend(''.join(codes).encode('ascii'))
for v,width in [(4,4),(6,16)]:
    for x,c in ranges[v]:
        data.extend(x.to_bytes(width,'big'));data.append(idx[c])
compressed=gzip.compress(data,compresslevel=9,mtime=0)
out=pathlib.Path(sys.argv[2])
out.write_bytes(compressed)
print('ranges',len(ranges[4]),len(ranges[6]),'codes',len(codes))
print('raw',len(data),hashlib.sha256(data).hexdigest())
print('gzip',len(compressed),hashlib.sha256(compressed).hexdigest())

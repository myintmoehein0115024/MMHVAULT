#!/usr/bin/env python3
"""R93 offline DB-IP City Lite pilot. No network, dependencies, or session data."""
import argparse
import csv
import gzip
import hashlib
import ipaddress
import json
import pathlib
import struct
import unicodedata
from collections import Counter

RELEASE = "2026-12"
PUBLISHER_MD5 = "2bfb788865910b9b14f1e9e3cbcd164f"
PUBLISHER_SHA1 = "34c215775b442c5e292d0fcf30444ba6aa3b9046"
PUBLISHER_RECORDS = 7_524_275
SCOPE = frozenset("BN KH ID LA MY MM PH SG TH TL VN".split())
MAX_GZIP = 4 * 1024 * 1024
MAX_RAW = 16 * 1024 * 1024
MAX_SOURCE = 768 * 1024 * 1024

def require(condition, label):
    if not condition:
        raise ValueError(label)

def clean_name(value):
    # Never rewrite provider values. Omit a row if city/state cannot be displayed safely.
    return (len(value) <= 160 and len(value.encode("utf-8")) <= 512
            and value == value.strip()
            and not any(unicodedata.category(c).startswith("C") for c in value))

def build(source, output):
    require(not output.exists(), "output exists; choose a fresh path")
    hashes = {name: hashlib.new(name) for name in ("md5", "sha1", "sha256")}
    # Hash the very same UTF-8 bytes passed to the CSV parser (no two-pass input race).
    size = 0
    def verified_lines(raw):
        nonlocal size
        for line in raw:
            size += len(line)
            require(size <= MAX_SOURCE, "source too large")
            for digest in hashes.values():
                digest.update(line)
            yield line.decode("utf-8")
    groups = {4: [], 6: []}
    last = {4: -1, 6: -1}
    codes = {}
    coverage = Counter()
    skipped = Counter()
    rows = 0
    with gzip.open(source, "rb") as raw:
        for fields in csv.reader(verified_lines(raw), strict=True):
            rows += 1
            require(len(fields) == 8, "unexpected columns")
            start, end, _, country, region, city, _, _ = fields
            if country not in SCOPE:
                continue
            a, b = ipaddress.ip_address(start), ipaddress.ip_address(end)
            v, lo, hi = a.version, int(a), int(b)
            require(v == b.version and lo > last[v] and lo <= hi, "invalid/overlapping pilot range")
            last[v] = hi
            if not city or city.casefold() in {"unknown", "n/a", "-", "not available"} or not clean_name(city) or not clean_name(region):
                skipped[country] += 1
                continue
            key = (country, region, city)
            idx = codes.setdefault(key, len(codes))
            group = groups[v]
            if group and group[-1][1] + 1 == lo and group[-1][2] == idx:
                group[-1] = (group[-1][0], hi, idx)
            else:
                group.append((lo, hi, idx))
            coverage[country] += 1
    source_hash = {k: v.hexdigest() for k, v in hashes.items()}
    require(source_hash["md5"] == PUBLISHER_MD5 and source_hash["sha1"] == PUBLISHER_SHA1,
            "publisher uncompressed digest mismatch")
    require(rows == PUBLISHER_RECORDS, "publisher record count mismatch")
    require(set(coverage) == SCOPE, "incomplete pilot scope")
    dictionary = json.dumps(list(codes), ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    data = bytearray(b"MMHC1" + struct.pack(">III", len(dictionary), len(groups[4]), len(groups[6])))
    data.extend(dictionary)
    for v, width in ((4, 4), (6, 16)):
        for lo, hi, idx in groups[v]:
            data.extend(lo.to_bytes(width, "big"))
            data.extend(hi.to_bytes(width, "big"))
            data.extend(struct.pack(">I", idx))
    require(len(data) <= MAX_RAW, "raw cap exceeded; no output generated")
    packed = gzip.compress(data, compresslevel=9, mtime=0)
    require(len(packed) <= MAX_GZIP, "compressed cap exceeded; no output generated")
    with output.open("xb") as dst:
        dst.write(packed)
    manifest = dict(release=RELEASE, scope=sorted(SCOPE), records=rows,
                    sourceSize=size, sourceDigest=source_hash, locations=len(codes),
                    approvedRows=dict(sorted(coverage.items())), omittedRows=dict(sorted(skipped.items())),
                    v4Ranges=len(groups[4]), v6Ranges=len(groups[6]), rawSize=len(data), compressedSize=len(packed),
                    rawSha256=hashlib.sha256(data).hexdigest(), compressedSha256=hashlib.sha256(packed).hexdigest())
    print(json.dumps(manifest, ensure_ascii=False, indent=2, sort_keys=True))
    return manifest

if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("source", type=pathlib.Path)
    p.add_argument("output", type=pathlib.Path)
    args = p.parse_args()
    build(args.source, args.output)

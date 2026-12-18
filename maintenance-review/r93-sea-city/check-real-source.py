#!/usr/bin/env python3
"""Produce independent boundary cases from the publisher CSV; public data only."""
import csv, gzip, ipaddress, json, sys
scope = {"BN","KH","ID","LA","MY","MM","PH","SG","TH","TL","VN"}
with gzip.open(sys.argv[1], "rt", encoding="utf-8", newline="") as f:
    for a,b,continent,cc,state,city,lat,lon in csv.reader(f):
        if cc not in scope: continue
        lo, hi = ipaddress.ip_address(a), ipaddress.ip_address(b)
        print(json.dumps([lo.version,format(int(lo),"x"),format(int(hi),"x"),cc,state,city],ensure_ascii=False,separators=(",",":")))

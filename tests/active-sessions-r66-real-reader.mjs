// R66 local acceptance harness. No HTTP route, account access or deployment.
// Run from a repository checkout. Default: verify uploaded public artifact only.
// --reader additionally requires the reviewed candidate mmdb-lib 3.0.3 to be
// available in the isolated test environment; does not install dependencies.
import { readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';

const expected=Object.freeze({
 release:'2026-12', source:'db-ip-country-lite',
 sha1:'4b021e5c70e810a04ef3eee0eafe85b4b232dd9c',
 md5:'7e1ded689363cdb717d68a6fa678accb',
 sha256:'83d74f5ddede7aa8a842e4025318f5428e06db969593a9210b92c80b17c09c1d',
 bytes:8412283, candidateReader:'3.0.3'
});
const [file,mode='--artifact-only']=process.argv.slice(2);
assert(file&&['--artifact-only','--reader'].includes(mode),'Usage: node tests/active-sessions-r66-real-reader.mjs <file.mmdb.gz> [--reader]');
const st=statSync(file);assert(st.isFile()&&st.size<=16*1024*1024,'Compressed input size');
const t0=performance.now();
const raw=gunzipSync(readFileSync(file),{maxOutputLength:48*1024*1024});
assert.equal(raw.length,expected.bytes);
for(const alg of ['sha1','md5','sha256'])assert.equal(createHash(alg).update(raw).digest('hex'),expected[alg],alg+' mismatch');
console.log(JSON.stringify({artifact:'verified',release:expected.release,bytes:raw.length,validationMs:performance.now()-t0}));
if(mode==='--reader'){
 const require=createRequire(import.meta.url);
 const pkg=require('mmdb-lib/package.json');
 assert.equal(pkg.version,expected.candidateReader,'Reader candidate version mismatch');
 const {Reader}=require('mmdb-lib');
 const start=performance.now(),reader=new Reader(raw);
 const opened=performance.now();
 // Fixed public test addresses only, never production user IPs.
 const ips=['8.8.8.8','2001:4860:4860::8888','1.1.1.1','2606:4700:4700::1111'];
 for(const ip of ips)assert.match(reader.get(ip)?.country?.iso_code||'',/^[A-Z]{2}$/);
 const {createResolver}=await import('./active-sessions-r65-offline-resolver.mjs');
 // This flag is for an isolated test fixture only, not a production approval.
 const buildTime=Date.parse('2026-12-01T02:37:53Z');
 const resolve=createResolver({reader,verifiedManifest:{publisherVerified:true,readerReviewed:true,source:expected.source,buildTime},now:()=>buildTime+86400000});
 for(const ip of ips){const r=resolve({session_ip:ip});assert.equal(r.country_code,reader.get(ip).country.iso_code);assert.equal(r.country_source,expected.source);}
 for(const ip of ['10.0.0.1','127.0.0.1','192.0.2.10','2001:db8::1','::1','bad'])assert.equal(resolve({session_ip:ip}).country_code,null);
 const begin=performance.now();for(let i=0;i<2000;i++)assert.match(resolve({session_ip:ips[i%ips.length]}).country_code||'',/^[A-Z]{2}$/);
 console.log(JSON.stringify({reader:'candidate tested locally',version:pkg.version,openMs:opened-start,lookupCount:2000,lookupMs:performance.now()-begin,rssBytes:process.memoryUsage().rss,releaseGate:'blocked pending independent review and hosted compatibility'}));
}else console.log('Reader integration NOT RUN (artifact-only mode).');

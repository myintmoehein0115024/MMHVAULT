// R62 offline artifact preflight. No network, dependency install or application integration.
// This is NOT a full MMDB reader. A matching marker is only a format sanity check.
import {readFileSync,statSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gunzipSync,gzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
const MAX_GZIP=16*1024*1024, MAX_RAW=48*1024*1024;
const MARKER=Buffer.from('abcdef4d61784d696e642e636f6d','hex');
const sha=(bytes,algorithm)=>createHash(algorithm).update(bytes).digest('hex');
function preflight(gzip,expected){
  if(!Buffer.isBuffer(gzip)||gzip.length===0||gzip.length>MAX_GZIP)throw Error('Compressed size outside preflight limit');
  if(!expected||!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(expected))throw Error('Publisher checksum required (SHA-1 or SHA-256)');
  const algorithm=expected.length===40?'sha1':'sha256';
  const raw=gunzipSync(gzip,{maxOutputLength:MAX_RAW});
  const compressedDigest=sha(gzip,algorithm), rawDigest=sha(raw,algorithm);
  const checksumMatches=compressedDigest===expected.toLowerCase()?'compressed':rawDigest===expected.toLowerCase()?'uncompressed':null;
  if(!checksumMatches)throw Error('Publisher checksum mismatch');
  const marker=raw.lastIndexOf(MARKER);
  if(marker<1||raw.length-marker>128*1024||marker+MARKER.length>=raw.length)throw Error('MMDB metadata marker missing or misplaced');
  return {compressedBytes:gzip.length,uncompressedBytes:raw.length,checksumAlgorithm:algorithm,checksumMatches,sha256:sha(raw,'sha256'),formatSanity:'passed',fullReaderValidation:'not run',releaseGate:'blocked'};
}
if(process.argv[2]==='--self-test'){
  const raw=Buffer.concat([Buffer.from('synthetic-only'),MARKER,Buffer.from('synthetic-metadata')]);
  const gzip=gzipSync(raw);
  assert.equal(preflight(gzip,sha(raw,'sha256')).checksumMatches,'uncompressed');
  assert.equal(preflight(gzip,sha(gzip,'sha1')).checksumMatches,'compressed');
  assert.throws(()=>preflight(gzip,'0'.repeat(64)),/mismatch/);
  assert.throws(()=>preflight(gzip,''),/required/);
  assert.throws(()=>preflight(gzip.subarray(0,gzip.length-5),sha(raw,'sha256')));
  const invalid=gzipSync(Buffer.from('not an mmdb'));
  assert.throws(()=>preflight(invalid,sha(invalid,'sha256')),/marker/);
  assert.throws(()=>preflight(Buffer.alloc(MAX_GZIP+1),sha(raw,'sha256')),/size/);
  const bomb=gzipSync(Buffer.alloc(MAX_RAW+1));
  assert.throws(()=>preflight(bomb,sha(bomb,'sha256')));
  assert.equal(preflight(gzip,sha(raw,'sha256')).releaseGate,'blocked');
  console.log('R62: 9 synthetic preflight assertions passed; no real MMDB loaded.');
}else{
  const [file,expected]=process.argv.slice(2);
  if(!file||!expected)throw Error('Usage: node tests/active-sessions-r62-mmdb-preflight.mjs <file.mmdb.gz> <publisher-checksum>');
  const st=statSync(file);
  if(!st.isFile()||st.size>MAX_GZIP)throw Error('Invalid input file size');
  console.log(JSON.stringify(preflight(readFileSync(file),expected),null,2));
}

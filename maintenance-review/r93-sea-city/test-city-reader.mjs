import fs from 'node:fs';
import readline from 'node:readline';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {manifest,freshAt,openCityAsset} from './city-reader.mjs';
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const [assetPath,casesPath]=process.argv.slice(2);
const asset=new Uint8Array(fs.readFileSync(assetPath));
const find=await openCityAsset(asset);
assert.equal(typeof find,'function','verified real file must open');
const scope=new Set(),last={4:null,6:null},cases={4:0,6:0};
let checked=0,gaps=0,wrongCountry=0;
const key=(family,n)=>({family,n});
for await(const line of readline.createInterface({input:fs.createReadStream(casesPath),crlfDelay:Infinity})){
  const [family,loHex,hiHex,country,region,city]=JSON.parse(line);
  const lo=BigInt('0x'+loHex),hi=BigInt('0x'+hiHex),expected={country,region,city};
  // Both endpoints of each source interval (not just derived ranges).
  assert.deepEqual(find(key(family,lo),country),expected);
  assert.deepEqual(find(key(family,hi),country),expected);
  checked+=2;scope.add(country);cases[family]++;
  if(last[family]!==null&&lo>last[family]+1n){
    for(const test of [last[family]+1n,lo-1n]){
      for(const other of manifest.scope)assert.equal(find(key(family,test),other),null);
      gaps++;
    }
  }
  last[family]=hi;
  const mismatch=country==='TH'?'MM':'TH';
  assert.equal(find(key(family,lo),mismatch),null);wrongCountry++;
}
assert.deepEqual([...scope].sort(),[...manifest.scope].sort());
assert.equal(cases[4]+cases[6],168575, 'source row count reviewed below');
assert.equal(find(key(4,0n),'US'),null);
assert.equal(find(key(4,-1n),'TH'),null);
assert.equal(find(key(6,1n<<128n),'TH'),null);
assert.equal(find(key(5,123n),'TH'),null);
assert.equal(find(key(4,123),'TH'),null);
assert(!freshAt(manifest.starts-1));
assert(freshAt(manifest.starts));
assert(freshAt(manifest.expires-1));
assert(!freshAt(manifest.expires));
const corrupt=asset.slice();corrupt[100]^=1;
assert.equal(await openCityAsset(corrupt),null);
assert.equal(await openCityAsset(asset.subarray(0,asset.length-1)),null);
console.log(JSON.stringify({sourceRows:cases,checked,gapEndpoints:gaps,wrongCountry,scope:[...scope].sort(),corruptRejected:true,truncatedRejected:true,expiryPassed:true}));

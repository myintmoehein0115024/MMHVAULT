import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import {createHash} from 'node:crypto';
import {parseCountryDatabase} from '../js/mmhvault-session-country-r90.mjs';

const csvFile=process.argv[2]||'dbip-country-lite-2026-12.csv.gz';
const packed=process.argv[3]||'assets/geo/dbip-country-lite-2026-12.bin';
const old=fs.readFileSync(process.argv[4]||'maintenance-review/r87-session-country-candidate/index.mjs','utf8');
const r87=Function(old.slice(old.indexOf('const COUNTRY_CODES='),old.indexOf('const unavailable='))+';return {publicAddress,COUNTRY_CODES};')();
const zip=fs.readFileSync(packed);
assert.equal(createHash('sha256').update(zip).digest('hex'),'9734d3eda1cdede3e778da7e89df38bf9308926dbb03650de55e070441def942');
const raw=zlib.gunzipSync(zip);
assert.equal(createHash('sha256').update(raw).digest('hex'),'cd07ea87c9c43112ffaf9fe730c66902ce1444d9049f520e2b6d641302983db0');
const lookup=parseCountryDatabase(raw);
for(const [ip,want] of [['8.8.8.8','US'],['2001:4860:4860::8888','CA'],['1.1.1.1','AU'],['::ffff:8.8.8.8','US'],['10.0.0.1',null],['127.0.0.1',null],['192.0.2.1',null],['::1',null],['2001:db8::1',null],['fe80::1',null],['not-an-ip',null],['8.8.8.8/32',null],['1.1.1.01',null]])assert.equal(lookup(ip),want,ip);
const csv=zlib.gunzipSync(fs.readFileSync(csvFile));
assert.equal(createHash('sha256').update(csv).digest('hex'),'e6737dffa9fa0b5586ae25ccfebfd8fcc3d81bcc85e842735d414495a1c50fa0');
let count=0;
for(const line of csv.toString('ascii').trimEnd().split('\n')){
 const [a,b,c]=line.trimEnd().split(',');
 for(const ip of [a,b]){
  const expected=r87.publicAddress(ip)&&r87.COUNTRY_CODES.has(c)?c:null;
  assert.equal(lookup(ip),expected,'country boundary row '+count);
 }
 count++;
}
assert.equal(count,711243);
console.log('PASS actual publisher dataset: '+count+' ranges / '+(count*2)+' boundaries, plus public and reserved IP checks');

// Offline synthetic credential component; not a deployable login service.
import { scrypt, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import assert from 'node:assert/strict';
const derive=promisify(scrypt);
const params=Object.freeze({N:131072,r:8,p:1,maxmem:192*1024*1024});
const version='scrypt-v1';
const validPassword=p=>typeof p==='string'&&p.length>0&&p.length<=256&&Buffer.byteLength(p,'utf8')<=512&&Buffer.from(p,'utf8').toString('utf8')===p;
const validRecord=r=>r&&Object.keys(r).sort().join(',')==='hash,salt,version'&&r.version===version&&typeof r.salt==='string'&&/^[0-9a-f]{64}$/.test(r.salt)&&typeof r.hash==='string'&&/^[0-9a-f]{64}$/.test(r.hash);
export function createFixtureCredentials({mode='closed'}={}){
 let busy=false;
 async function run(p,salt,fn){
  if(mode!=='synthetic-only'||!validPassword(p))return {status:'denied'};
  if(busy)return {status:'busy'};
  busy=true;let value;
  try{value=await derive(p,salt,32,params);return fn(value)}
  catch{return {status:'unavailable'}}
  finally{value?.fill(0);busy=false}
 }
 return Object.freeze({
  async create(p){
   const salt=randomBytes(32);
   return run(p,salt,value=>({status:'created',record:{version,salt:salt.toString('hex'),hash:value.toString('hex')}}));
  },
  async verify(p,record){
   if(!validRecord(record))return {status:'denied'};
   const salt=Buffer.from(record.salt,'hex'),expected=Buffer.from(record.hash,'hex');
   try{return await run(p,salt,value=>({status:timingSafeEqual(value,expected)?'matched':'denied'}))}
   finally{expected.fill(0)}
  }
 });
}
async function test(){
 const checks=[];const check=(name,condition)=>{assert.ok(condition,name);checks.push(name)};
 const p='MMHVAULT-v053-public-fixture',other='MMHVAULT-v053-other-fixture';
 const c=createFixtureCredentials({mode:'synthetic-only'});
 check('closed by default',(await createFixtureCredentials().create(p)).status==='denied');
 check('production mode closed',(await createFixtureCredentials({mode:'production'}).create(p)).status==='denied');
 const a=await c.create(p),b=await c.create(p);
 check('actual native scrypt creation',a.status==='created'&&b.status==='created');
 check('strict record schema',validRecord(a.record));
 check('random distinct salts',a.record.salt!==b.record.salt);
 check('same password distinct hashes',a.record.hash!==b.record.hash);
 check('no plaintext in record',!JSON.stringify(a.record).includes(p));
 check('correct fixture matches',(await c.verify(p,a.record)).status==='matched');
 check('incorrect fixture rejected',(await c.verify(other,a.record)).status==='denied');
 check('salt substitution rejected',(await c.verify(p,{...a.record,salt:b.record.salt})).status==='denied');
 check('unknown version rejected',(await c.verify(p,{...a.record,version:'other'})).status==='denied');
 check('malformed hash rejected',(await c.verify(p,{...a.record,hash:'00'})).status==='denied');
 check('parameter injection rejected',(await c.verify(p,{...a.record,N:2})).status==='denied');
 check('empty input rejected',(await c.verify('',a.record)).status==='denied');
 check('byte limit enforced',(await c.verify('မြ'.repeat(200),a.record)).status==='denied');
 check('invalid unicode rejected',(await c.verify('\ud800',a.record)).status==='denied');
 const results=await Promise.all([c.verify(p,a.record),c.verify(p,b.record),c.create(other)]);
 check('single in-flight compute',results[0].status==='matched'&&results.slice(1).every(x=>x.status==='busy'));
 check('compute gate releases',(await c.verify(p,b.record)).status==='matched');
 const reset=await c.create(other);
 check('replacement record accepts new fixture',(await c.verify(other,reset.record)).status==='matched');
 check('replacement record rejects old fixture',(await c.verify(p,reset.record)).status==='denied');
 console.log(JSON.stringify({node:process.version,syntheticOnly:true,passed:checks.length,checks}));
}
await test();

import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createDirectTlsPreflight} from './staging-direct-tls-preflight.mjs';
const ca='-----BEGIN CERTIFICATE-----\nFIXTURE ONLY\n-----END CERTIFICATE-----',host='db.ldivswlhtgmznzwhzsoi.supabase.co';
let checks=0,opens=0,upgrades=0,closes=0,writes=0,mode='ok';
const ck=(a,b)=>{assert.deepEqual(a,b);checks++};
class Socket extends EventEmitter{destroy(){closes++}}
const dial=o=>{opens++;ck(o,{host,port:5432,family:6});const s=new Socket();s.write=b=>{writes++;ck([...b],[0,0,0,8,4,210,22,47]);queueMicrotask(()=>s.emit('data',Buffer.from(mode==='no_ssl'?'N':mode==='extra'?'SS':'S')))};queueMicrotask(()=>mode==='tcp_error'?s.emit('error',Error('fixture')):s.emit('connect'));return s};
const upgrade=o=>{upgrades++;ck(o.servername,host);ck(o.ca,ca);ck(o.minVersion,'TLSv1.2');ck(o.rejectUnauthorized,true);const s=new Socket();s.authorized=mode!=='bad_cert';s.getProtocol=()=>mode==='bad_protocol'?'TLSv1.1':'TLSv1.3';queueMicrotask(()=>mode==='tls_error'?s.emit('error',Error('fixture')):s.emit('secureConnect'));return s};
for(const opts of [{approved:false,ca},{approved:true,ca:'invalid'},{approved:true,ca:ca+'PRIVATE KEY'}]){ck(await createDirectTlsPreflight({...opts,dial,upgrade})(),{ok:false,stage:'closed'});ck(opens,0)}
for(const [m,stage,ok] of [['ok','tls_verified',true],['tcp_error','tcp_failed',false],['no_ssl','ssl_request_failed',false],['extra','ssl_request_failed',false],['tls_error','tls_failed',false],['bad_cert','tls_failed',false],['bad_protocol','tls_failed',false]]){
 mode=m;const before=[opens,upgrades,closes,writes];const run=createDirectTlsPreflight({approved:true,ca,dial,upgrade});ck(await run(),{ok,stage});ck(await run(),{ok:false,stage:'closed'});ck(opens,before[0]+1);ck(upgrades,before[1]+(['tcp_error','no_ssl','extra'].includes(m)?0:1));ck(closes,before[2]+1+(['tcp_error','no_ssl','extra'].includes(m)?0:1));ck(writes,before[3]+(m==='tcp_error'?0:1));
}
console.log(JSON.stringify({checks,opens,upgrades,closes,writes,transport:'mock',node:process.version}));

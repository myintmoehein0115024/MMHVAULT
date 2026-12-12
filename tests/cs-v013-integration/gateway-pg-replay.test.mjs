import assert from 'node:assert/strict';
import {createPgReplayTransport} from './gateway-pg-replay.mjs';
import {createReplayAdmission} from './gateway-replay-adapter.mjs';
const nonce='a'.repeat(32),expiresAt=10017, input={nonce,expiresAt};
let passed=0, opens=0,calls=[],closes=[],fault='',used=false;
const ck=x=>{assert.ok(x);passed++};
const connect=async()=>{opens++;return {query:async(sql,args)=>{
 calls.push({sql,args});
 if(sql.includes('FROM pg_roles'))return {rows:[{role:'cs_v013_replay_worker',login:fault==='login'?'postgres':'cs_v013_replay_worker',restricted:fault!=='privileged',isolated:fault!=='membership'}]};
 if(sql==='SELECT consumed, nonce, expires_at::text AS expires_at FROM cs_v013_replay_private.claim($1::text,$2::bigint)'){if(fault==='query')throw Error('query failed');return {rows:[{consumed:!used,nonce:fault==='nonce'?'b'.repeat(32):nonce,expires_at:fault==='expiry'?'10018':String(expiresAt)}]}}
 if(sql==='COMMIT'){used=true;if(fault==='commit')throw Error('commit lost');return {command:fault==='rollback'?'ROLLBACK':'COMMIT'}}
 return {command:sql};
 },close:async x=>{closes.push(x);if(fault==='close')throw Error('close failed')}}};
const transport=createPgReplayTransport({enabled:true,isolated:true,connect});
const verify=createReplayAdmission({enabled:true,consumeCommitted:transport,clock:()=>10000000});
const deny=async f=>{try{await f();return false}catch(e){return e.message==='replay_store_unavailable'}};
ck(await deny(()=>createPgReplayTransport({connect})(input)));ck(await deny(()=>createPgReplayTransport({enabled:true,connect})(input)));ck(opens===0);
ck(await deny(()=>transport({...input,nonce:'bad'})));ck(opens===0);
ck(await verify(input));ck(calls.at(-1).sql==='COMMIT');ck(closes.at(-1).discard===false);ck(!await verify(input));
ck(calls.some(x=>x.sql==='SELECT consumed, nonce, expires_at::text AS expires_at FROM cs_v013_replay_private.claim($1::text,$2::bigint)'&&x.args[0]===nonce&&x.args[1]===String(expiresAt)&&!x.sql.includes(nonce)));
for(const f of ['login','privileged','membership','query','nonce','expiry']){fault=f;const start=calls.length;ck(!await verify(input));ck(calls.slice(start).filter(x=>x.sql==='ROLLBACK').length===1);ck(closes.at(-1).discard===true);}
for(const f of ['commit','rollback']){fault=f;const start=calls.length;ck(!await verify(input));ck(calls.slice(start).filter(x=>x.sql==='COMMIT').length===1);ck(!calls.slice(start).some(x=>x.sql==='ROLLBACK'));ck(closes.at(-1).discard===true);}
fault='close';ck(!await verify(input));fault='';
ck(!calls.some(x=>x.sql.includes('cs_v013_replay_private.consume(')));
ck(!calls.some(x=>/cs_v013_replay_private\.(gate|gateway_nonce)\b/.test(x.sql)));
ck(calls.filter(x=>x.sql.includes('cs_v013_replay_private.claim(')).every(x=>x.args.length===2&&x.args[0]===nonce&&x.args[1]===String(expiresAt)));
console.log(JSON.stringify({passed,node:process.version,driver:'injected mock',liveDatabase:false}));

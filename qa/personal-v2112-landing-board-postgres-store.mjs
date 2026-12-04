// Server-side adapter contract only; no connection, credential or runtime on import.
// transaction(fn) MUST use one database connection, commit before resolving, rollback on
// any error and never retry automatically. Driver must enforce TLS and dedicated identity.
const TABLE='mmh_landing_board_qa_v2112.cache';
const READ='SELECT state FROM '+TABLE+' WHERE id=1';
const LOCK=READ+' FOR UPDATE';
const WRITE='UPDATE '+TABLE+' SET state=$1::jsonb WHERE id=1 RETURNING id';
const exact=(o,keys)=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const counter=v=>Number.isSafeInteger(v)&&v>=0;
function utf8Size(s){
 let n=0;
 for(const c of s){const p=c.codePointAt(0);n+=p<=127?1:p<=2047?2:p<=65535?3:4;}
 return n;
}
function safeState(value){
 if(!exact(value,['version','seq','crypto','gold'])||value.version!==1||!counter(value.seq))throw Error('Invalid cache state');
 for(const k of ['crypto','gold']){
  const s=value[k];
  if(!exact(s,['nextAt','ticket','quote'])||!counter(s.nextAt)||!counter(s.ticket)||s.ticket>value.seq||s.quote!==null&&(typeof s.quote!=='object'||Array.isArray(s.quote)))throw Error('Invalid source slot');
 }
 const json=JSON.stringify(value);
 if(utf8Size(json)>16384)throw Error('Cache state exceeds bound');
 return json;
}
function decode(rows){
 if(!Array.isArray(rows)||rows.length!==1||!Object.hasOwn(rows[0],'state'))throw Error('Missing singleton');
 const value=typeof rows[0].state==='string'?JSON.parse(rows[0].state):rows[0].state;
 return JSON.parse(safeState(value));
}
export function createPostgresBoardStore({transaction}={}){
 if(typeof transaction!=='function')throw Error('Explicit transaction adapter required');
 return Object.freeze({
  read:()=>transaction(async query=>{
   await query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED READ ONLY',[]);
   await query("SET LOCAL statement_timeout='5s'",[]);
   return decode(await query(READ,[]));
  }),
  mutate:async fn=>{
   if(typeof fn!=='function')throw Error('Mutation callback required');
   // Return only after COMMIT acknowledgement; never release a reservation early.
   return transaction(async query=>{
    await query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED',[]);
    await query("SET LOCAL lock_timeout='2s'",[]);
    await query("SET LOCAL statement_timeout='5s'",[]);
    await query("SET LOCAL synchronous_commit='on'",[]);
    const current=decode(await query(LOCK,[])),result=fn(current);
    if(!exact(result,['state','value','write'])||typeof result.write!=='boolean')throw Error('Invalid synchronous mutation result');
    if(result.write){
     const rows=await query(WRITE,[safeState(result.state)]);
     if(!Array.isArray(rows)||rows.length!==1||Number(rows[0].id)!==1)throw Error('Singleton update rejected');
    }
    return result.value;
   });
  },
  // mutate has already awaited synchronous COMMIT; no network call here.
  flush:async()=>{}
 });
}

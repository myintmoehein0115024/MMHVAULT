import {diagnosticKind,safeDiagnostic} from "./personal-v2112-landing-board-diagnostics.mjs";
// Isolated synthetic-only QA. No connection, dependency, credentials or provider on import.
// Invoke with createQaTransaction and a dedicated verified TLS connection factory only.
// Never run against production. Dedicated role remains NOLOGIN until separately configured.
export function createConcurrentCacheQa({transaction,emit,delay=(ms)=>new Promise(r=>setTimeout(r,ms))}={}){
 if(typeof transaction!=="function")throw Error("Explicit dedicated QA transaction required");
 const table="mmh_landing_board_qa_v2112.cache", blank={version:1,seq:0,crypto:{nextAt:0,ticket:0,quote:null},gold:{nextAt:0,ticket:0,quote:null}};
 const reserved={...blank,seq:1,crypto:{nextAt:2000,ticket:1,quote:null}};
 const lock=`SELECT state FROM ${table} WHERE id=1 FOR UPDATE`,read=`SELECT state FROM ${table} WHERE id=1`;
 const write=`UPDATE ${table} SET state=$1::jsonb WHERE id=1 RETURNING id`;
 const canonical=s=>s&&Object.keys(s).length===4&&s.version===1&&Number.isSafeInteger(s.seq)&&["crypto","gold"].every(k=>s[k]&&Object.keys(s[k]).length===3&&Number.isSafeInteger(s[k].nextAt)&&Number.isSafeInteger(s[k].ticket)&&s[k].quote===null);
 const same=(a,b)=>canonical(a)&&a.seq===b.seq&&["crypto","gold"].every(k=>a[k].nextAt===b[k].nextAt&&a[k].ticket===b[k].ticket);
 const state=rows=>{if(rows.length!==1)throw Error("Missing singleton");return typeof rows[0].state==="string"?JSON.parse(rows[0].state):rows[0].state};
 const getPid=async q=>{const rows=await q("SELECT pg_backend_pid() AS pid",[]);const pid=Number(rows[0]?.pid);if(!Number.isSafeInteger(pid)||pid<=0)throw Error("Missing backend identity");return pid};
 const setLimits=async q=>{await q("SET TRANSACTION ISOLATION LEVEL READ COMMITTED",[]);await q("SET LOCAL lock_timeout='6s'",[]);await q("SET LOCAL statement_timeout='8s'",[]);await q("SET LOCAL synchronous_commit='on'",[])};
 const put=async(q,s)=>{const rows=await q(write,[JSON.stringify(s)]);if(rows.length!==1||Number(rows[0].id)!==1)throw Error("Write rejected")};
 return async function run(){
  let announce;const firstLocked=new Promise(r=>{announce=r});let publishPid;const secondPid=new Promise(r=>{publishPid=r});
  let firstPid,otherPid,overlap=false,ownsFixture=false;
  const a=transaction(async q=>{
   await setLimits(q);firstPid=await getPid(q);
   if(!same(state(await q(lock,[])),blank))throw Error("Expected blank QA cache; no change");
   await put(q,reserved);ownsFixture=true;announce(true);
   let timer;
   try{otherPid=await Promise.race([secondPid,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("Second backend acquisition timed out")),5000)})])}finally{clearTimeout(timer)}
   if(!otherPid||otherPid===firstPid)throw Error("Independent backend required");
   for(let i=0;i<12;i++){
    const rows=await q("SELECT $1::integer = ANY(pg_blocking_pids($2::integer)) AS blocked",[firstPid,otherPid]);
    if(rows[0]?.blocked===true){overlap=true;break}
    await delay(50);
   }
   safeDiagnostic(emit,"contention",overlap?"ok":"failed");
   if(!overlap)throw Error("No observed lock contention");
   return 1;
  }).catch(e=>{announce(false);throw e});
  const b=(async()=>{
   if(!await firstLocked){publishPid(null);throw Error("First lock failed")}
   try{return await transaction(async q=>{
    await setLimits(q);publishPid(await getPid(q));
    const s=state(await q(lock,[]));if(!same(s,reserved))throw Error("Second session did not observe committed reservation");
    if(s.crypto.nextAt<=1500)throw Error("Duplicate reservation permitted");
    return 0;
   })}finally{publishPid(null)}
  })();
  const results=await Promise.allSettled([a,b]);
  // Cleanup only the exact synthetic state, never arbitrary data. Do not retry on errors.
  const cleanup=await transaction(async q=>{
   await setLimits(q);const s=state(await q(lock,[]));
   if(same(s,blank))return true;
   if(!ownsFixture||!same(s,reserved))throw Error("Unexpected cache state; manual review required");
   await put(q,blank);return true;
  });
  safeDiagnostic(emit,"cleanup",cleanup?"ok":"failed");
  const verified=await transaction(async q=>same(state(await q(read,[])),blank));
  safeDiagnostic(emit,"verify",verified?"ok":"failed");
  if(!overlap||results[0].status!=="fulfilled"||results[0].value!==1||results[1].status!=="fulfilled"||results[1].value!==0||!cleanup||!verified)throw Error("Concurrent QA not passed; blank state rechecked");
  return {overlap:true,distinctBackends:true,accepted:1,blocked:1,blankRestored:true,syntheticOnly:true};
 };
}

export async function runConcurrentCacheQaFixture(){
 const blank={version:1,seq:0,crypto:{nextAt:0,ticket:0,quote:null},gold:{nextAt:0,ticket:0,quote:null}};
 const simulate=({observe=true,sharedPid=false,nonblank=false}={})=>{
  let db=JSON.parse(JSON.stringify(blank)),owner=null,waiting=null,seq=0,writes=0;
  if(nonblank)db.seq=7;
  const queue=[];
  const transaction=async work=>{
   const pid=sharedPid?1:++seq;let local=JSON.parse(JSON.stringify(db)),locked=false;
   const q=async(sql,p)=>{
    if(sql.startsWith("SET "))return [];
    if(sql.startsWith("SELECT pg_backend_pid"))return [{pid}];
    if(sql.includes("pg_blocking_pids"))return [{blocked:observe&&owner===p[0]&&waiting===p[1]}];
    if(sql.includes("FOR UPDATE")){
     if(owner!==null){waiting=pid;await new Promise(r=>queue.push(r))}
     owner=pid;waiting=null;locked=true;local=JSON.parse(JSON.stringify(db));return [{state:local}];
    }
    if(sql.startsWith("UPDATE")){local=JSON.parse(p[0]);writes++;return [{id:1}]}
    if(sql.startsWith("SELECT state"))return [{state:JSON.parse(JSON.stringify(db))}];
    throw Error("Unknown mock SQL");
   };
   try{const value=await work(q);if(locked)db=local;return value}
   finally{if(locked){owner=null;queue.shift()?.()}}
  };
  return {transaction,get db(){return db},get writes(){return writes}};
 };
 const check=(ok,label)=>{if(!ok)throw Error(label)};
 const reject=async fn=>{try{await fn();return false}catch{return true}};
 let f=simulate();const result=await createConcurrentCacheQa({transaction:f.transaction,delay:async()=>{}})();
 check(result.overlap&&result.accepted===1&&result.blocked===1&&result.blankRestored&&f.db.seq===0,"successful contention model");
 f=simulate({observe:false});check(await reject(createConcurrentCacheQa({transaction:f.transaction,delay:async()=>{}}))&&f.db.seq===0,"unobserved contention rejected and restored");
 f=simulate({sharedPid:true});check(await reject(createConcurrentCacheQa({transaction:f.transaction,delay:async()=>{}}))&&f.db.seq===0,"same backend rejected");
 f=simulate({nonblank:true});check(await reject(createConcurrentCacheQa({transaction:f.transaction,delay:async()=>{}}))&&f.db.seq===7&&f.writes===0,"nonblank protected");
 return {passed:4};
}

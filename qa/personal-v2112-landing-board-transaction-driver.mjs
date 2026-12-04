import {diagnosticKind,safeDiagnostic} from "./personal-v2112-landing-board-diagnostics.mjs";
// Isolated QA only. No network, credentials or connection on import.
// The caller must supply a trusted direct/session connection factory with CA and hostname verification.
// Use only the dedicated QA runtime role; never substitute postgres or service_role.
export function createQaTransaction({connect,emit}={}){
 if(typeof connect!=="function")throw Error("Explicit verified TLS connection factory required");
 const expectedRole="mmh_landing_board_qa_v2112_runtime";
 return async function transaction(work){
  if(typeof work!=="function")throw Error("Transaction callback required");
  let client, began=false, committed=false, open=false, failed=false, busy=false, queryFailed=false,stage="connect";
  try{
   client=await connect();
   if(!client||typeof client.query!=="function"||typeof client.release!=="function")throw Error("Invalid connection");
   // Direct/session connection only; certificate/hostname verification belongs to the concrete factory.
   stage="identity";
   const identity=await client.query("SELECT current_user::text AS role, session_user::text AS login, r.rolsuper AS superuser, r.rolbypassrls AS bypassrls, r.rolcreaterole AS createrole, r.rolcreatedb AS createdb, coalesce(s.ssl,false) AS tls FROM pg_roles r LEFT JOIN pg_stat_ssl s ON s.pid=pg_backend_pid() WHERE r.rolname=current_user",[]);
   const i=identity?.rows?.[0];
   if(identity?.rows?.length!==1||i.role!==expectedRole||i.login!==expectedRole||i.superuser!==false||i.bypassrls!==false||i.createrole!==false||i.createdb!==false||i.tls!==true)throw Error("Unsafe QA connection identity");
   safeDiagnostic(emit,"identity","ok");stage="begin";
   began=true;
   const begin=await client.query("BEGIN",[]);
   if(begin?.command!=="BEGIN")throw Error("Unconfirmed BEGIN");
   safeDiagnostic(emit,"begin","ok");stage="query";
   open=true;
   const query=async(sql,params=[])=>{
    if(!open||busy||queryFailed)throw Error("Closed or invalid transaction query");
    busy=true;
    try{
     const result=await client.query(sql,params);
     if(!Array.isArray(result?.rows))throw Error("Invalid query result");
     return result.rows;
    }catch(e){queryFailed=true;safeDiagnostic(emit,"query",diagnosticKind(e));throw e}
    finally{busy=false}
   };
   const value=await work(query);
   open=false;
   if(busy||queryFailed)throw Error("Unfinished or failed transaction query");
   stage="commit";
   const result=await client.query("COMMIT",[]);
   if(result?.command!=="COMMIT")throw Error("Unconfirmed COMMIT");
   committed=true;safeDiagnostic(emit,"commit","ok");
   return value;
  }catch(e){
   failed=true;open=false;safeDiagnostic(emit,stage,diagnosticKind(e));
   if(client&&began&&!committed&&!busy){
    try{const r=await client.query("ROLLBACK",[]);safeDiagnostic(emit,"rollback",r?.command==="ROLLBACK"?"ok":"failed")}catch(e){safeDiagnostic(emit,"rollback",diagnosticKind(e))}
   }
   // Never return a reservation on uncertain commit; never auto-retry.
   throw Error("QA transaction failed; no automatic retry");
  }finally{
   if(client&&typeof client.release==="function"){
    try{client.release(failed||!committed)}catch{if(committed)throw Error("QA connection release failed; no automatic retry")}
   }
  }
 };
}

export async function runQaTransactionFixture(){
 let passed=0;
 const check=(ok,label)=>{if(!ok)throw Error(label);passed++};
 const fixture=(opts={})=>{
  const calls=[];let released,connects=0;
  const client={async query(sql,params){
   calls.push(sql);
   if(sql.startsWith("SELECT current_user"))return {rows:[{role:"mmh_landing_board_qa_v2112_runtime",login:"mmh_landing_board_qa_v2112_runtime",superuser:false,bypassrls:false,createrole:false,createdb:false,tls:true,...opts.identity}]};
   if(sql===opts.fail||sql==="ROLLBACK"&&opts.rollbackFail)throw Error("mock failure");
   if(sql==="COMMIT"){if(opts.commitGate)await opts.commitGate;return {command:opts.commitTag??"COMMIT",rows:[]}}
   if(sql==="BEGIN")return {command:"BEGIN",rows:[]};
   if(sql==="ROLLBACK")return {command:"ROLLBACK",rows:[]};
   return {command:"SELECT",rows:[{id:1}]};
  },release(discard){released=discard}};
  return {calls,get released(){return released},get connects(){return connects},tx:createQaTransaction({connect:async()=>{connects++;return client}})};
 };
 const reject=async(fn)=>{try{await fn();return false}catch{return true}};
 let unblock;const gate=new Promise(r=>{unblock=r});
 let f=fixture({commitGate:gate}),finished=false,lateQuery;
 const pending=f.tx(async q=>{lateQuery=q;const rows=await q("SELECT test",[1]);return rows[0].id}).then(x=>{finished=true;return x});
 for(let i=0;i<30&&!f.calls.includes("COMMIT");i++)await Promise.resolve();
 check(f.calls.includes("COMMIT")&&!finished,"commit acknowledgement barrier");
 unblock();check(await pending===1&&f.released===false&&f.connects===1,"successful result and release");
 check(await reject(()=>lateQuery("SELECT test",[])),"closed callback cannot query");
 for(const identity of [{role:"postgres"},{login:"postgres"},{tls:false},{bypassrls:true},{superuser:true},{createrole:true},{createdb:true}]){
  f=fixture({identity});check(await reject(()=>f.tx(async()=>1))&&!f.calls.includes("BEGIN")&&f.released===true,"reject unsafe identity");
 }
 for(const opts of [{fail:"BEGIN"},{fail:"SELECT test"},{fail:"COMMIT"},{commitTag:"ROLLBACK"},{fail:"SELECT test",rollbackFail:true}]){
  f=fixture(opts);check(await reject(()=>f.tx(q=>q("SELECT test")))&&f.calls.includes("ROLLBACK")&&f.released===true&&f.connects===1,"error rollback and discard");
 }
 f=fixture();check(await reject(()=>f.tx(async()=>{throw Error("callback failed")}))&&f.calls.includes("ROLLBACK")&&!f.calls.includes("COMMIT"),"callback rollback");
 f=fixture({fail:"SELECT test"});check(await reject(()=>f.tx(async q=>{try{await q("SELECT test")}catch{}return 1}))&&!f.calls.includes("COMMIT"),"swallowed query error rejected");
 return {passed};
}

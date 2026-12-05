import {runSharedSnapshotQa} from "./shared-snapshot-qa.mjs";
// Disposable CI PostgreSQL only. No Supabase, remote hosts, real credentials or provider calls.
import {readFileSync,realpathSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {randomBytes,webcrypto} from "node:crypto";
import path from "node:path";
import pg from "pg";
import {createQaTransaction} from "../personal-v2112-landing-board-transaction-driver.mjs";
import {createConcurrentCacheQa} from "../personal-v2112-landing-board-concurrent-qa.mjs";
import {warmQaPool} from "../personal-v2112-landing-board-tls-pool.mjs";
const role="mmh_landing_board_qa_v2112_runtime";
const blank={version:1,seq:0,crypto:{nextAt:0,ticket:0,quote:null},gold:{nextAt:0,ticket:0,quote:null}};
const check=(x)=>{if(!x)throw Error("Local QA assertion failed")};
const emit=x=>console.log(JSON.stringify({localDiagnostic:x}));
const enc=new TextEncoder();
const b64=x=>btoa(String.fromCharCode(...new Uint8Array(x)));
async function verifier(password,salt){
 const material=await webcrypto.subtle.importKey("raw",enc.encode(password),"PBKDF2",false,["deriveBits"]);
 const salted=await webcrypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",salt,iterations:4096},material,256);
 const key=await webcrypto.subtle.importKey("raw",salted,{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const client=await webcrypto.subtle.sign("HMAC",key,enc.encode("Client Key"));
 const stored=await webcrypto.subtle.digest("SHA-256",client);
 const server=await webcrypto.subtle.sign("HMAC",key,enc.encode("Server Key"));
 return "SCRAM-SHA-256$4096:"+b64(salt)+"$"+b64(stored)+":"+b64(server);
}
async function main(){
 check(process.env.GITHUB_ACTIONS==="true"&&process.env.MMH_LOCAL_ONLY==="1");
 const root=realpathSync(process.env.RUNNER_TEMP);
 const dir=realpathSync(process.env.MMH_LOCAL_DIR);
 check(path.dirname(dir)===root&&path.basename(dir).startsWith("mmh-local-pg-"));
 const adminSql=(sql)=>execFileSync("psql",["-X","-v","ON_ERROR_STOP=1","-h",dir,"-p","55432","-U","qa_bootstrap","-d","postgres","-q"],{input:sql,stdio:["pipe","ignore","pipe"]});
 const password=randomBytes(32).toString("hex");
 const v=await verifier(password,randomBytes(16));
 check(/^SCRAM-SHA-256\$4096:[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/.test(v));
 adminSql(`
 CREATE ROLE ${role} NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 2;
 CREATE SCHEMA mmh_landing_board_qa_v2112;
 CREATE TABLE mmh_landing_board_qa_v2112.cache(id integer PRIMARY KEY CHECK(id=1),state jsonb NOT NULL);
 INSERT INTO mmh_landing_board_qa_v2112.cache VALUES(1,'${JSON.stringify(blank)}'::jsonb);
 ALTER TABLE mmh_landing_board_qa_v2112.cache ENABLE ROW LEVEL SECURITY;
 ALTER TABLE mmh_landing_board_qa_v2112.cache FORCE ROW LEVEL SECURITY;
 REVOKE ALL ON SCHEMA mmh_landing_board_qa_v2112 FROM PUBLIC;
 REVOKE ALL ON mmh_landing_board_qa_v2112.cache FROM PUBLIC;
 GRANT USAGE ON SCHEMA mmh_landing_board_qa_v2112 TO ${role};
 GRANT SELECT(id,state),UPDATE(state) ON mmh_landing_board_qa_v2112.cache TO ${role};
 CREATE POLICY qa_select ON mmh_landing_board_qa_v2112.cache FOR SELECT TO ${role} USING(id=1);
 CREATE POLICY qa_update ON mmh_landing_board_qa_v2112.cache FOR UPDATE TO ${role} USING(id=1) WITH CHECK(id=1);
 ALTER ROLE ${role} NOLOGIN PASSWORD '${v}';
 ALTER ROLE ${role} LOGIN VALID UNTIL 'infinity';
 `);
 const pool=new pg.Pool({host:"127.0.0.1",port:55432,database:"postgres",user:role,password,max:2,ssl:{ca:readFileSync(path.join(dir,"server.crt"),"utf8"),rejectUnauthorized:true,servername:"localhost"},connectionTimeoutMillis:8000,query_timeout:10000,statement_timeout:8000,idleTimeoutMillis:20000});
 pool.on("error",()=>{});
 try{
  await warmQaPool({connect:()=>pool.connect()},emit);
  const transaction=createQaTransaction({connect:()=>pool.connect(),emit});
  const result=await createConcurrentCacheQa({transaction,emit})();
  check(result.overlap===true&&result.distinctBackends===true&&result.accepted===1&&result.blocked===1&&result.blankRestored===true);
  let rolledBack=false;
  try{await transaction(async q=>{await q("UPDATE mmh_landing_board_qa_v2112.cache SET state=jsonb_set(state,'{seq}','9') WHERE id=1");throw Error("Intentional fixture rollback")})}catch{rolledBack=true}
  check(rolledBack);
  const state=await transaction(async q=>(await q("SELECT state FROM mmh_landing_board_qa_v2112.cache WHERE id=1"))[0]?.state);
  check(state?.seq===0&&state?.crypto?.quote===null&&state?.gold?.quote===null);
  let denied=false;
  try{await transaction(q=>q("DELETE FROM mmh_landing_board_qa_v2112.cache WHERE id=1"))}catch{denied=true}
  check(denied);
  const shared=await runSharedSnapshotQa(transaction);
  console.log(JSON.stringify({sharedSnapshotQa:shared}));
  console.log(JSON.stringify({localPostgres:true,scramVerifierAccepted:true,tlsVerified:true,distinctBackends:true,observedContention:true,accepted:1,blocked:1,rollbackVerified:true,deleteDenied:true,blankRestored:true,remoteDatabase:false}));
 }finally{try{await pool.end()}finally{adminSql(`ALTER ROLE ${role} NOLOGIN PASSWORD NULL;`)}}
}
try{await main()}catch{console.error("Local PostgreSQL QA failed; no remote retry.");process.exitCode=1}

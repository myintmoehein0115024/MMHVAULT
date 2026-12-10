// Disposable runner only. Existing physical sessions are kept open across
// expiry to prove the server-side window is enforced independently of login.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import pg from 'pg';
const {Client}=pg, db='mmh_v2112_driver_qa';
const common={host:'127.0.0.1',port:Number(process.env.MMH_QA_PORT),database:db,ssl:false,connectionTimeoutMillis:3000,statement_timeout:3000};
const creds={read:{user:'mmh_board_v2112_read_login_qa',password:process.env.MMH_QA_READ_PASSWORD},refresh:{user:'mmh_board_v2112_refresh_login_qa',password:process.env.MMH_QA_REFRESH_PASSWORD}};
const make=k=>new Client({...common,...creds[k]});
function admin(sql){return execFileSync('sudo',['-u','postgres','psql','-X','-qAt','-v','ON_ERROR_STOP=1','-d',db,'-c',sql],{encoding:'utf8'}).trim()}
let checks=0;
const eq=(a,b)=>{assert.deepEqual(a,b);checks++};
const one=async(c,s,args=[])=>Object.values((await c.query(s,args)).rows[0])[0];
const blank={version:1,fx:null,crypto:null,gold:null};
const read=make('read'), refresh=make('refresh');
try{
 await read.connect(); await refresh.connect();
 eq(await one(read,'SELECT mmh_board_v2112_qa.read_board()'),blank);
 eq(await one(refresh,"SELECT mmh_board_v2112_qa.claim_source('gold')"),null);
 // Closed state persists even if policy accidentally enabled; window must exist.
 admin("SELECT mmh_board_v2112_qa.set_policy('gold',true,1)");
 eq(await one(refresh,"SELECT mmh_board_v2112_qa.claim_source('gold')"),null);
 admin("WITH t AS (SELECT floor(extract(epoch FROM clock_timestamp())*1000)::bigint n) UPDATE mmh_board_v2112_qa.slot SET qa_from=t.n,qa_until=least(t.n+60000,(t.n/86400000+1)*86400000) FROM t WHERE kind='gold'");
 eq(await one(refresh,"SELECT mmh_board_v2112_qa.claim_source('crypto')"),null);
 // A role switch alone must not impersonate the dedicated session identity.
 eq(admin("SET ROLE mmh_board_v2112_refresh; SELECT mmh_board_v2112_qa.claim_source('gold') IS NULL"),'t');
 const ticket=await one(refresh,"SELECT mmh_board_v2112_qa.claim_source('gold')");
 eq(ticket,'1');
 eq(await one(refresh,"SELECT mmh_board_v2112_qa.claim_source('gold')"),null);
 const quote={source:'Gold API',at:Date.now()-10,price:1234.5};
 eq(await one(refresh,"SELECT mmh_board_v2112_qa.complete_source('gold',$1,$2::jsonb)",[ticket,JSON.stringify(quote)]),true);
 eq(await one(read,'SELECT mmh_board_v2112_qa.read_board()'),{...blank,gold:quote});
 // Test expiry in a still-connected session; no caller-supplied clock.
 admin("WITH t AS (SELECT (floor(extract(epoch FROM clock_timestamp())*1000)::bigint/86400000-1)*86400000+1000 n) UPDATE mmh_board_v2112_qa.slot SET qa_from=t.n,qa_until=t.n+1000 FROM t WHERE kind='gold'");
 eq(await one(read,'SELECT mmh_board_v2112_qa.read_board()'),blank);
 eq(await one(refresh,"SELECT mmh_board_v2112_qa.claim_source('gold')"),null);
 eq(await one(refresh,"SELECT mmh_board_v2112_qa.complete_source('gold',$1,$2::jsonb)",[ticket,JSON.stringify(quote)]),false);
 admin("ALTER ROLE mmh_board_v2112_read_login_qa VALID UNTIL '2000-01-01 00:00:00+00'");
 eq(await one(read,'SELECT 1'),1);
 const rejected=make('read');
 try{await assert.rejects(()=>rejected.connect(),e=>e?.code==='28P01');checks++}finally{await rejected.end()}
 eq(await one(read,'SELECT mmh_board_v2112_qa.read_board()'),blank);
 eq(admin("SELECT count(*) FROM mmh_board_v2112_qa.slot WHERE kind='gold' AND used=1 AND ticket=1"),'1');
}finally{await Promise.allSettled([read.end(),refresh.end()])}
console.log(JSON.stringify({checks,scope:'actual loopback login sessions; simulated expiry via owner-only fixture; no hosted credentials or TLS',realProviderRequests:0}));

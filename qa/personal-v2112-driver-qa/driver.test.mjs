// Disposable runner only: actual pg.Client connections with two distinct
// synthetic login identities; no provider network or Supabase credentials.
import assert from 'node:assert/strict';
import pg from 'pg';
import {createQaPgConnector} from '../personal-v2112-supabase-pg-driver.mjs';
import {createPrivateReader,createPrivateRefresher} from '../personal-v2112-supabase-private-runtime.mjs';
const {Client}=pg;
const db='mmh_v2112_driver_qa';
const base={host:'127.0.0.1',port:Number(process.env.MMH_QA_PORT),database:db};
const identities={
 read:{user:'mmh_board_v2112_read_login_qa',password:process.env.MMH_QA_READ_PASSWORD},
 refresh:{user:'mmh_board_v2112_refresh_login_qa',password:process.env.MMH_QA_REFRESH_PASSWORD}
};
let checks=0,loads=0;
const eq=(a,b)=>{assert.deepEqual(a,b);checks++};
const rejects=async(f,code)=>{await assert.rejects(f,code?e=>e?.code===code:undefined);checks++};
const connect=k=>createQaPgConnector({Client,kind:k,...base,...identities[k],fixtureOnly:true});
const clock=Date.now;
const policy={freeQuotaVerified:true,refreshEnabled:true,readEnabled:true,goldDisplayApproved:true};
const blank={version:1,fx:null,crypto:null,gold:null};
const reader=createPrivateReader({connect:connect('read'),policy,clock});
const disabledReader=createPrivateReader({connect:connect('read'),policy:{},clock});
await rejects(()=>disabledReader.read());
eq(await reader.read(),blank);
assert.throws(()=>createQaPgConnector({Client,kind:'read',...base,...identities.read,fixtureOnly:false}));checks++;
assert.throws(()=>createQaPgConnector({Client,kind:'read',...base,...identities.refresh,fixtureOnly:true}));checks++;
const noLoad=async()=>{throw Error('unexpected synthetic source load')};
const competitor=createPrivateRefresher({connect:connect('refresh'),load:noLoad,policy,clock});
let quote;
const refresh=createPrivateRefresher({connect:connect('refresh'),policy,clock,load:async kind=>{
 loads++;
 eq(kind,'gold');
 // Separate physical session sees reservation only after COMMIT.
 eq(await competitor.refresh('gold'),{reserved:false,written:false});
 eq(await reader.read(),blank);
 quote={source:'Gold API',at:Date.now()-5,price:1234.5};
 return quote;
}});
eq(await refresh.refresh('fx'),{reserved:false,written:false});
eq(await refresh.refresh('crypto'),{reserved:false,written:false});
eq(await refresh.refresh('gold'),{reserved:true,written:true});
eq(await reader.read(),{...blank,gold:quote});
eq(await competitor.refresh('gold'),{reserved:false,written:false});
eq(loads,1);
const hidden=createPrivateReader({connect:connect('read'),policy:{...policy,goldDisplayApproved:false},clock});
eq(await hidden.read(),blank);
const wrong=await connect('read')();
await rejects(()=>wrong.query('SELECT mmh_board_v2112_qa.claim_source($1) AS value',['gold']));
await wrong.release();
await rejects(()=>wrong.query('BEGIN',[]));
for(const [kind,identity] of Object.entries(identities)){
 const c=new Client({...base,...identity,ssl:false,connectionTimeoutMillis:3000,statement_timeout:3000});
 c.on('error',()=>{});
 try{
  await c.connect();
  const x=(await c.query('SELECT current_user AS u,session_user AS s')).rows[0];
  eq(x,{u:identity.user,s:identity.user});
  await rejects(()=>c.query('SELECT * FROM mmh_board_v2112_qa.slot'),'42501');
  await rejects(()=>c.query("SELECT mmh_board_v2112_qa.set_policy('gold',true,144)"),'42501');
  if(kind==='read'){
   await rejects(()=>c.query("SELECT mmh_board_v2112_qa.claim_source('gold')"),'42501');
   await rejects(()=>c.query("SELECT mmh_board_v2112_qa.complete_source('gold',1,NULL)"),'42501');
  }else await rejects(()=>c.query('SELECT mmh_board_v2112_qa.read_board()'),'42501');
  // Verify actual driver command tag distinguishes failed commit.
  eq((await c.query('BEGIN')).command,'BEGIN');
  await rejects(()=>c.query('SELECT 1/0'),'22012');
  eq((await c.query('COMMIT')).command,'ROLLBACK');
  eq((await c.query('BEGIN')).command,'BEGIN');
  eq((await c.query('COMMIT')).command,'COMMIT');
 }finally{await c.end()}
}
console.log(JSON.stringify({checks,syntheticLoads:loads,realProviderRequests:0,scope:'actual pg.Client loopback TCP, separate disposable database login roles; no TLS/pooler/hosted runtime'}));

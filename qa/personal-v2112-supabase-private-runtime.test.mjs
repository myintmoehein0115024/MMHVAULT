import assert from 'node:assert/strict';
import {createPrivateReader,createPrivateRefresher} from './personal-v2112-supabase-private-runtime.mjs';
const n=1800000000000;
const q={source:'Gold API',at:n,price:1234.5};
const blank={version:1,fx:null,crypto:null,gold:null};
const policy={freeQuotaVerified:true,refreshEnabled:true,readEnabled:true,goldDisplayApproved:true};
const clock=()=>n;
let checks=0, loads=0;
const eq=(a,b)=>{assert.deepEqual(a,b);checks++};
const rejects=async(fn)=>{await assert.rejects(fn);checks++};
function fixture({ticket='1',finish=true,board={...blank,gold:q},fault='',command='COMMIT',releaseFailure=false}={}){
 const log=[]; let sessions=0;
 return {log,connect:async()=>{sessions++;return {async query(sql,args){
  log.push([sql,args]);
  if(sql===fault)throw Error('synthetic fault');
  if(sql==='COMMIT')return {command};
  if(sql.startsWith('SELECT'))return {rows:[{value:sql.includes('claim_source')?ticket:sql.includes('complete_source')?finish:board}]};
  return {command:sql};
 },async release(){log.push(['release']);if(releaseFailure)throw Error('release failure')}}},sessions:()=>sessions};
}
function build(f,p=policy,load=async()=>{loads++;f.log.push(['load']);return q}){
 return createPrivateRefresher({connect:f.connect,load,policy:p,clock});
}
let f=fixture();
eq(await build(f,{}).refresh('gold'),{reserved:false,written:false});
eq(await build(f).refresh('fx'),{reserved:false,written:false});
eq(await build(f).refresh('crypto'),{reserved:false,written:false});
eq(f.sessions(),0);eq(loads,0);
eq(await build(f).refresh('gold'),{reserved:true,written:true});
eq(f.log.map(x=>x[0]),['BEGIN','SELECT mmh_board_v2112_qa.claim_source($1) AS value','COMMIT','release','load','BEGIN','SELECT mmh_board_v2112_qa.complete_source($1,$2,$3::jsonb) AS value','COMMIT','release']);
eq(f.log[1][1],['gold']);eq(f.log[6][1],['gold',1,JSON.stringify(q)]);eq(loads,1);
f=fixture({ticket:null});eq(await build(f).refresh('gold'),{reserved:false,written:false});eq(loads,1);eq(f.sessions(),1);
for(const ticket of [undefined,0,-1,1.5,'1.5','9007199254740992',{},true]){
 f=fixture({ticket:ticket===undefined?'bad':ticket});await rejects(()=>build(f).refresh('gold'));eq(loads,1);
}
for(const fault of ['BEGIN','SELECT mmh_board_v2112_qa.claim_source($1) AS value','COMMIT']){
 f=fixture({fault});await rejects(()=>build(f).refresh('gold'));eq(loads,1);eq(f.log.some(x=>x[0]==='ROLLBACK'),true);
}
f=fixture({command:'ROLLBACK'});await rejects(()=>build(f).refresh('gold'));eq(loads,1);
f=fixture({releaseFailure:true});await rejects(()=>build(f).refresh('gold'));eq(loads,1);
for(const quote of [null,{...q,secret:'synthetic'},{...q,at:n-900000},{...q,at:n+1},{...q,price:-1}]){
 f=fixture({finish:false});eq(await build(f,policy,async()=>quote).refresh('gold'),{reserved:true,written:false});eq(f.log.find(x=>x[0].includes('complete_source'))[1],['gold',1,null]);
}
f=fixture({finish:false});eq(await build(f,policy,async()=>{throw Error('synthetic source failure')}).refresh('gold'),{reserved:true,written:false});eq(f.log.find(x=>x[0].includes('complete_source'))[1],['gold',1,null]);
f=fixture({fault:'SELECT mmh_board_v2112_qa.complete_source($1,$2,$3::jsonb) AS value'});await rejects(()=>build(f).refresh('gold'));eq(loads,2);eq(f.sessions(),2);
f=fixture({finish:'true'});await rejects(()=>build(f).refresh('gold'));eq(loads,3);
function reader(f,p=policy){return createPrivateReader({connect:f.connect,policy:p,clock})}
f=fixture();await rejects(()=>reader(f,{}).read());eq(f.sessions(),0);
eq(await reader(f).read(),{...blank,gold:q});eq(f.log.map(x=>x[0]),['BEGIN','SELECT mmh_board_v2112_qa.read_board() AS value','COMMIT','release']);
eq(await reader(f,{...policy,goldDisplayApproved:false}).read(),blank);
for(const board of [null,{}, {...blank,fx:{}},{...blank,private:'synthetic'}]){f=fixture({board});await rejects(()=>reader(f).read())}
f=fixture({board:{...blank,gold:{...q,at:n-900000}}});eq(await reader(f).read(),blank);
f=fixture({fault:'COMMIT'});await rejects(()=>reader(f).read());eq(loads,3);
console.log(JSON.stringify({checks,syntheticSourceLoads:loads,realProviderRequests:0,scope:'mock SQL client and injected source; no real driver or HTTPS'}));

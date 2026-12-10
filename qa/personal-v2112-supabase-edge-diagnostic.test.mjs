// Node Web Request/Response and mocked pg.Client only. No HTTPS/DB traffic.
import assert from 'node:assert/strict';
import {createEdgeDiagnostic} from './personal-v2112-supabase-edge-diagnostic.mjs';
const t=Date.UTC(2026,11,10,12),ref='abcdefghijklmnopqrst',host='db.'+ref+'.supabase.co',url='https://'+ref+'.supabase.co',path='/functions/v1/mmh-personal-market-edge-qa-v2112';
const proof='a'.repeat(64);
const sha=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(proof))).toString('hex');
const valid={projectRef:ref,start:t-1000,until:t+60000,proofSha256:sha,ca:'-----BEGIN CERTIFICATE-----\nSYNTHETIC-ONLY\n-----END CERTIFICATE-----',readPassword:'r'.repeat(40),refreshPassword:'s'.repeat(40)};
let checks=0;
const eq=(a,b)=>{assert.deepEqual(a,b);checks++};
function fixture({config=valid,clock=()=>t,projectUrl=()=>url,badTls=false,badRole=false,commitTag='COMMIT',failConnect=false,loadMismatch=false,failEnd=false}={}){
 let created=0,claims=0,completed=0,reads=0,closed=0,quote=null;
 const trace=[];
 class Client {
  constructor(o){created++;this.o=o;eq(o.host,host);eq(o.port,5432);eq(o.database,'postgres');eq(o.ssl.rejectUnauthorized,true);eq(o.ssl.servername,host);eq(o.ssl.ca,valid.ca);eq(o.password,o.user.includes('refresh')?valid.refreshPassword:valid.readPassword)}
  on(){}
  async connect(){if(failConnect)throw Error('sensitive synthetic failure')}
  async query(s,a=[]){
   trace.push([this.o.user,s]);
   if(s.startsWith('SELECT current_database'))return {rows:[{db:'postgres',role:badRole?'postgres':this.o.user,login:this.o.user,rolsuper:false,rolcreaterole:false,rolcreatedb:false,rolbypassrls:false,tls:!badTls}]};
   if(s==='COMMIT')return {command:commitTag};
   if(s==='ROLLBACK'||s==='BEGIN')return {command:s};
   if(s.includes('claim_source')){claims++;return {rows:[{value:claims===1?'1':null}]}}
   if(s.includes('complete_source')){completed++;quote=JSON.parse(a[2]);return {rows:[{value:true}]}}
   if(s.includes('read_board')){reads++;return {rows:[{value:{version:1,fx:null,crypto:null,gold:loadMismatch?null:quote}}]}}
   throw Error('unexpected query');
  }
  async end(){closed++;if(failEnd)throw Error('synthetic close failure')}
 }
 const handler=createEdgeDiagnostic({Client,clock,projectUrl,readConfig:()=>config===null?undefined:JSON.stringify(config)});
 const request=(opts={})=>new Request(opts.url??url+path,{method:opts.method??'POST',headers:opts.headers??{Authorization:'Bearer synthetic.jwt.fixture','X-MMH-QA-Proof':proof},...(opts.body===undefined?{}:{body:opts.body})});
 return {request,run:opts=>handler(request(opts)),counts:()=>({created,claims,completed,reads,closed}),trace};
}
for(const o of [
 {url:url+'/other'},{url:url+path+'?x=1'},{url:'http://'+ref+'.supabase.co'+path},
 {method:'GET'},{body:'{}'},{headers:{Authorization:'Bearer synthetic.jwt.fixture','X-MMH-QA-Proof':proof,Origin:'https://example.org'}},
 {headers:{Authorization:'Bearer synthetic.jwt.fixture','X-MMH-QA-Proof':proof,Cookie:'x=y'}}
]){
 const f=fixture();eq((await f.run(o)).status,404);eq(f.counts().created,0);
}
for(const o of [{headers:{}},{headers:{Authorization:'Basic xxx'}},{headers:{Authorization:'Bearer a b'}}]){
 const f=fixture();eq((await f.run(o)).status,401);eq(f.counts().created,0);
}
for(const o of [{headers:{Authorization:'Bearer synthetic.jwt.fixture'}},{headers:{Authorization:'Bearer synthetic.jwt.fixture','X-MMH-QA-Proof':'b'.repeat(64)}}]){
 const f=fixture();eq((await f.run(o)).status,403);eq(f.counts().created,0);
}
for(const c of [null,{...valid,extra:true},{...valid,projectRef:'bad'},{...valid,until:t+301000},{...valid,start:t+1},{...valid,until:t-1},{...valid,ca:''},{...valid,readPassword:valid.refreshPassword},{...valid,proofSha256:'x'},{...valid,start:Date.UTC(2026,11,10,23,59),until:Date.UTC(2026,11,11,0,1)}]){
 const f=fixture({config:c});eq((await f.run()).status,404);eq(f.counts().created,0);
}
{const f=fixture({projectUrl:()=>url+'/other'});eq((await f.run()).status,404);eq(f.counts().created,0)}
for(const opts of [{badTls:true},{badRole:true},{failConnect:true},{commitTag:'ROLLBACK'},{failEnd:true}]){
 const f=fixture(opts);const r=await f.run();eq(r.status,503);eq(await r.text(),'');eq(f.counts().completed,0);eq(f.counts().reads,0);
}
{
 const f=fixture({loadMismatch:true});eq((await f.run()).status,503);eq(f.counts().reads,1);
}
{
 const f=fixture();const r=await f.run();eq(r.status,200);eq(r.headers.get('Cache-Control'),'no-store');eq(await r.json(),{ok:true,syntheticOnly:true,commitConfirmed:true,readMatched:true,tls:true});
 eq(f.counts(),{created:3,claims:1,completed:1,reads:1,closed:3});
 eq((await f.run()).status,409);eq(f.counts(),{created:4,claims:2,completed:1,reads:1,closed:4});
}
console.log(JSON.stringify({checks,realProviderRequests:0,scope:'Node Request/Response + mocked pg.Client, no actual TLS or hosted gateway'}));

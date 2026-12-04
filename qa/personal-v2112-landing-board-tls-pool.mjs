import {diagnosticKind,safeDiagnostic} from "./personal-v2112-landing-board-diagnostics.mjs";
// QA-only factory. No dependencies loaded, secrets read, or connections opened on import.
// Inject a reviewed, pinned node-postgres Pool and staging-only configuration via a protected runner.
// This factory is not a deployment entry point. Never substitute an administrator role.
// The caller must pin the expected staging projectRef independently of credentials.
export function createQaTlsPool({Pool,projectRef,host,mode,ca,password,emit}={}){
 const role="mmh_landing_board_qa_v2112_runtime";
 if(typeof Pool!=="function"||typeof projectRef!=="string"||!/^[a-z]{20}$/.test(projectRef))throw Error("Invalid isolated QA pool configuration");
 if(typeof host!=="string"||!(mode==="direct"&&host===`db.${projectRef}.supabase.co`||mode==="session"&&/^(?:aws|gcp|azure)-\d+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(host)))throw Error("Invalid QA database host");
 if(typeof ca!=="string"||ca.length>65536||!/-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----/.test(ca))throw Error("Trusted staging CA required");
 if(typeof password!=="string"||password.length<24||password.length>256||/[\r\n\0]/.test(password))throw Error("Dedicated temporary password required");
 const config={host,port:5432,database:"postgres",user:mode==="session"?`${role}.${projectRef}`:role,password,ssl:{ca,rejectUnauthorized:true,servername:host},max:2,connectionTimeoutMillis:8000,idleTimeoutMillis:20000,query_timeout:10000,statement_timeout:8000,application_name:"mmh_landing_v2112_synthetic_qa"};
 const pool=new Pool(config);
 // Do not expose driver errors (they can include server/configuration details).
 let failed=false,closed=false;
 pool.on("error",e=>{failed=true;safeDiagnostic(emit,"pool",diagnosticKind(e))});
 return Object.freeze({
  async connect(){
   if(closed||failed)throw Error("QA pool unavailable");
   try{const client=await pool.connect();safeDiagnostic(emit,"connect","ok");return client}catch(e){failed=true;safeDiagnostic(emit,"connect",diagnosticKind(e));throw Error("QA connection failed; no automatic retry")}
  },
  async close(){
   if(closed)return;
   closed=true;
   try{await pool.end()}catch(e){safeDiagnostic(emit,"cleanup",diagnosticKind(e));throw Error("QA pool cleanup failed")}
   if(failed)throw Error("QA pool reported a connection error");
  }
 });
}

export async function runQaTlsPoolFixture(){
 let options,ended=0,handler,connections=0,passed=0,failConnect=false;
 class FakePool{
  constructor(o){options=o}
  on(name,cb){if(name==="error")handler=cb}
  async connect(){connections++;if(failConnect)throw Error("private mock detail");return {release(){}}}
  async end(){ended++}
 }
 const projectRef="abcdefghijklmnopqrst",host=`db.${projectRef}.supabase.co`;
 const cfg={Pool:FakePool,projectRef,host,mode:"direct",ca:"-----BEGIN CERTIFICATE-----\nmock\n-----END CERTIFICATE-----",password:"synthetic-placeholder-only-0123456"};
 const check=(x)=>{if(!x)throw Error("TLS pool fixture failed");passed++};
 const reject=async fn=>{try{await fn();return false}catch{return true}};
 let p=createQaTlsPool(cfg);
 check(options.user==="mmh_landing_board_qa_v2112_runtime"&&options.ssl.rejectUnauthorized===true&&options.ssl.servername===host&&options.ssl.ca===cfg.ca&&options.max===2&&options.port===5432);
 check(options.connectionTimeoutMillis===8000&&options.query_timeout===10000&&options.statement_timeout===8000);
 await p.connect();await p.close();check(ended===1&&connections===1&&await reject(()=>p.connect()));
 p=createQaTlsPool({...cfg,mode:"session",host:"aws-0-ap-northeast-2.pooler.supabase.com"});
 check(options.user===`mmh_landing_board_qa_v2112_runtime.${projectRef}`&&options.port===5432&&options.ssl.rejectUnauthorized);
 await p.close();
 for(const bad of [{host:"example.org"},{mode:"transaction"},{ca:""},{password:"short"},{host:"db.other.supabase.co"},{projectRef:"wrong"}])check(await reject(()=>createQaTlsPool({...cfg,...bad})));
 p=createQaTlsPool(cfg);failConnect=true;check(await reject(()=>p.connect())&&await reject(()=>p.connect()));check(await reject(()=>p.close()));
 failConnect=false;p=createQaTlsPool(cfg);handler();check(await reject(()=>p.connect())&&await reject(()=>p.close()));
 return {passed};
}

export async function warmQaPool(pool,emit){
 const results=await Promise.allSettled([pool.connect(),pool.connect()]);
 const clients=results.filter(x=>x.status==="fulfilled").map(x=>x.value);
 const ok=clients.length===2&&clients[0]!==clients[1];
 for(const client of new Set(clients))client.release(!ok);
 safeDiagnostic(emit,"warmup",ok?"ok":"failed");
 if(!ok)throw Error("Two client warmup failed; no automatic retry");
}
export async function runWarmupFixture(){
 let calls=0,releases=[];const clients=[{release:x=>releases.push(x)},{release:x=>releases.push(x)}];const events=[];
 await warmQaPool({connect:async()=>clients[calls++]},x=>events.push(x));
 if(calls!==2||releases.length!==2||releases.some(Boolean)||events[0].kind!=="ok")throw Error("Warmup fixture failed");
 calls=0;releases=[];let failed=false;
 try{await warmQaPool({connect:async()=>{if(calls++===1)throw Error("private");return clients[0]}},x=>events.push(x))}catch{failed=true}
 if(!failed||calls!==2||releases.length!==1||releases[0]!==true||events[1].kind!=="failed")throw Error("Warmup failure fixture failed");
 calls=0;releases=[];failed=false;
 try{await warmQaPool({connect:async()=>{calls++;return clients[0]}})}catch{failed=true}
 if(!failed||calls!==2||releases.length!==1||releases[0]!==true)throw Error("Distinct clients fixture failed");
 return {passed:3};
}

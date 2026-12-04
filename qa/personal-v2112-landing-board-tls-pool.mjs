// QA-only factory. No dependencies loaded, secrets read, or connections opened on import.
// Inject a reviewed, pinned node-postgres Pool and staging-only configuration via a protected runner.
// This factory is not a deployment entry point. Never substitute an administrator role.
// The caller must pin the expected staging projectRef independently of credentials.
export function createQaTlsPool({Pool,projectRef,host,mode,ca,password}={}){
 const role="mmh_landing_board_qa_v2112_runtime";
 if(typeof Pool!=="function"||typeof projectRef!=="string"||!/^[a-z]{20}$/.test(projectRef))throw Error("Invalid isolated QA pool configuration");
 if(typeof host!=="string"||!(mode==="direct"&&host===`db.${projectRef}.supabase.co`||mode==="session"&&/^(?:aws|gcp|azure)-\d+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(host)))throw Error("Invalid QA database host");
 if(typeof ca!=="string"||ca.length>65536||!/-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----/.test(ca))throw Error("Trusted staging CA required");
 if(typeof password!=="string"||password.length<24||password.length>256||/[\r\n\0]/.test(password))throw Error("Dedicated temporary password required");
 const config={host,port:5432,database:"postgres",user:mode==="session"?`${role}.${projectRef}`:role,password,ssl:{ca,rejectUnauthorized:true,servername:host},max:2,connectionTimeoutMillis:1500,idleTimeoutMillis:1000,query_timeout:6000,statement_timeout:5000,application_name:"mmh_landing_v2112_synthetic_qa"};
 const pool=new Pool(config);
 // Do not expose driver errors (they can include server/configuration details).
 let failed=false,closed=false;
 pool.on("error",()=>{failed=true});
 return Object.freeze({
  async connect(){
   if(closed||failed)throw Error("QA pool unavailable");
   try{return await pool.connect()}catch{failed=true;throw Error("QA connection failed; no automatic retry")}
  },
  async close(){
   if(closed)return;
   closed=true;
   try{await pool.end()}catch{throw Error("QA pool cleanup failed")}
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
 check(options.connectionTimeoutMillis===1500&&options.query_timeout===6000&&options.statement_timeout===5000);
 await p.connect();await p.close();check(ended===1&&connections===1&&await reject(()=>p.connect()));
 p=createQaTlsPool({...cfg,mode:"session",host:"aws-0-ap-northeast-2.pooler.supabase.com"});
 check(options.user===`mmh_landing_board_qa_v2112_runtime.${projectRef}`&&options.port===5432&&options.ssl.rejectUnauthorized);
 await p.close();
 for(const bad of [{host:"example.org"},{mode:"transaction"},{ca:""},{password:"short"},{host:"db.other.supabase.co"},{projectRef:"wrong"}])check(await reject(()=>createQaTlsPool({...cfg,...bad})));
 p=createQaTlsPool(cfg);failConnect=true;check(await reject(()=>p.connect())&&await reject(()=>p.connect()));check(await reject(()=>p.close()));
 failConnect=false;p=createQaTlsPool(cfg);handler();check(await reject(()=>p.connect())&&await reject(()=>p.close()));
 return {passed};
}

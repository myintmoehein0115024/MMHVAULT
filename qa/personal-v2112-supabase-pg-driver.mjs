// Undeployed driver adapter candidate; no network or credentials on import.
// Each transaction uses a fresh physical pg.Client, not a shared pool.
// Only loopback fixture mode is currently permitted; hosted TLS mode requires
// separate exact endpoint/identity/credential review and approval.
const roles=Object.freeze({refresh:'mmh_board_v2112_refresh_login_qa',read:'mmh_board_v2112_read_login_qa'});
const allowed=Object.freeze({
 refresh:new Set(['BEGIN','COMMIT','ROLLBACK','SELECT mmh_board_v2112_qa.claim_source($1) AS value','SELECT mmh_board_v2112_qa.complete_source($1,$2,$3::jsonb) AS value']),
 read:new Set(['BEGIN','COMMIT','ROLLBACK','SELECT mmh_board_v2112_qa.read_board() AS value'])
});
export function createQaPgConnector({Client,kind,host,port,database,user,password,fixtureOnly=false}={}){
 if(fixtureOnly!==true||host!=='127.0.0.1'||database!=='mmh_v2112_driver_qa'||!Object.hasOwn(roles,kind)||user!==roles[kind]||!Number.isInteger(port)||port<1||port>65535||typeof password!=='string'||password.length<24||typeof Client!=='function')throw Error('closed connection policy');
 return async()=>{
  const c=new Client({host,port,database,user,password,ssl:false,connectionTimeoutMillis:3000,statement_timeout:3000,query_timeout:4000,application_name:'mmh_board_v2112_disposable_qa'});
  let broken=false,closed=false;
  // Never log driver error text or secrets; fail closed on socket errors.
  c.on('error',()=>{broken=true});
  const close=async()=>{if(!closed){closed=true;await c.end()}};
  try{
   await c.connect();
   const r=await c.query("SELECT current_database() AS db,current_user AS role,session_user AS login,rolsuper,rolcreaterole,rolcreatedb,rolbypassrls FROM pg_roles WHERE rolname=current_user");
   const x=r.rows?.[0];
   if(r.rows?.length!==1||x?.db!==database||x.role!==user||x.login!==user||x.rolsuper!==false||x.rolcreaterole!==false||x.rolcreatedb!==false||x.rolbypassrls!==false||broken)throw Error('unexpected database identity');
   return Object.freeze({async query(sql,args){
    if(closed||broken||!allowed[kind].has(sql)||!Array.isArray(args))throw Error('closed query policy');
    return c.query(sql,args);
   },async release(){await close();if(broken)throw Error('connection unhealthy')}});
  }catch{try{await close()}catch{}throw Error('database connection refused')}
 };
}

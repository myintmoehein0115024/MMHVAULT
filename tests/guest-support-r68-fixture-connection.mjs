// R68: offline candidate; no driver, credentials, role DDL, live route or deployment.
// Existing roles remain NOLOGIN. Future separate short-lived role requires independent approval.
// Project binding is a fixture assertion only; a real driver must verify the staging endpoint and TLS certificate.
// Strict outside-function check may reject inherited PUBLIC grants; do not relax or revoke shared grants automatically.
const ROLE="mmh_guest_fixture_r68",PROJECT="ldivswlhtgmznzwhzsoi";
const OPS=Object.freeze({
  "active": [
    "select mmh_guest_support_r4.active_guest($1) as id",
    1,
    "active_guest(text)"
  ],
  "claim": [
    "select mmh_guest_support_r4.claim_challenge($1) as ok",
    1,
    "claim_challenge(text)"
  ],
  "history": [
    "select * from mmh_guest_support_r4.history($1)",
    1,
    "history(text)"
  ],
  "photo": [
    "select * from mmh_guest_support_r4.read_photo($1,$2::uuid)",
    2,
    "read_photo(text, uuid)"
  ],
  "resume": [
    "select mmh_guest_support_r4.resume_guest($1) as id",
    1,
    "resume_guest(text)"
  ],
  "revoke": [
    "select mmh_guest_support_r4.revoke_guest($1)",
    1,
    "revoke_guest(text)"
  ],
  "send": [
    "select mmh_guest_support_r4.send_guest($1,$2,$3,$4,$5::text[],$6::bytea[]) as id",
    6,
    "send_guest(text, text, text, text, text[], bytea[])"
  ],
  "start": [
    "select mmh_guest_support_r4.start_guest($1,$2,$3) as id",
    3,
    "start_guest(text, text, text)"
  ],
  "rate": [
    "select mmh_guest_support_r4.take_rate('verify',$1) as ok",
    1,
    "take_rate(text, text)"
  ]
});
const PROBE="select current_user::text as role,session_user::text as login,current_database()::text as database,\nnot(r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication or r.rolinherit) as restricted,\nr.rolcanlogin as can_login,not exists(select 1 from pg_auth_members m where m.member=r.oid) as no_membership,\ncoalesce(r.rolvaliduntil>clock_timestamp() and r.rolvaliduntil<=clock_timestamp()+interval '1 hour',false) as finite_expiry,\nexists(select 1 from pg_stat_ssl where pid=pg_backend_pid() and ssl) as tls,\narray(select p.proname||'('||oidvectortypes(p.proargtypes)||')' from pg_proc p where p.pronamespace='mmh_guest_support_r4'::regnamespace and has_function_privilege(current_user,p.oid,'EXECUTE') order by 1) as functions,\n(select count(*)::int from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname not in ('pg_catalog','information_schema') and n.nspname not like 'pg_toast%' and n.nspname not like 'pg_temp_%' and c.relkind in ('r','p','v','m','f') and has_schema_privilege(current_user,n.oid,'USAGE') and (has_table_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') or has_any_column_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))) as direct_relations,\n(select count(*)::int from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname not in ('pg_catalog','information_schema','mmh_guest_support_r4') and n.nspname not like 'pg_toast%' and n.nspname not like 'pg_temp_%' and has_schema_privilege(current_user,n.oid,'USAGE') and has_function_privilege(current_user,p.oid,'EXECUTE')) as outside_functions\nfrom pg_roles r where r.rolname=current_user";
const signatures=Object.freeze(Object.values(OPS).map(x=>x[2]).sort());
export function createFixtureQuery({fixtureOnly=false,project,connect}={}){
 if(fixtureOnly!==true||project!==PROJECT||typeof connect!=='function')return async()=>{throw Error("fixture_closed")};
 return async(sql,args=[])=>{
  const op=Object.values(OPS).find(v=>v[0]===sql);
  if(!op||!Array.isArray(args)||args.length!==op[1])throw Error("operation_denied");
  let c,ok=false;
  try{
   c=await connect();
   if(typeof c?.query!=='function'||typeof c?.close!=='function')throw Error("connection_boundary");
   const read=await c.query(PROBE,[]);
   const g=read?.rows?.length===1?read.rows[0]:null;
   if(!g||g.role!==ROLE||g.login!==ROLE||g.database!=="postgres"||g.restricted!==true||g.can_login!==true||g.no_membership!==true||g.finite_expiry!==true||g.tls!==true||g.direct_relations!==0||g.outside_functions!==0||!Array.isArray(g.functions)||JSON.stringify([...g.functions].sort())!==JSON.stringify(signatures))throw Error("role_boundary");
   const result=await c.query(sql,args);if(!Array.isArray(result?.rows))throw Error("invalid_result");
   ok=true;return result;
  }finally{if(typeof c?.close==="function")await c.close({discard:!ok})}
 };
}
export async function runFixture(){
 let checks=0,opened=0,closed=0,executed=0,discarded=0,rows=[],guest=null;
 const ck=(v,msg)=>{if(!v)throw Error(msg);checks++};
 const denied=async(fn,code)=>{let got;try{await fn()}catch(e){got=e.message}ck(got===code,"expected "+code+" got "+got)};
 const base={role:ROLE,login:ROLE,database:"postgres",restricted:true,can_login:true,no_membership:true,finite_expiry:true,tls:true,direct_relations:0,outside_functions:0,functions:[...signatures]};
 let meta={...base};
 const hash="a".repeat(64),other="b".repeat(64),gid="12345678-1234-4234-8234-123456789abc";
 const connect=async()=>{opened++;return {
  async query(sql,args){
   if(sql===PROBE)return {rows:[meta]};
   executed++;
   if(sql===OPS.start[0]){guest={hash:args[0],email:args[1],id:gid};return {rows:[{id:gid}]}}
   if(sql===OPS.send[0]){if(args[0]!==guest?.hash)throw Error("verification_required");rows.push({side:"guest",body:args[3]});return {rows:[{id:gid}]}}
   if(sql===OPS.history[0]){if(args[0]!==guest?.hash)throw Error("verification_required");return {rows:rows.map(x=>({...x}))}}
   if(sql===OPS.revoke[0]){if(args[0]===guest?.hash)guest=null;return {rows:[]}}
   throw Error("unimplemented_fixture_operation");
  },
  async close({discard}){closed++;if(discard)discarded++}
 }};
 const q=createFixtureQuery({fixtureOnly:true,project:PROJECT,connect});
 const call=(op,args)=>q(OPS[op][0],args);
 await denied(()=>createFixtureQuery({project:PROJECT,connect})(OPS.history[0],[hash]),"fixture_closed");
 await denied(()=>createFixtureQuery({fixtureOnly:true,project:"production",connect})(OPS.history[0],[hash]),"fixture_closed");
 ck(opened===0,"closed must not connect");
 await denied(()=>q("select * from public.mmh_admin_guest_list_r49(100)",[]),"operation_denied");
 await denied(()=>q(OPS.history[0],[]),"operation_denied");
 await denied(()=>q(OPS.history[0]+"; select 1",[hash]),"operation_denied");
 ck(opened===0,"denied SQL must not connect");
 for(const patch of [{role:"postgres"},{login:"postgres"},{database:"other"},{restricted:false},{can_login:false},{no_membership:false},{finite_expiry:false},{tls:false},{direct_relations:1},{outside_functions:1},{functions:signatures.slice(1)},{functions:[...signatures.slice(1),"staff_guest_list(integer, timestamp with time zone)"]},{functions:[...signatures,"purge()"]}]){
  meta={...base,...patch};await denied(()=>call("history",[hash]),"role_boundary");
 }
 ck(executed===0,"failed probes must not execute operations");ck(opened===closed&&discarded===opened,"failed checkouts must be discarded");
 meta={...base};
 ck((await call("start",[hash,"fixture@example.invalid","Fixture"])).rows[0].id===gid,"guest start");
 ck((await call("send",[hash,"fixture-request-1","c".repeat(64),"Hello",[],[]])).rows[0].id===gid,"guest send");
 // Mock the pre-existing R49 admin boundary; this is not real MFA or REST authorization.
 const admin=async(actor,rpc,args)=>{
  if(!actor?.authenticated||actor.anonymous!==false||actor.aal!=="aal2"||actor.admin!==true||actor.validSession!==true)throw Error("admin_denied");
  if(rpc==="mmh_admin_guest_list_r49")return guest?[{id:guest.id,email:guest.email}]:[];
  if(args[0]!==guest?.id)throw Error("not_found");
  if(rpc==="mmh_admin_guest_reply_r49"){rows.push({side:"staff",body:args[2]});return {ok:true}}
  throw Error("admin_denied");
 };
 const actor={authenticated:true,anonymous:false,aal:"aal2",admin:true,validSession:true};
 await denied(()=>admin({...actor,aal:"aal1"},"mmh_admin_guest_reply_r49",[gid,gid,"Denied"]),"admin_denied");
 await denied(()=>admin({...actor,admin:false},"mmh_admin_guest_list_r49",[]),"admin_denied");
 await denied(()=>admin({...actor,validSession:false},"mmh_admin_guest_list_r49",[]),"admin_denied");
 ck((await admin(actor,"mmh_admin_guest_list_r49",[]))[0].email==="fixture@example.invalid","admin list mock");
 ck((await admin(actor,"mmh_admin_guest_reply_r49",[gid,gid,"Reply"])).ok===true,"admin reply mock");
 const history=(await call("history",[hash])).rows;ck(history.length===2&&history[0].side==="guest"&&history[1].side==="staff"&&history[1].body==="Reply","bidirectional fixture");
 await denied(()=>call("history",[other]),"verification_required");
 await call("revoke",[hash]);await denied(()=>call("history",[hash]),"verification_required");
 ck(opened===closed,"all checkouts closed");
 return {checks,fixtureOnly:true,realDatabase:false,realMfa:false,network:false,opened,closed,executed,discarded};
}

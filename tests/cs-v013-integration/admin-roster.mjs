// Staging-only roster adapter. Uses existing Admin role; no grants, login or route.
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const pos=x=>Number.isSafeInteger(x)&&x>0&&x<2147483647;
const principal=x=>x?.verified===true&&x.active===true&&x.aal===2&&uuid(x.id);
const deny=()=>({ok:false,error:'admin_roster_unavailable'});
const guard="SELECT current_user::text AS role, session_user::text AS login, NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication OR rolinherit) AS restricted, NOT EXISTS(SELECT 1 FROM pg_roles x WHERE x.oid<>r.oid AND pg_has_role(r.oid,x.oid,'MEMBER')) AS isolated, EXISTS(SELECT 1 FROM pg_stat_ssl WHERE pid=pg_backend_pid() AND ssl) AS tls FROM pg_roles r WHERE rolname=current_user";
const listSql=`WITH allowed AS (SELECT 1 FROM cs_v013_chat_integration.control c WHERE c.singleton AND c.enabled AND EXISTS(SELECT 1 FROM cs_v013_chat_integration.admin a WHERE a.id=$1::uuid AND a.active AND a.aal=2)) SELECT s.id::text AS id,s.account,s.enabled,s.epoch,s.credential_revision,s.reset_pending FROM allowed LEFT JOIN LATERAL (SELECT id,account,enabled,epoch,credential_revision,reset_pending FROM cs_v013_chat_integration.staff WHERE ($2::uuid IS NULL OR id>$2::uuid) ORDER BY id LIMIT $3::integer) s ON true ORDER BY s.id`;
const fields='account,credential_revision,enabled,epoch,id,reset_pending';
const validRow=r=>r&&Object.keys(r).sort().join(',')===fields&&uuid(r.id)&&typeof r.account==='string'&&/^[a-z0-9][a-z0-9_-]{1,31}$/.test(r.account)&&typeof r.enabled==='boolean'&&pos(r.epoch)&&Number.isSafeInteger(r.credential_revision)&&r.credential_revision>=0&&r.credential_revision<2147483647&&typeof r.reset_pending==='boolean';
export function createAdminRoster({enabled=false,approvedAdmin=false,reviewedIsolation=false,verifyAdmin,connect}={}){
 const ready=enabled===true&&approvedAdmin===true&&reviewedIsolation===true&&typeof verifyAdmin==='function'&&typeof connect==='function';
 return async function list(input,context){
  if(!ready||!input||Object.keys(input).sort().join(',')!=='after,limit'||!(input.after===null||uuid(input.after))||!Number.isInteger(input.limit)||input.limit<1||input.limit>20)return deny();
  let c,phase='none',result,verifiedAdminId;
  try{
   const admin=await verifyAdmin(context);if(!principal(admin))return deny();verifiedAdminId=admin.id;
   c=await connect();if(typeof c?.query!=='function'||typeof c.close!=='function')throw Error('connection');
   phase='opening';if((await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY',[]))?.command!=='BEGIN')throw Error('begin');phase='open';
   await c.query("SET LOCAL lock_timeout='2s'",[]);await c.query("SET LOCAL statement_timeout='5s'",[]);await c.query('SET LOCAL search_path=pg_catalog',[]);
   const g=(await c.query(guard,[]))?.rows;if(g?.length!==1||g[0].role!=='cs_v013_admin_worker'||g[0].login!=='cs_v013_admin_worker'||g[0].restricted!==true||g[0].isolated!==true||g[0].tls!==true)throw Error('guard');
   const rows=(await c.query(listSql,[admin.id,input.after,input.limit+1]))?.rows;
   if(!Array.isArray(rows)||!rows.length||rows.length>input.limit+1)throw Error('denied');
   const empty=rows.length===1&&Object.keys(rows[0]).sort().join(',')===fields&&Object.values(rows[0]).every(v=>v===null);
   let previous=input.after;const items=[];
   if(!empty)for(const row of rows){if(!validRow(row)||(previous!==null&&row.id<=previous))throw Error('row');previous=row.id;items.push({id:row.id,account:row.account,enabled:row.enabled,epoch:row.epoch,revision:row.credential_revision,resetPending:row.reset_pending})}
   const more=items.length>input.limit;if(more)items.pop();
   phase='committing';if((await c.query('COMMIT',[]))?.command!=='COMMIT')throw Error('commit');phase='committed';
   result={ok:true,items,next:more?items.at(-1).id:null};
  }catch{if(phase==='open')try{await c.query('ROLLBACK',[])}catch{}return deny()}
  finally{if(c)try{await c.close({discard:phase!=='committed'})}catch{return deny()}}
  // Recheck the exact Admin before releasing account metadata. No cached principal.
  try{const current=await verifyAdmin(context);if(!principal(current)||current.id!==verifiedAdminId) return deny();return result}catch{return deny()}
 };
}

// Private PostgreSQL fixture adapter candidate, default closed. No network/driver dependency.
// Requires separately approved dedicated LOGIN role, RLS policies and least-privilege grants.
// Inject connect() returning a fresh authenticated TLS client, query(sql,params), close({discard}).
// Never use postgres, service_role, a shared app connection, or expose this module over HTTP.
function createPgCredentialStore({enabled=false,isolated=false,connect}={}){
 const ready=enabled===true&&isolated===true&&typeof connect==='function';
 const role='cs_v013_credential_worker',schema='cs_v013_credential_fixture';
 const deny=()=>{throw Error('credential_store_unavailable')};
 const valid=x=>x&&['derive','verify'].includes(x.operation)&&['actor','subject','permit'].every(k=>typeof x[k]==='string'&&x[k].length>0&&x[k].length<=64)&&Number.isSafeInteger(x.epoch)&&x.epoch>0&&Number.isSafeInteger(x.revision)&&x.revision>0;
 const bind=x=>[x.permit,x.actor,x.subject,x.operation,x.revision,x.epoch];
 const one=r=>{if(!r||!Array.isArray(r.rows)||r.rows.length!==1)deny();return r.rows[0]};
 const roleSql="SELECT current_user::text AS role, session_user::text AS login, NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication) AS restricted, NOT EXISTS (SELECT 1 FROM pg_roles p WHERE p.oid<>r.oid AND pg_has_role(r.oid,p.oid,'MEMBER')) AS no_membership FROM pg_roles r WHERE rolname=current_user";
 const checkRole=async c=>{const x=one(await c.query(roleSql,[]));if(x.role!==role||x.login!==role||x.restricted!==true||x.no_membership!==true)deny()};
 async function tx(run){
  if(!ready)deny();let c=null,stage='none',discard=false;
  try{
   c=await connect();if(!c||typeof c.query!=='function'||typeof c.close!=='function')deny();
   await c.query('BEGIN',[]);stage='open';
   await c.query("SET LOCAL lock_timeout='2s'; SET LOCAL statement_timeout='5s'",[]);
   await checkRole(c);
   const result=await run(c);stage='committing';
   await c.query('COMMIT',[]);stage='committed';return result;
  }catch{
   discard=true;
   // If COMMIT response is lost, outcome is unknown. Do not retry, rollback or promote to success.
   if(stage==='open')try{await c.query('ROLLBACK',[])}catch{}
   deny();
  }finally{if(c&&typeof c.close==='function')try{await c.close({discard:discard||stage!=='committed'})}catch{/* connection disposal must be guaranteed by real driver */}}
 }
 const token=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v)&&'AEIMQUYcgkosw048'.includes(v[42]);
 const recordOk=(r,revision)=>r&&Object.keys(r).sort().join(',')==='algorithm,digest,revision,salt'&&r.algorithm==='scrypt-v1'&&r.revision===revision&&token(r.salt)&&token(r.digest);
 const permitWhere="p.id=$1 AND p.actor=$2 AND p.staff_id=$3 AND p.kind=$4 AND p.revision=$5 AND p.epoch=$6";
 const checkBinding=x=>{if(!valid(x))deny()};
 async function reserve(x){
  checkBinding(x);
  return tx(async c=>{
   const p=bind(x);const state=one(await c.query("SELECT "+schema+".reserve($2,$3,$4,$1,$6,$5,floor(extract(epoch FROM clock_timestamp())/60)::bigint,clock_timestamp()) AS state",p)).state;
   if(state!=='reserved')return {state:'denied'};
   if(x.operation==='derive')return {state:'reserved'};
   const row=one(await c.query("SELECT c.algorithm,c.revision,translate(rtrim(encode(c.salt,'base64'),'='),'+/','-_') AS salt,translate(rtrim(encode(c.digest,'base64'),'='),'+/','-_') AS digest FROM "+schema+".credential c JOIN "+schema+".permit p ON p.staff_id=c.staff_id AND p.revision=c.revision WHERE "+permitWhere+" AND p.state='reserved'",p));
   if(!recordOk(row,x.revision))deny();return {state:'reserved',record:row};
  });
 }
 async function claim(x){checkBinding(x);return tx(async c=>{
  const p=bind(x);
  // Original fixture claim lacks an epoch argument; independently check exact reservation binding.
  const match=one(await c.query("SELECT EXISTS(SELECT 1 FROM "+schema+".permit p WHERE "+permitWhere+") AS ok",p));
  if(match.ok!==true)return 'denied';
  const state=one(await c.query("SELECT "+schema+".claim($1,$2,$3,$4,$5,clock_timestamp()) AS state",p.slice(0,5))).state;
  return state==='claimed'?'claimed':'denied';
 })}
 async function revalidate(x){checkBinding(x);return tx(async c=>one(await c.query("SELECT EXISTS(SELECT 1 FROM "+schema+".permit p JOIN "+schema+".staff s ON s.id=p.staff_id WHERE "+permitWhere+" AND p.state='claimed' AND p.claim_deadline>clock_timestamp() AND s.epoch=p.epoch AND ((p.kind='derive' AND s.pending AND NOT s.enabled AND s.credential_revision+1=p.revision AND EXISTS(SELECT 1 FROM "+schema+".admin a WHERE a.id=p.actor AND a.active AND a.aal=2)) OR (p.kind='verify' AND NOT s.pending AND s.enabled AND s.credential_revision=p.revision))) AS ok",bind(x))).ok===true)}
 async function finish(x,result){
  checkBinding(x);
  if(!result||typeof result.success!=='boolean'||(x.operation==='derive'&&result.success?!recordOk(result.record,x.revision):result.record!==null))deny();
  return tx(async c=>{
   const p=bind(x);
   if(one(await c.query("SELECT EXISTS(SELECT 1 FROM "+schema+".permit p WHERE "+permitWhere+" AND p.state='claimed') AS ok",p)).ok!==true)return 'denied';
   const value=result.record;
   const state=one(await c.query("SELECT "+schema+".finish($1,$2,$3,$4,$5,clock_timestamp(),$6,decode(translate($7,'-_','+/')||'=','base64'),decode(translate($8,'-_','+/')||'=','base64')) AS state",[...p.slice(0,5),result.success,value?.salt??null,value?.digest??null])).state;
   return ['saved','password-verified-only'].includes(state)?state:'denied';
  });
 }
 // Read-only recovery. A claimed/unknown operation must NOT be retried or automatically unlocked.
 async function status(x){checkBinding(x);return tx(async c=>{
  const row=one(await c.query("SELECT coalesce((SELECT p.state FROM "+schema+".permit p WHERE "+permitWhere+"),'unknown') AS state",bind(x)));
  return ['reserved','claimed','done','aborted','expired'].includes(row.state)?row.state:'unknown';
 })}
 return Object.freeze({reserve,claim,revalidate,finish,status});
}
async function regressionPgAdapter(){
 const tests=[],check=(n,v)=>{if(!v)throw Error(n);tests.push(n)};
 const role='cs_v013_credential_worker';let roleRow={role,login:role,restricted:true,no_membership:true},calls=[],closes=[],opens=0,failCommit=false,failWork=false,reserveState='reserved',status='claimed',match=true,record={algorithm:'scrypt-v1',revision:1,salt:'A'.repeat(43),digest:'E'.repeat(43)};
 const connect=async()=>{opens++;return {query:async(sql,args)=>{calls.push({sql,args});if(sql==='COMMIT'&&failCommit)throw Error('lost');if(sql.includes('FROM pg_roles r WHERE'))return {rows:[roleRow]};if(sql.includes('.reserve(')){if(failWork)throw Error('SQL');return {rows:[{state:reserveState}]}}if(sql.includes('c.algorithm,c.revision'))return {rows:[record]};if(sql.includes('.claim('))return {rows:[{state:'claimed'}]};if(sql.includes('.finish('))return {rows:[{state:'saved'}]};if(sql.includes('coalesce((SELECT p.state'))return {rows:[{state:status}]};if(sql.includes('SELECT EXISTS'))return {rows:[{ok:match}]};return {rows:[]}},close:async opts=>closes.push(opts)}};
 const s=createPgCredentialStore({enabled:true,isolated:true,connect}),b={operation:'derive',subject:'demo-a',actor:'admin-demo',permit:'permit-one',epoch:1,revision:1};
 const rejected=async f=>{try{await f();return false}catch(e){return e.message==='credential_store_unavailable'}};
 check('default closed before connection',await rejected(()=>createPgCredentialStore().reserve(b))&&opens===0);
 check('isolation required',await rejected(()=>createPgCredentialStore({enabled:true,connect}).reserve(b))&&opens===0);
 check('invalid binding denied before connection',await rejected(()=>s.reserve({...b,epoch:0}))&&opens===0);
 check('reservation commit', (await s.reserve(b)).state==='reserved'&&calls.at(-1).sql==='COMMIT');
 check('role check before operation',calls.findIndex(x=>x.sql.includes('FROM pg_roles r WHERE'))<calls.findIndex(x=>x.sql.includes('.reserve(')));
 check('server clock only',calls.some(x=>x.sql.includes('clock_timestamp()')&&x.args.length===6));
 check('normal connection closed',closes.at(-1).discard===false);
 check('verify snapshot only', (await s.reserve({...b,operation:'verify'})).record.digest===record.digest);
 check('claim independent connection',await s.claim(b)==='claimed'&&opens===3);
 check('revalidation',await s.revalidate(b)===true);
 check('finish',await s.finish(b,{success:true,record})==='saved');
 check('recovery status read only',await s.status(b)==='claimed');
 check('no recovery write',calls.filter(x=>x.sql.includes('.finish(')).length===1);
 check('malformed record',await rejected(()=>s.finish(b,{success:true,record:{...record,salt:'bad'}})));
 roleRow={...roleRow,restricted:false};check('privileged role blocked',await rejected(()=>s.reserve(b))&&calls.at(-1).sql==='ROLLBACK');roleRow={...roleRow,restricted:true};
 roleRow={...roleRow,login:'postgres'};check('set role from admin blocked',await rejected(()=>s.reserve(b)));roleRow={...roleRow,login:role};
 roleRow={...roleRow,no_membership:false};check('other role membership blocked',await rejected(()=>s.reserve(b)));roleRow={...roleRow,no_membership:true};
 failCommit=true;let start=calls.length;check('lost commit fails closed',await rejected(()=>s.reserve(b)));check('no rollback after uncertain commit',calls.slice(start).filter(x=>x.sql==='COMMIT').length===1&&!calls.slice(start).some(x=>x.sql==='ROLLBACK')&&closes.at(-1).discard);failCommit=false;
 failWork=true;start=calls.length;check('work failure rolls back once',await rejected(()=>s.reserve(b))&&calls.slice(start).filter(x=>x.sql==='ROLLBACK').length===1);failWork=false;
 reserveState='busy';check('busy denied', (await s.reserve(b)).state==='denied');reserveState='reserved';
 match=false;check('wrong epoch binding blocks claim',await s.claim(b)==='denied');match=true;
 status='done';check('committed readback never implies auth',await s.status(b)==='done');
 const hostile={...b,subject:"demo-x' OR 1=1"};start=calls.length;await s.reserve(hostile);check('parameterized binding',calls.slice(start).some(x=>x.args.includes(hostile.subject))&&!calls.slice(start).some(x=>x.sql.includes(hostile.subject)));
 return {passed:tests.length,tests};
}
export {createPgCredentialStore,regressionPgAdapter};

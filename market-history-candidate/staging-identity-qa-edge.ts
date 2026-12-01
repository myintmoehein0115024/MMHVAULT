// Offline deployment template: closed by default. Never deploy to production.
// Exact-run capability, expiry and marker must be injected only in an approved staging deployment.
import {createClient} from 'npm:@supabase/supabase-js@2.95.0';
import postgres from 'npm:postgres@3.4.7';
import {runStagingIdentityQa} from './staging-identity-qa-runner.mjs';
const PROJECT='ldivswlhtgmznzwhzsoi', ORIGIN='https://'+PROJECT+'.supabase.co';
const EXPIRY=0, CAPABILITY_DIGEST='', RUN_ID='';
let invoked=false;
const reply=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const uid=(s:unknown)=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
Deno.serve(async req=>{
 if(req.method!=='POST'||invoked||Date.now()>=EXPIRY||!CAPABILITY_DIGEST||!/^mmh-market-qa-[a-f0-9]{32}$/.test(RUN_ID))return reply(404,{status:'closed'});
 const cap=req.headers.get('X-Market-QA-Capability')||'';
 if(!/^[a-f0-9]{64}$/.test(cap))return reply(403,{status:'forbidden'});
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(cap))),b=>b.toString(16).padStart(2,'0')).join('');
 let diff=0;for(let i=0;i<64;i++)diff|=digest.charCodeAt(i)^CAPABILITY_DIGEST.charCodeAt(i);
 if(diff||invoked||Date.now()>=EXPIRY)return reply(403,{status:'forbidden'});
 invoked=true;
 let sql:ReturnType<typeof postgres>|null=null;
 try{
  const url=Deno.env.get('SUPABASE_URL'),adminKey=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),anonKey=Deno.env.get('SUPABASE_ANON_KEY'),dbUrl=Deno.env.get('SUPABASE_DB_URL');
  if(url!==ORIGIN||!adminKey||!anonKey||!dbUrl)return reply(503,{status:'staging-config-unavailable'});
  const db=new URL(dbUrl);
  if(!['postgres:','postgresql:'].includes(db.protocol)||db.hostname!=='db.'+PROJECT+'.supabase.co'||db.pathname!=='/postgres')return reply(503,{status:'staging-db-unavailable'});
  const safeFetch:typeof fetch=(input,init)=>{
   const target=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url);
   if(target.origin!==ORIGIN||!target.pathname.startsWith('/auth/v1/'))throw Error('outside QA auth scope');
   return fetch(input,{...init,redirect:'error',signal:AbortSignal.timeout(7000)});
  };
  const opts={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:safeFetch}};
  const admin=createClient(ORIGIN,adminKey,opts),client=createClient(ORIGIN,anonKey,opts);
  sql=postgres(dbUrl,{max:1,connect_timeout:5,idle_timeout:5,ssl:'require',connection:{statement_timeout:5000}});
  const query=sql;
  const email=RUN_ID+'@example.invalid',password=crypto.randomUUID()+crypto.randomUUID()+'!aA9';
  let createdId:string|null=null,accessToken:string|null=null,claimed=false;
  const lookup=async()=>await query`select id::text as id, (raw_app_meta_data->>'mmh_market_qa_run') as marker from auth.users where email=${email} limit 2`;
  const exact=async()=>{
   const rows=await lookup();
   if(rows.length===0)return null;
   if(rows.length!==1||rows[0].marker!==RUN_ID||!uid(rows[0].id)||(createdId&&rows[0].id!==createdId))throw Error('unexpected account');
   createdId=rows[0].id;return createdId;
  };
  // Persist only the synthetic identity in the private, consumed gate.
  const recordId=async()=>{
   if(!claimed||!uid(createdId))throw Error('unclaimed identity');
   const rows=await query`update mmh_market_identity_qa_v2104.run_gate set temporary_user_id=${createdId}::uuid where run_id=${RUN_ID} and consumed_at is not null and (temporary_user_id is null or temporary_user_id=${createdId}::uuid) returning run_id`;
   if(rows.length!==1||rows[0].run_id!==RUN_ID)throw Error('identity record failed');
  };
  const adapter={
   prepare:async ({project,runId}:{project:string,runId:string})=>{
    if(project!==PROJECT||runId!==RUN_ID||Date.now()>=EXPIRY)return false;
    // Atomic durable claim across isolates; a replay remains denied after user cleanup.
    const claim=await query`update mmh_market_identity_qa_v2104.run_gate set consumed_at=clock_timestamp() where run_id=${RUN_ID} and expires_at=to_timestamp(${EXPIRY}::double precision/1000.0) and expires_at>clock_timestamp() and consumed_at is null returning run_id`;
    claimed=claim.length===1&&claim[0].run_id===RUN_ID;
    return claimed&&(await lookup()).length===0;
   },
   create:async()=>{
    const {data,error}=await admin.auth.admin.createUser({email,password,email_confirm:true,app_metadata:{mmh_market_qa_run:RUN_ID}});
    if(error||!uid(data.user?.id))throw Error('temporary create failed');
    createdId=data.user!.id;await recordId();return {id:createdId};
   },
   login:async ({userId}:{userId:string})=>{
    if(userId!==createdId)throw Error('unexpected identity');
    const {data,error}=await client.auth.signInWithPassword({email,password});
    if(error||data.user?.id!==createdId||!data.session?.access_token)throw Error('temporary login failed');
    accessToken=data.session.access_token;return {accessToken};
   },
   getClaims:(t:string)=>client.auth.getClaims(t),
   getUser:(t:string)=>client.auth.getUser(t),
   sessionActive:async ({subject,sessionId}:{subject:string,sessionId:string})=>{
    if(subject!==createdId||!uid(sessionId))return false;
    const rows=await query`select exists(select 1 from auth.sessions s where s.id=${sessionId}::uuid and s.user_id=${subject}::uuid and (s.not_after is null or s.not_after>now()) and exists(select 1 from auth.refresh_tokens r where r.session_id=s.id and r.user_id=${subject} and r.revoked is false)) as active`;
    return rows[0]?.active===true;
   },
   revoke:async ({userId,accessToken:token}:{userId:string,accessToken:string})=>{
    if(userId!==createdId||token!==accessToken)return false;
    const {error}=await admin.auth.admin.signOut(token,'global');return !error;
   },
   cleanupExactRun:async()=>{
    const id=await exact();if(!id)return;
    // Do not let a failed audit write block cleanup.
    try{await recordId()}catch{}
    if(accessToken)try{await admin.auth.admin.signOut(accessToken,'global')}catch{}
    const {error}=await admin.auth.admin.deleteUser(id,false);if(error)throw Error('temporary delete failed');
   },
   verifyAbsent:async()=>{
    if((await lookup()).length!==0)return false;
    if(!createdId)return true;
    const rows=await query`select not exists(select 1 from auth.users where id=${createdId}::uuid) and not exists(select 1 from auth.sessions where user_id=${createdId}::uuid) and not exists(select 1 from auth.identities where user_id=${createdId}::uuid) and not exists(select 1 from auth.refresh_tokens where user_id=${createdId}) as absent`;
    return rows[0]?.absent===true;
   }
  };
  const result=await runStagingIdentityQa({project:PROJECT,runId:RUN_ID,adapter});
  // Preserve the fixed result even if the HTTP caller loses the response.
  if(claimed){
   const summary={status:result.status,checks:result.checks,cleanup:result.cleanup};
   const saved=await query`update mmh_market_identity_qa_v2104.run_gate set result_summary=${JSON.stringify(summary)}::jsonb where run_id=${RUN_ID} and consumed_at is not null and result_summary is null returning run_id`;
   if(saved.length!==1||saved[0].run_id!==RUN_ID)return reply(503,{status:'qa-result-unverified'});
  }
  // Return only run-scoped test UUID and booleans for independent cleanup readback. Never return credentials.
  return reply(result.status==='checks-passed'&&result.cleanup.verified?200:503,{...result,temporaryId:createdId,runId:RUN_ID});
 }catch{return reply(503,{status:'qa-unavailable'})}
 finally{if(sql)try{await sql.end({timeout:2})}catch{}}
});

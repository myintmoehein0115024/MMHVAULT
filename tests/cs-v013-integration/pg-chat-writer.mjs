// Isolated PostgreSQL transaction candidate. Not a deployed adapter.
// A dedicated least-privilege worker and exact fixture-only grants must be separately reviewed.
// Never use service_role, postgres, member JWT, existing admin RPC or a shared pool.
import {createLegacyTextWriter} from './legacy-text-writer.mjs';
const schema='cs_v013_chat_integration';
const role='cs_v013_chat_worker';
const one=r=>r?.rows?.length===1?r.rows[0]:null;
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const safeRevision=x=>Number.isInteger(x)&&x>=0&&x<2147483647;
const guard="SELECT current_user::text AS role,session_user::text AS login,NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication) AS restricted, NOT EXISTS(SELECT 1 FROM pg_roles x WHERE x.oid<>r.oid AND pg_has_role(r.oid,x.oid,'MEMBER')) AS no_membership, EXISTS(SELECT 1 FROM pg_stat_ssl WHERE pid=pg_backend_pid() AND ssl) AS tls FROM pg_roles r WHERE rolname=current_user";
function createPgChatWriter({enabled=false,reviewedIsolation=false,fixtureOnly=false,connect}={}){
 if(enabled!==true||reviewedIsolation!==true||fixtureOnly!==true||typeof connect!=='function')return createLegacyTextWriter();
 const transaction=async (run,inputText,inputSession)=>{
  let c=null,phase='none',closed=false;
  try{
   c=await connect();if(!c||typeof c.query!=='function'||typeof c.close!=='function')throw Error('connection');
   await c.query('BEGIN',[]);phase='open';
   await c.query("SET LOCAL lock_timeout='2s'",[]);await c.query("SET LOCAL statement_timeout='5s'",[]);
   const g=one(await c.query(guard,[]));if(g?.role!==role||g.login!==role||g.restricted!==true||g.no_membership!==true||g.tls!==true)throw Error('role');
   let locked=null,receiptKey=null;
   const q=(sql,args=[])=>c.query(sql,args);
   const tx={
    async lockAuthorizedAssignment({session,ipKey,threadId}){
     if(locked)throw Error('duplicate_lock');
     if(!one(await q("SELECT singleton FROM "+schema+".control WHERE singleton AND enabled FOR SHARE")))return null;
     const ident=one(await q("SELECT staff_id::text FROM "+schema+".session WHERE digest=sha256(convert_to($1,'UTF8'))",[session]));
     if(!uuid(ident?.staff_id))return null;
     const staff=one(await q("SELECT id::text,epoch,credential_revision FROM "+schema+".staff WHERE id=$1::uuid AND enabled AND NOT reset_pending FOR UPDATE",[ident.staff_id]));
     if(!staff||!Number.isInteger(staff.epoch)||staff.epoch<=0)return null;
     const live=one(await q("SELECT 1 AS ok FROM "+schema+".session WHERE digest=sha256(convert_to($1,'UTF8')) AND staff_id=$2::uuid AND epoch=$3 AND credential_revision=$4 AND aal=2 AND NOT revoked AND expires_at>clock_timestamp() FOR UPDATE",[session,staff.id,staff.epoch,staff.credential_revision]));
     if(!live)return null;
     const ip=one(await q("SELECT CASE WHEN masklen($2::inet)<>(CASE family($2::inet) WHEN 4 THEN 32 ELSE 128 END) OR (family($2::inet)=6 AND $2::inet <<= '::ffff:0:0/96'::cidr) THEN false WHEN EXISTS(SELECT 1 FROM "+schema+".ip_rule WHERE staff_id=$1::uuid AND effect='deny' AND $2::inet <<= network) THEN false ELSE NOT EXISTS(SELECT 1 FROM "+schema+".ip_rule WHERE staff_id=$1::uuid AND effect='allow') OR EXISTS(SELECT 1 FROM "+schema+".ip_rule WHERE staff_id=$1::uuid AND effect='allow' AND $2::inet <<= network) END AS ok",[staff.id,ipKey]));
     if(ip?.ok!==true)return null;
     const a=one(await q("SELECT id::text,member_id::text,feedback_id::text FROM "+schema+".assignment WHERE id=$1::uuid AND staff_id=$2::uuid AND mode='human' FOR UPDATE",[threadId,staff.id]));
     if(!a||!uuid(a.member_id)||!uuid(a.feedback_id))return null;
     const f=one(await q("SELECT title,status,reply,revision,to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') AS updated_at, floor(extract(epoch FROM clock_timestamp())*1000)::bigint::text AS now FROM "+schema+".feedback WHERE id=$1::uuid AND user_id=$2::uuid AND left(title,9)='[SUPPORT]' FOR UPDATE",[a.feedback_id,a.member_id]));
     if(!f||!safeRevision(f.revision))return null;
     locked={ok:true,threadId:a.id,staffId:staff.id,memberId:a.member_id,feedbackId:a.feedback_id,epoch:staff.epoch,mode:'human',supportRecord:true,title:f.title,status:f.status,reply:f.reply,revision:f.revision,updatedAt:f.updated_at,now:Number(f.now)};
     return {...locked};
    },
    async findReceipt(k){
     if(!locked||k.threadId!==locked.threadId||k.staffId!==locked.staffId||k.epoch!==locked.epoch||!uuid(k.operationId)||receiptKey)throw Error('binding');
     receiptKey=k.operationId;
     // Compare digest in the DB, never persist a second plaintext copy of message.
     const v=one(await q("SELECT member_id::text,feedback_id::text,expected_revision,revision,message_id::text,encode(text_digest,'hex') AS digest FROM "+schema+".receipt WHERE thread_id=$1::uuid AND staff_id=$2::uuid AND epoch=$3 AND operation_id=$4::uuid",[k.threadId,k.staffId,k.epoch,k.operationId]));
     if(!v)return null;
     // Legacy writer expects exact input text, not digest. Resolve comparison against the
     // invocation's already validated body using the bound SQL helper below.
     const match=one(await q("SELECT encode(sha256(convert_to($1,'UTF8')),'hex')=$2 AS ok",[inputText,v.digest]));
     return {memberId:v.member_id,feedbackId:v.feedback_id,expectedRevision:v.expected_revision,revision:v.revision,messageId:v.message_id,text:match?.ok===true?inputText:null};
    },
    async appendAndRecord(x){
     const a=locked;if(!a||x.threadId!==a.threadId||x.staffId!==a.staffId||x.memberId!==a.memberId||x.feedbackId!==a.feedbackId||x.epoch!==a.epoch||x.operationId!==receiptKey||x.expectedRevision!==a.revision||x.expectedStatus!==a.status||x.nextStatus!==(a.status==='resolved'?'working':a.status)||x.now!==a.now||x.text!==inputText||typeof x.payload!=='string'||x.payload.length>3900)throw Error('binding');
     // Recheck expiry at mutation time under the already held locks.
     const live=one(await q("SELECT 1 AS ok FROM "+schema+".session WHERE digest=sha256(convert_to($1,'UTF8')) AND staff_id=$2::uuid AND epoch=$3 AND aal=2 AND NOT revoked AND expires_at>clock_timestamp()",[inputSession,a.staffId,a.epoch]));
     if(!live)throw Error('expired');
     const up=one(await q("UPDATE "+schema+".feedback SET reply=$1,status=$2,revision=revision+1,updated_at=to_timestamp($3::double precision/1000) WHERE id=$4::uuid AND user_id=$5::uuid AND revision=$6 AND status=$7 AND left(title,9)='[SUPPORT]' RETURNING revision",[x.payload,x.nextStatus,x.now,a.feedbackId,a.memberId,a.revision,a.status]));
     if(up?.revision!==a.revision+1)throw Error('conflict');
     // Synthetic notice semantics ONLY. Production notice title/body/side effects
     // are not yet verified; this adapter must never target mmh_admin.
     const notice=one(await q("INSERT INTO "+schema+".notices(id,recipient,title,body,published,created_at) VALUES(gen_random_uuid(),$1::uuid,'[SUPPORT] Customer service',$2,true,to_timestamp($3::double precision/1000)) RETURNING id::text",[a.memberId,x.payload,x.now]));
     if(!uuid(notice?.id))throw Error('notice');
     const rec=one(await q("INSERT INTO "+schema+".receipt(thread_id,staff_id,epoch,operation_id,member_id,feedback_id,expected_revision,revision,text_digest,message_id,notice_id,created_at) VALUES($1::uuid,$2::uuid,$3,$4::uuid,$5::uuid,$6::uuid,$7,$8,sha256(convert_to($9,'UTF8')),gen_random_uuid(),$10::uuid,to_timestamp($11::double precision/1000)) RETURNING message_id::text,revision",[a.threadId,a.staffId,a.epoch,x.operationId,a.memberId,a.feedbackId,a.revision,up.revision,x.text,notice.id,x.now]));
     if(!uuid(rec?.message_id)||rec.revision!==up.revision)throw Error('receipt');
     return {ok:true,messageId:rec.message_id,revision:rec.revision};
    }
   };
   const v=await run(tx);phase='committing';await c.query('COMMIT',[]);phase='committed';return v;
  }catch(e){if(phase==='open')try{await c.query('ROLLBACK',[])}catch{}throw Error('transaction_unavailable')}
  finally{if(c)try{await c.close({discard:phase!=='committed'});closed=true}catch{}if(!closed&&c)throw Error('connection_close_uncertain')}
 };
 // Per invocation closure to prevent concurrent requests sharing body/session state.
 return input=>{
  const inputText=input?.params?.text,inputSession=input?.session;
  return createLegacyTextWriter({enabled:true,reviewedIsolation:true,transaction:run=>transactionWithInput(run,inputText,inputSession)})(input);
 };
 // The transaction implementation above closes over per-request input only here.
 async function transactionWithInput(run,inputText,inputSession){return transaction(run,inputText,inputSession)}
}
export {createPgChatWriter};

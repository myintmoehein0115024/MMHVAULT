// Isolated fixture-only read adapter, never uses existing Admin RPC or production tables.
// Requires real reviewed worker permissions, a trusted digest/cursor implementation,
// and the common staff-row lock protocol for every admin/assignment/IP mutation.
const schema='cs_v013_chat_integration',role='cs_v013_chat_worker';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{32,128}$/.test(x);
const num=x=>Number.isSafeInteger(x)&&x>=0;
const one=r=>r?.rows?.length===1?r.rows[0]:null;
const guard="SELECT current_user::text AS role,session_user::text AS login,NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication) AS restricted,NOT EXISTS(SELECT 1 FROM pg_roles x WHERE x.oid<>r.oid AND pg_has_role(r.oid,x.oid,'MEMBER')) AS no_membership,EXISTS(SELECT 1 FROM pg_stat_ssl WHERE pid=pg_backend_pid() AND ssl) AS tls FROM pg_roles r WHERE rolname=current_user";
const millis=v=>typeof v==='string'?Date.parse(v):NaN;
function createPgDeskRead({enabled=false,fixtureOnly=false,reviewedIsolation=false,connect,digestText,cursors}={}){
 const ready=enabled===true&&fixtureOnly===true&&reviewedIsolation===true&&typeof connect==='function'&&typeof digestText==='function'&&typeof cursors?.seal==='function'&&typeof cursors?.open==='function';
 const fail=code=>({ok:false,code});
 const hash=async s=>{const h=await digestText(s);if(!hex(h))throw Error('digest');return h};
 const messageId=async(parts)=>{const h=await hash(JSON.stringify(parts));return h.slice(0,8)+'-'+h.slice(8,12)+'-8'+h.slice(13,16)+'-8'+h.slice(17,20)+'-'+h.slice(20,32)};
 async function project(f){
  if(!uuid(f.feedback_id)||typeof f.body!=='string'||typeof f.reply!=='string'||f.body.length>2000||f.reply.length>3900||!num(millis(f.created_at))||!num(millis(f.updated_at)))throw Error('legacy');
  const digest=await hash(f.body);
  const messages=[{id:await messageId([f.feedback_id,'member',digest]),sender:'member',text:f.body==='[SUPPORT_ATTACHMENT]'?'[Attachment]':f.body,createdAt:millis(f.created_at),read:f.staff_read===true}];
  let replies=[];
  if(f.reply.startsWith('[MMHCHAT1]')){
   const data=JSON.parse(f.reply.slice(10));
   if(!Array.isArray(data?.messages)||data.messages.length>100)throw Error('legacy');
   replies=data.messages;
  }else if(f.reply)replies=[{text:f.reply,files:[],ts:f.updated_at}];
  for(let i=0;i<replies.length;i++){
   const m=replies[i];
   if(!m||typeof m.text!=='string'||m.text.length>2000||!Array.isArray(m.files)||!(m.ts===null||typeof m.ts==='string'))throw Error('legacy');
   const t=m.ts===null?millis(f.updated_at):millis(m.ts);if(!num(t))throw Error('legacy');
   // Derived historical IDs are presentation identifiers, not durable send receipt IDs.
   messages.push({id:await messageId([f.feedback_id,'staff',i,m.text,m.ts]),sender:'staff',text:m.text||'[Attachment]',createdAt:t,read:false});
  }
  return {messages,digest,memberId:messages[0].id};
 }
 return async input=>{
  if(!ready)return fail('unavailable');
  const p=input?.params,a=input?.action;
  if(!['list','history','read'].includes(a)||!p||typeof input.session!=='string'||!token(input.session)||typeof input.ipKey!=='string'||input.ipKey.length>45||!/^[0-9a-fA-F:.]+$/.test(input.ipKey))return fail('denied');
  if(a!=='list'&&!uuid(p.threadId))return fail('denied');
  if(a==='read'&&!uuid(p.messageId))return fail('denied');
  if(a!=='read'&&(!Number.isInteger(p.limit)||p.limit<1||p.limit>50||!(p.cursor===null||token(p.cursor))))return fail('denied');
  let c,phase='none';
  try{
   const sessionDigest=await hash(input.session);
   c=await connect();if(typeof c?.query!=='function'||typeof c.close!=='function')throw Error('connect');
   const q=(s,v=[])=>c.query(s,v);
   await q('BEGIN');phase='open';await q("SET LOCAL lock_timeout='2s'");await q("SET LOCAL statement_timeout='5s'");await q('SET LOCAL search_path=pg_catalog');
   const g=one(await q(guard));if(g?.role!==role||g.login!==role||g.restricted!==true||g.no_membership!==true||g.tls!==true)throw Error('role');
   const commit=async v=>{phase='committing';await q('COMMIT');phase='committed';return v};
   if(!one(await q("SELECT singleton FROM "+schema+".control WHERE singleton AND enabled FOR SHARE")))return await commit(fail('denied'));
   const ident=one(await q("SELECT staff_id::text FROM "+schema+".session WHERE digest=decode($1,'hex')",[sessionDigest]));
   if(!uuid(ident?.staff_id))return await commit(fail('denied'));
   const s=one(await q("SELECT id::text,epoch,credential_revision FROM "+schema+".staff WHERE id=$1::uuid AND enabled AND NOT reset_pending FOR UPDATE",[ident.staff_id]));
   if(!s||!uuid(s.id)||!num(s.epoch)||s.epoch<1||!num(s.credential_revision)||s.credential_revision<1)return await commit(fail('denied'));
   const live=async()=>one(await q("SELECT 1 AS ok FROM "+schema+".session WHERE digest=decode($1,'hex') AND staff_id=$2::uuid AND epoch=$3 AND credential_revision=$4 AND aal=2 AND NOT revoked AND expires_at>clock_timestamp() FOR UPDATE",[sessionDigest,s.id,s.epoch,s.credential_revision]));
   if(!await live()||one(await q("SELECT "+schema+".ip_allowed($1::uuid,$2::inet) AS ok",[s.id,input.ipKey]))?.ok!==true)return await commit(fail('denied'));
   const scope=JSON.stringify([a,s.id,s.epoch,sessionDigest,a==='list'?null:p.threadId]);
   const open=async()=>p.cursor===null?null:cursors.open(scope,p.cursor);
   const seal=async v=>{const t=await cursors.seal(scope,v);if(!token(t))throw Error('cursor');return t};
   if(a==='list'){
    const after=await open();
    if(p.cursor!==null&&!uuid(after))return await commit(fail('conflict'));
    const rows=(await q("SELECT a.id::text,l.uid,l.nickname,f.revision,CASE WHEN r.thread_id IS NULL THEN 1 ELSE 0 END AS unread FROM "+schema+".assignment a JOIN "+schema+".feedback f ON f.id=a.feedback_id AND f.user_id=a.member_id JOIN "+schema+".member_label l ON l.member_id=a.member_id LEFT JOIN "+schema+".staff_read r ON r.thread_id=a.id AND r.staff_id=a.staff_id AND r.epoch=$2 AND r.body_digest=sha256(convert_to(f.body,'UTF8')) WHERE a.staff_id=$1::uuid AND a.mode='human' AND left(f.title,9)='[SUPPORT]' AND ($3::uuid IS NULL OR a.id>$3::uuid) ORDER BY a.id LIMIT $4",[s.id,s.epoch,after,p.limit+1])).rows;
    if(!Array.isArray(rows)||rows.length>p.limit+1||!rows.every(x=>uuid(x.id)&&typeof x.uid==='string'&&x.uid.length<=40&&typeof x.nickname==='string'&&x.nickname.length<=100&&num(x.revision)&&[0,1].includes(x.unread)))throw Error('rows');
    const page=rows.slice(0,p.limit);
    const next=rows.length>p.limit?await seal(page.at(-1).id):null;
    if(!await live())return await commit(fail('denied'));
    return await commit({ok:true,threads:page.map(({id,uid,nickname,revision,unread})=>({id,uid,nickname,revision,unread})),cursor:next});
   }
   const f=one(await q("SELECT f.id::text AS feedback_id,f.body,f.reply,f.revision,to_char(f.created_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') AS created_at,to_char(f.updated_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') AS updated_at,EXISTS(SELECT 1 FROM "+schema+".staff_read r WHERE r.thread_id=a.id AND r.staff_id=a.staff_id AND r.epoch=$3 AND r.body_digest=sha256(convert_to(f.body,'UTF8'))) AS staff_read FROM "+schema+".assignment a JOIN "+schema+".feedback f ON f.id=a.feedback_id AND f.user_id=a.member_id WHERE a.id=$1::uuid AND a.staff_id=$2::uuid AND a.mode='human' AND left(f.title,9)='[SUPPORT]' FOR UPDATE OF a,f",[p.threadId,s.id,s.epoch]));
   if(!f||!num(f.revision))return await commit(fail('denied'));
   const projected=await project(f);
   if(a==='history'){
    const prev=await open();
    // Cursor binds exact source version and content, not a mutable array offset alone.
    const version=await hash(JSON.stringify([f.revision,f.body,f.reply,f.created_at,f.updated_at]));
    if(p.cursor!==null&&(!Array.isArray(prev)||prev.length!==2||prev[0]!==version||!num(prev[1])||prev[1]>projected.messages.length||prev[1]===0))return await commit(fail('conflict'));
    const end=prev===null?projected.messages.length:prev[1],start=Math.max(0,end-p.limit);
    const next=start?await seal([version,start]):null;
    if(!await live())return await commit(fail('denied'));
    return await commit({ok:true,threadId:p.threadId,messages:projected.messages.slice(start,end),cursor:next});
   }
   // An employee can acknowledge only the actual member submission.
   // Never allow this route to mark a staff reply as read by the member.
   if(p.messageId!==projected.memberId||!await live())return await commit(fail('denied'));
   await q("INSERT INTO "+schema+".staff_read(thread_id,staff_id,epoch,body_digest,read_at) VALUES($1::uuid,$2::uuid,$3,decode($4,'hex'),clock_timestamp()) ON CONFLICT DO NOTHING",[p.threadId,s.id,s.epoch,projected.digest]);
   return await commit({ok:true,threadId:p.threadId,messageId:p.messageId,read:true});
  }catch{if(phase==='open')try{await c.query('ROLLBACK',[])}catch{}return fail('unavailable')}
  finally{if(c)try{await c.close({discard:phase!=='committed'})}catch{throw Error('connection_close_uncertain')}}
 };
}
export {createPgDeskRead};

// R19 isolated staff guest-desk candidate. Not a deployed HTTP handler.
// withAuthorizedStaff MUST verify live staff session, MFA, IP, and explicit guest-desk
// permission on the server, holding the existing staff authorization lock until work completes.
// It must not accept any principal, privilege or authorization flag from a request body.
// connectGuestStaff MUST create a separate restricted TLS connection. No member tables.
const ROLE='mmh_guest_staff_connect_r14',SCHEMA='mmh_guest_support_r4';
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const REQUEST=/^[a-zA-Z0-9_-]{16,74}$/;
const HASH=/^[a-f0-9]{64}$/;
const TYPES=new Set(['image/png','image/jpeg','image/webp']);
const ACTIONS=new Set(['list','history','photo','reply','close']);
const errors=new Set(['invalid_request','invalid_message','invalid_image','not_found','request_conflict','rate_limited']);
const fail=code=>({ok:false,code});
const uuid=x=>typeof x==='string'&&UUID.test(x);
const millis=x=>x instanceof Date?x.getTime():typeof x==='string'?Date.parse(x):NaN;
const one=r=>r?.rows?.length===1?r.rows[0]:null;
const guard="select current_user::text as role,session_user::text as login,not(rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication or rolinherit) as restricted,not exists(select 1 from pg_auth_members where member=r.oid) as no_membership,exists(select 1 from pg_stat_ssl where pid=pg_backend_pid() and ssl) as tls,(select count(*)::int from pg_proc p where p.pronamespace='mmh_guest_support_r4'::regnamespace and has_function_privilege(current_user,p.oid,'EXECUTE')) as functions,(select count(*)::int from pg_class c where c.relnamespace='mmh_guest_support_r4'::regnamespace and c.relkind='r' and (has_table_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') or has_any_column_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))) as direct_tables from pg_roles r where rolname=current_user";
export function createGuestStaffDesk({enabled=false,reviewedIsolation=false,approvedStaffAuth=false,withAuthorizedStaff,connectGuestStaff,digest,normalizePhoto}={}){
 const ready=enabled===true&&reviewedIsolation===true&&approvedStaffAuth===true&&[withAuthorizedStaff,connectGuestStaff,digest,normalizePhoto].every(x=>typeof x==='function');
 return async input=>{
 if(!ready)return fail('unavailable');
 if(!input||input.kind!=='Guest'||!ACTIONS.has(input.action)||!input.params||typeof input.params!=='object'||Array.isArray(input.params)||typeof input.session!=='string'||!/^[A-Za-z0-9_-]{32,128}$/.test(input.session)||typeof input.ipKey!=='string'||!/^[0-9a-fA-F:.]{1,45}$/.test(input.ipKey))return fail('denied');
 const a=input.action,p=input.params;
 const fields={list:['limit','before'],history:['guestId'],photo:['guestId','photoId'],reply:['guestId','requestId','text','photos'],close:['guestId']}[a];
 if(Object.keys(p).some(k=>!fields.includes(k)))return fail('invalid_request');
 if(a!=='list'&&!uuid(p.guestId))return fail('invalid_request');
 if(a==='list'&&(!Number.isInteger(p.limit)||p.limit<1||p.limit>100||!(p.before===null||(typeof p.before==='string'&&Number.isFinite(Date.parse(p.before))))))return fail('invalid_request');
 if(a==='photo'&&!uuid(p.photoId))return fail('invalid_request');
 if(a==='reply'&&(typeof p.requestId!=='string'||!REQUEST.test(p.requestId)||p.requestId.startsWith('staff-')||typeof p.text!=='string'||p.text.length>4000||!Array.isArray(p.photos)||p.photos.length>3||(!p.text.trim()&&!p.photos.length)))return fail('invalid_request');
 try{
 return await withAuthorizedStaff({session:input.session,ipKey:input.ipKey,permission:'guest_support',action:a,guestId:a==='list'?null:p.guestId},async principal=>{
 if(!uuid(principal?.staffId)||principal.guestSupport!==true)return fail('denied');
 let c,phase='none';
 try{
 let photos=[];
 if(a==='reply'){
 let total=0;
 for(const f of p.photos){
 if(!TYPES.has(f?.type)||!(f.bytes instanceof Uint8Array)||!f.bytes.length||f.bytes.length>3145728)return fail('invalid_image');
 total+=f.bytes.length;if(total>3900000)return fail('invalid_image');
 const clean=await normalizePhoto(f);if(!TYPES.has(clean?.type)||!(clean.bytes instanceof Uint8Array)||!clean.bytes.length||clean.bytes.length>3145728)return fail('invalid_image');photos.push(clean);
 }
 if(photos.reduce((n,f)=>n+f.bytes.length,0)>3900000)return fail('invalid_image');
 }
 c=await connectGuestStaff();if(typeof c?.query!=='function'||typeof c.close!=='function')throw Error('connect');
 const q=(s,args=[])=>c.query(s,args);
 await q(['list','history','photo'].includes(a)?'BEGIN READ ONLY':'BEGIN');phase='open';
 await q("SET LOCAL statement_timeout='5s'");await q("SET LOCAL lock_timeout='2s'");await q('SET LOCAL search_path=pg_catalog');
 const g=one(await q(guard));if(g?.role!==ROLE||g.login!==ROLE||g.restricted!==true||g.no_membership!==true||g.tls!==true||g.functions!==5||g.direct_tables!==0)throw Error('role_boundary');
 let result;
 if(a==='list'){
 const rows=(await q('select * from '+SCHEMA+'.staff_guest_list($1::integer,$2::timestamptz)',[p.limit,p.before])).rows;
 if(!Array.isArray(rows)||rows.length>p.limit||!rows.every(r=>uuid(r.guest_id)&&r.kind==='Guest'&&typeof r.email==='string'&&r.email.length<=254&&typeof r.name==='string'&&r.name.length<=100&&typeof r.closed==='boolean'&&Number.isFinite(millis(r.last_message_at))))throw Error('rows');
 result={ok:true,threads:rows.map(r=>({kind:'Guest',id:r.guest_id,email:r.email,name:r.name,closed:r.closed,lastMessageAt:millis(r.last_message_at)})),hasMore:rows.length===p.limit};
 }else if(a==='history'){
 const rows=(await q('select * from '+SCHEMA+'.staff_guest_thread($1::uuid)',[p.guestId])).rows;
 if(!Array.isArray(rows)||rows.length>200||!rows.every(r=>uuid(r.message_id)&&['guest','staff'].includes(r.side)&&typeof r.body==='string'&&r.body.length<=8000&&Number.isFinite(millis(r.created_at))&&Array.isArray(r.photo_ids)&&r.photo_ids.length<=3&&r.photo_ids.every(uuid)))throw Error('rows');
 result={ok:true,kind:'Guest',guestId:p.guestId,messages:rows.slice().reverse().map(r=>({id:r.message_id,side:r.side,text:r.body,createdAt:millis(r.created_at),photos:r.photo_ids.map(id=>({id}))}))};
 }else if(a==='photo'){
 const r=one(await q('select * from '+SCHEMA+'.staff_guest_photo($1::uuid,$2::uuid)',[p.guestId,p.photoId]));
 if(!r)result=fail('not_found');else{if(!TYPES.has(r.mime)||!(r.data instanceof Uint8Array)||!r.data.length||r.data.length>3145728)throw Error('photo');result={ok:true,type:r.mime,bytes:r.data}}
 }else if(a==='reply'){
 const photoHashes=await Promise.all(photos.map(async f=>[f.type,f.bytes.length,await digest(f.bytes)]));
 if(photoHashes.some(x=>!HASH.test(x[2])))throw Error('digest');
 const fingerprint=await digest(JSON.stringify(['staff-guest-r19',p.text.trim(),photoHashes]));if(!HASH.test(fingerprint))throw Error('digest');
 const r=one(await q('select '+SCHEMA+'.staff_guest_reply($1::uuid,$2,$3,$4,$5::text[],$6::bytea[]) as id',[p.guestId,'staff-'+p.requestId,fingerprint,p.text.trim(),photos.map(f=>f.type),photos.map(f=>Buffer.from(f.bytes))]));if(!uuid(r?.id))throw Error('reply');result={ok:true,kind:'Guest',messageId:r.id};
 }else{
 const r=one(await q('select '+SCHEMA+'.staff_guest_close($1::uuid) as closed',[p.guestId]));result=r?.closed===true?{ok:true,kind:'Guest',closed:true}:fail('not_found');
 }
 phase='committing';await q('COMMIT');phase='committed';return result;
 }catch(e){if(phase==='open')try{await c.query('ROLLBACK',[])}catch{}return fail(e?.code==='invalid_image'?'invalid_image':e?.code==='P0001'&&errors.has(e.message)?e.message:'unavailable')}
 finally{if(c)try{await c.close({discard:phase!=='committed'})}catch{throw Error('connection_close_uncertain')}}
 });
 }catch{return fail('unavailable')}
 };
}

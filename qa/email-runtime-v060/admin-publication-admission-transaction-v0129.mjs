// V0129 REVIEW-ONLY candidate. Requires separately reviewed receipt schema and trusted host; do not mount.
// Review only: fixed PostgreSQL statements, no pool construction or runtime grants.
export const ADMISSION_SQL=Object.freeze({
  "fresh": "SELECT clock_timestamp()<to_timestamp($1::double precision) AS fresh",
  "ensure": "INSERT INTO mmh_notification_private.app_publication_actor_slot_v1 (actor_id) VALUES ($1) ON CONFLICT (actor_id) DO NOTHING",
  "touch": "UPDATE mmh_notification_private.app_publication_actor_slot_v1 SET active_publication_id=active_publication_id WHERE actor_id=$1",
  "fence": "SELECT operation_id FROM mmh_notification_private.app_publication_unknown_fence_v1 WHERE actor_id=$1 AND operation_id=$2",
  "ownedHistory": "SELECT publication_id,state FROM mmh_notification_private.app_publication_v1 WHERE actor_id=$1 AND publication_id=$2 FOR UPDATE",
  "insertFence": "INSERT INTO mmh_notification_private.app_publication_unknown_fence_v1 (actor_id,operation_id) VALUES ($1,$2) ON CONFLICT (actor_id,operation_id) DO NOTHING",
  "slot": "SELECT actor_id,active_publication_id FROM mmh_notification_private.app_publication_actor_slot_v1 WHERE actor_id=$1 FOR UPDATE",
  "ledger": "SELECT publication_id,actor_id,session_id,recipient_count,extract(epoch FROM expires_at)::bigint AS expires,required_steps,confirmed_step,state FROM mmh_notification_private.app_publication_v1 WHERE publication_id=$1 AND actor_id=$2 FOR UPDATE",
  "historical": "SELECT publication_id FROM mmh_notification_private.app_publication_v1 WHERE publication_id=$1",
  "insert": "INSERT INTO mmh_notification_private.app_publication_v1 (publication_id,actor_id,session_id,recipient_count,created_at,expires_at,required_steps,confirmed_step,state,plan) VALUES ($1,$2,$3,$4,to_timestamp($5),to_timestamp($6),$7,0,'pending',$8::jsonb)",
  "claim": "UPDATE mmh_notification_private.app_publication_actor_slot_v1 AS s SET active_publication_id=$2 WHERE s.actor_id=$1 AND s.active_publication_id IS NULL AND EXISTS (SELECT 1 FROM mmh_notification_private.app_publication_v1 p WHERE p.publication_id=$2 AND p.actor_id=$1 AND p.state='pending')",
  "payload": "SELECT extract(epoch FROM created_at)::bigint AS created,plan FROM mmh_notification_private.app_publication_v1 WHERE publication_id=$1 AND actor_id=$2 AND session_id=$3 AND state='pending' FOR UPDATE",
  "advance": "UPDATE mmh_notification_private.app_publication_v1 SET confirmed_step=confirmed_step+1 WHERE publication_id=$1 AND actor_id=$2 AND session_id=$3 AND confirmed_step=$4 AND state='pending' AND confirmed_step+1<required_steps AND expires_at>clock_timestamp()",
  "consume": "UPDATE mmh_notification_private.app_publication_v1 SET confirmed_step=confirmed_step+1,state='published',plan=NULL WHERE publication_id=$1 AND actor_id=$2 AND session_id=$3 AND confirmed_step=$4 AND state='pending' AND confirmed_step+1=required_steps AND expires_at>clock_timestamp()",
  "inbox": "WITH inserted AS (INSERT INTO public.mmh_app_inbox_v1 (user_id,category,title,body) SELECT x.user_id,$2,$3,$4 FROM unnest($1::uuid[]) AS x(user_id) RETURNING id,user_id) INSERT INTO mmh_notification_private.app_publication_receipt_v1 (publication_id,recipient_id,inbox_id) SELECT $5::uuid,user_id,id FROM inserted RETURNING recipient_id,inbox_id",
  "audit": "INSERT INTO mmh_notification_private.app_publication_audit_v1 (publication_id,actor_id,category,recipient_count) VALUES ($1,$2,$3,$4)",
  "cancel": "UPDATE mmh_notification_private.app_publication_v1 SET state='cancelled',plan=NULL WHERE publication_id=$1 AND actor_id=$2 AND session_id=$3 AND confirmed_step=$4 AND state='pending'",
  "cancelAudit": "INSERT INTO mmh_notification_private.app_publication_cancel_audit_v1 (publication_id,actor_id,recipient_count,confirmed_step) VALUES ($1,$2,$3,$4)",
  "release": "UPDATE mmh_notification_private.app_publication_actor_slot_v1 AS s SET active_publication_id=NULL WHERE s.actor_id=$1 AND s.active_publication_id=$2 AND EXISTS (SELECT 1 FROM mmh_notification_private.app_publication_v1 p WHERE p.publication_id=$2 AND p.actor_id=$1 AND p.state=$3 AND p.state IN ('published','cancelled'))"
});
export function makePublicationAdmissionTransaction({pool,authorizeCurrent,resolveAudience,publicationPolicy,authorizationDeadline,clearConnection=()=>{}}){
 if(![pool?.connect,authorizeCurrent,resolveAudience,publicationPolicy?.confirm,publicationPolicy?.normalize,authorizationDeadline,clearConnection].every(x=>typeof x==='function'))throw Error('Missing trusted dependencies');
 const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
 const valid=a=>a?.verified===true&&a.canPublishApp===true&&uuid(a.actorId)&&uuid(a.sessionId);
 const integer=x=>{if(!(typeof x==='number'||typeof x==='string'&&/^\d+$/.test(x))||!Number.isSafeInteger(Number(x))||Number(x)<0)throw Error('Invalid integer');return Number(x)};
 const copy=x=>JSON.parse(JSON.stringify(x));
 const count=r=>{if(!Number.isSafeInteger(r?.rowCount)||r.rowCount<0)throw Error('Invalid result');return r.rowCount};
 const rows=r=>{if(!Array.isArray(r?.rows)||count(r)!==r.rows.length||r.rows.length>1)throw Error('Invalid rows');return r.rows};
 function hydrate(r,a,id){
  const p={publicationId:r.publication_id,actorId:r.actor_id,sessionId:r.session_id,count:integer(r.recipient_count),expires:integer(r.expires),required:integer(r.required_steps),step:integer(r.confirmed_step),state:r.state};
  if(p.publicationId!==id||p.actorId!==a||!uuid(p.sessionId)||p.count<1||p.count>100||![1,2].includes(p.required)||!['pending','published','cancelled'].includes(p.state)||(p.state==='published'?p.step!==p.required:p.step>=p.required))throw Error('Invalid ledger');
  return p;
 }
 return async function transaction(work){
  const c=await pool.connect();let begun=false,committing=false,discard=false,closed=false,busy=false,failed=false,actor=null,authTried=false,stage='initial',active=null,historicalId=null,inserted=null,resolvedIds=null,resolvedDraft=null,lockedPlan=null,writeDeadline=null;
  async function op(fn){if(closed||busy||failed){failed=true;throw Error('Invalid operation')}busy=true;try{return await fn()}catch(e){failed=true;throw e}finally{busy=false}}
  const need=(s,a)=>{if(stage!==s||!actor||a!==actor.actorId)throw Error('Invalid scope or stage')};
  // Check trusted proof and DB wall clock; the plan deadline applies only to preview/confirm,
  // not recovery cancellation of an already expired plan.
  async function assertFresh(){
   const deadline=authorizationDeadline(c);
   if(!Number.isSafeInteger(deadline)||deadline<=0)throw Error('Invalid authority deadline');
   const effective=writeDeadline===null?deadline:Math.min(deadline,writeDeadline);
   const r=rows(await c.query(ADMISSION_SQL.fresh,[effective]));
   if(r.length!==1||r[0].fresh!==true)throw Error('Authorization or publication expired');
   if(authorizationDeadline(c)!==deadline)throw Error('Authority changed');
  }
  try{
   await c.query('BEGIN ISOLATION LEVEL SERIALIZABLE');begun=true;
   const tx=Object.freeze({
    authorizeCurrent:context=>op(async()=>{if(authTried)throw Error('Repeated authorization');authTried=true;const a=await authorizeCurrent(c,context);if(!valid(a))return null;actor={actorId:a.actorId,sessionId:a.sessionId,verified:true,canPublishApp:true};return copy(actor)}),
    lockActorSlot:id=>op(async()=>{need('initial',id);await assertFresh();if(count(await c.query(ADMISSION_SQL.ensure,[id]))>1)throw Error('Slot creation');if(count(await c.query(ADMISSION_SQL.touch,[id]))!==1)throw Error('Slot write lock failed');const r=rows(await c.query(ADMISSION_SQL.slot,[id]));if(r.length!==1||r[0].actor_id!==id||!(r[0].active_publication_id===null||uuid(r[0].active_publication_id)))throw Error('Slot invalid');active=r[0].active_publication_id;stage='slot'}),
    readActive:id=>op(async()=>{need('slot',id);if(active===null){stage='empty';return null}const r=rows(await c.query(ADMISSION_SQL.ledger,[active,id]));if(r.length!==1)throw Error('Dangling slot');const p=hydrate(r[0],id,active);lockedPlan=copy(p);stage='active';return copy(p)}),
    hasHistoricalOperation:id=>op(async()=>{need('empty',actor?.actorId);if(!uuid(id))throw Error('Invalid ID');const f=rows(await c.query(ADMISSION_SQL.fence,[actor.actorId,id]));if(f.length){if(f[0].operation_id!==id)throw Error('Fence mismatch');return true}const r=rows(await c.query(ADMISSION_SQL.historical,[id]));if(r.length&&r[0].publication_id!==id)throw Error('ID mismatch');if(!r.length){historicalId=id;stage='fresh'}return Boolean(r.length)}),
    sealUnknownOperation:(a,id)=>op(async()=>{
     need('empty',a);if(!uuid(id))throw Error('Invalid operation');
     const h=rows(await c.query(ADMISSION_SQL.ownedHistory,[a,id]));
     if(h.length){if(h[0].publication_id!==id||!['published','cancelled'].includes(h[0].state))throw Error('Invalid history');stage='sealed';return {status:'historical_terminal',publicationId:id,outcome:h[0].state}}
     const n=count(await c.query(ADMISSION_SQL.insertFence,[a,id]));if(n>1)throw Error('Fence write failed');
     const f=rows(await c.query(ADMISSION_SQL.fence,[a,id]));if(f.length!==1||f[0].operation_id!==id)throw Error('Fence readback failed');
     stage='sealed';return {status:'sealed_uncreated',publicationId:id};
    }),
    resolveAudience:(draft,a,limit)=>op(async()=>{need('fresh',a?.actorId);if(!valid(a)||a.sessionId!==actor.sessionId||limit!==101)throw Error('Resolver scope');const r=await resolveAudience(c,copy(draft),copy(actor),101);if(r?.complete!==true||!Array.isArray(r.rows)||r.rows.length<1||r.rows.length>100||r.rows.some(x=>!uuid(x?.id)||x.eligible!==true)||new Set(r.rows.map(x=>x.id)).size!==r.rows.length)throw Error('Invalid audience');resolvedIds=r.rows.map(x=>x.id).sort();resolvedDraft=copy(draft);stage='resolved';return copy(r)}),
    insertPlan:p=>op(async()=>{need('resolved',p?.actorId);if(p.publicationId!==historicalId||p.sessionId!==actor.sessionId||p.state!=='pending'||p.step!==0||!Number.isSafeInteger(p.created)||p.created<0||!Number.isSafeInteger(p.expires)||p.expires<=p.created||p.expires-p.created>300||p.required!==(p.draft?.audience==='single'?1:2)||p.count!==resolvedIds.length||JSON.stringify(p.ids)!==JSON.stringify(resolvedIds)||JSON.stringify(p.draft)!==JSON.stringify(resolvedDraft))throw Error('Invalid plan');writeDeadline=p.expires;await assertFresh();if(count(await c.query(ADMISSION_SQL.insert,[p.publicationId,p.actorId,p.sessionId,p.count,p.created,p.expires,p.required,JSON.stringify({draft:p.draft,ids:p.ids})]))!==1)throw Error('Insert failed');inserted=p.publicationId;stage='inserted';return 1}),
    claimActive:(a,id)=>op(async()=>{need('inserted',a);if(id!==inserted||count(await c.query(ADMISSION_SQL.claim,[a,id]))!==1)throw Error('Claim failed');stage='claimed';return 1}),
    confirmActive:(a,id,draft,step,confirmedCount,time)=>op(async()=>{
     need('active',a);
     const p=lockedPlan;
     if(!p||p.publicationId!==id||active!==id||p.sessionId!==actor.sessionId||p.state!=='pending')throw Error('Invalid confirmation scope');
     const r=rows(await c.query(ADMISSION_SQL.payload,[id,a,actor.sessionId]));
     if(r.length!==1||!r[0].plan||!Array.isArray(r[0].plan.ids)||!r[0].plan.draft)throw Error('Invalid payload');
     const raw=r[0].plan.draft,canonical=publicationPolicy.normalize(raw);
     // jsonb object key ordering is not a security-relevant difference. Values still must match exactly.
     if(Object.keys(raw).length!==Object.keys(canonical).length||Object.keys(canonical).some(k=>!Object.hasOwn(raw,k)||JSON.stringify(raw[k])!==JSON.stringify(canonical[k])))throw Error('Noncanonical stored draft');
     const plan={...p,created:integer(r[0].created),draft:canonical,ids:copy(r[0].plan.ids)};
     const audience=await resolveAudience(c,copy(draft),copy(actor),101);
     if(audience?.complete!==true||!Array.isArray(audience.rows)||audience.rows.length<1||audience.rows.length>100)throw Error('Incomplete audience');
     const next=publicationPolicy.confirm({actor:copy(actor),plan,input:copy(draft),recipients:copy(audience.rows),now:time,step,confirmedCount});
     const final=step===p.required;
     writeDeadline=p.expires;
     if(next?.state!==(final?'ready':'pending')||next.step!==p.step+1||next.step!==step||next.publicationId!==id||next.actorId!==a||next.sessionId!==actor.sessionId||next.count!==p.count||next.required!==p.required||next.expires!==p.expires||JSON.stringify(next.ids)!==JSON.stringify(plan.ids)||JSON.stringify(next.draft)!==JSON.stringify(plan.draft))throw Error('Invalid transition');
     await assertFresh();
     if(count(await c.query(final?ADMISSION_SQL.consume:ADMISSION_SQL.advance,[id,a,actor.sessionId,p.step]))!==1)throw Error('Transition conflict');
     if(final){
      const receipt=await c.query(ADMISSION_SQL.inbox,[next.ids,next.draft.category,next.draft.title,next.draft.body,id]);
      if(count(receipt)!==p.count||!Array.isArray(receipt.rows)||receipt.rows.length!==p.count||receipt.rows.some(x=>!x||!uuid(x.recipient_id)||!uuid(x.inbox_id))||new Set(receipt.rows.map(x=>x.inbox_id)).size!==p.count||JSON.stringify(receipt.rows.map(x=>x.recipient_id).sort())!==JSON.stringify(next.ids))throw Error('Receipt integrity failure');
      if(count(await c.query(ADMISSION_SQL.audit,[id,a,next.draft.category,p.count]))!==1)throw Error('Publication audit failed');
     }
     await assertFresh();
     stage='confirmed';return {...p,step,state:final?'published':'pending'};
    }),
    cancelActive:(a,id)=>op(async()=>{
     need('active',a);
     const p=lockedPlan;
     if(!p||id!==active||id!==p.publicationId||p.actorId!==a||p.state!=='pending')throw Error('Invalid cancellation');
     if(count(await c.query(ADMISSION_SQL.cancel,[id,a,p.sessionId,p.step]))!==1)throw Error('Cancellation conflict');
     if(count(await c.query(ADMISSION_SQL.cancelAudit,[id,a,p.count,p.step]))!==1)throw Error('Cancellation audit failed');
     stage='cancelled';return 1;
    }),
    releaseActive:(a,id,status)=>op(async()=>{need('active',a);if(id!==active||!['published','cancelled'].includes(status)||count(await c.query(ADMISSION_SQL.release,[a,id,status]))!==1)throw Error('Release failed');stage='released';return 1})
   });
   const result=await work(tx);closed=true;
   if(failed||busy||stage==='inserted')throw Error('Incomplete transaction');
   if(actor)await assertFresh();
   committing=true;await c.query('COMMIT');begun=false;return result;
  }catch{closed=true;if(committing||!begun||busy)discard=true;else{try{await c.query('ROLLBACK')}catch{discard=true}}throw Error('Admission transaction unavailable')}
  finally{closed=true;try{clearConnection(c)}catch{discard=true}c.release(discard)}
 };
}

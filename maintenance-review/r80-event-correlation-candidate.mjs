// R80 review candidate: offline only. No imports, network, database, hooks,
// credentials, logout calls, runtime registration, persistence or exposure.
// Parent R79 fe55030. Native HTTP 204 and audit log cannot supply this contract.
// No provider adapter currently exists. Do not enable history from this module.
// A future adapter must prove actual atomic, exact-session committed evidence;
// self-asserted flags are NOT proof. R79 unique owner/session key is the
// eventual deduplication boundary; do not retry ambiguous sign-out operations.
// Keep existing logout flow, MFA, session gate and remote-revoke block intact.
// Sources: https://supabase.com/docs/guides/auth/sessions
// https://supabase.com/docs/guides/auth/signout
// https://github.com/supabase/auth/blob/master/internal/api/logout.go
// Upstream source is not evidence of the hosted project's deployed version.
// Review before any isolated Auth-Staging integration; approve retention first.

function correlate(context, snapshot, receipt) {
  // Offline contract only. Inputs must eventually originate from a separately
  // reviewed server adapter; these fields are not cryptographic proof.
  const uuid = x => typeof x === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
  const timestamp = x => Number.isSafeInteger(x) && x > 0 && x <= 8640000000000000;
  const deny = reason => ({status:'unavailable',reason});
  if (!context || !snapshot || !receipt) return deny('missing_evidence');
  if (context.serverVerified !== true || context.sessionGatePassed !== true ||
      context.isAnonymous !== false || !uuid(context.ownerId) ||
      !uuid(context.sessionId) || !uuid(context.operationId)) return deny('identity_unverified');
  if (context.scope !== 'local') return deny('unsupported_scope');
  if (snapshot.ownerId !== context.ownerId || snapshot.sessionId !== context.sessionId ||
      snapshot.operationId !== context.operationId || snapshot.active !== true) return deny('snapshot_mismatch');
  if (receipt.source !== 'provider_atomic_session_event' || receipt.committed !== true ||
      receipt.affectedSessions !== 1 || receipt.scope !== 'local' ||
      receipt.action !== 'explicit_signout' || !uuid(receipt.eventId)) return deny('receipt_unverified');
  if (receipt.ownerId !== context.ownerId || receipt.sessionId !== context.sessionId ||
      receipt.operationId !== context.operationId) return deny('receipt_mismatch');
  if (![context.requestedAt,snapshot.capturedAt,snapshot.signedInAt,receipt.committedAt].every(timestamp) ||
      snapshot.signedInAt > context.requestedAt || context.requestedAt > snapshot.capturedAt ||
      snapshot.capturedAt > receipt.committedAt ||
      (snapshot.lastRefreshAt !== null && (!timestamp(snapshot.lastRefreshAt) ||
      snapshot.lastRefreshAt < snapshot.signedInAt || snapshot.lastRefreshAt > snapshot.capturedAt))) return deny('invalid_chronology');
  const os = ['iPhone','iPad','Android','Windows','macOS','Linux','Unknown'];
  const browsers = ['Edge','Opera','Samsung Internet','Firefox','Chrome','Safari','Unknown'];
  if (!os.includes(snapshot.deviceOS) || !browsers.includes(snapshot.browser)) return deny('invalid_device');
  return {status:'candidate_only', row:{
    owner_id:context.ownerId, auth_session_id:context.sessionId,
    device_os:snapshot.deviceOS,browser:snapshot.browser,
    signed_in_at:new Date(snapshot.signedInAt).toISOString(),
    last_refresh_at:snapshot.lastRefreshAt===null?null:new Date(snapshot.lastRefreshAt).toISOString(),
    signed_out_at:new Date(receipt.committedAt).toISOString(),
    evidence_kind:'verified_local_signout'
  }};
}

function selfTest() {
  const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
  const c={serverVerified:true,sessionGatePassed:true,isAnonymous:false,ownerId:id(1),sessionId:id(2),operationId:id(3),scope:'local',requestedAt:2000};
  const s={ownerId:id(1),sessionId:id(2),operationId:id(3),active:true,signedInAt:1000,capturedAt:2100,lastRefreshAt:1500,deviceOS:'Linux',browser:'Firefox'};
  const r={source:'provider_atomic_session_event',committed:true,affectedSessions:1,scope:'local',action:'explicit_signout',eventId:id(4),ownerId:id(1),sessionId:id(2),operationId:id(3),committedAt:2200};
  const cases=[
    ['matching evidence',c,s,r,true],
    ['no receipt',c,s,null,false],
    ['http 204 alone',c,s,{status:204},false],
    ['missing row alone',c,s,{source:'session_missing'},false],
    ['browser logout event',c,s,{...r,source:'browser'},false],
    ['audit event alone',c,s,{...r,source:'audit_log'},false],
    ['anonymous', {...c,isAnonymous:true},s,r,false],
    ['unknown anonymity', {...c,isAnonymous:undefined},s,r,false],
    ['unverified identity',{...c,serverVerified:false},s,r,false],
    ['existing gate denied',{...c,sessionGatePassed:false},s,r,false],
    ['missing session',{...c,sessionId:null},s,r,false],
    ['global intent',{...c,scope:'global'},s,r,false],
    ['others intent',{...c,scope:'others'},s,r,false],
    ['wrong owner snapshot',c,{...s,ownerId:id(9)},r,false],
    ['wrong session snapshot',c,{...s,sessionId:id(9)},r,false],
    ['stale operation snapshot',c,{...s,operationId:id(9)},r,false],
    ['inactive snapshot',c,{...s,active:false},r,false],
    ['wrong owner receipt',c,s,{...r,ownerId:id(9)},false],
    ['wrong session receipt',c,s,{...r,sessionId:id(9)},false],
    ['wrong operation receipt',c,s,{...r,operationId:id(9)},false],
    ['uncommitted receipt',c,s,{...r,committed:false},false],
    ['multiple sessions affected',c,s,{...r,affectedSessions:2},false],
    ['zero sessions affected',c,s,{...r,affectedSessions:0},false],
    ['global receipt',c,s,{...r,scope:'global'},false],
    ['expired session',c,s,{...r,action:'expired'},false],
    ['invalid event ID',c,s,{...r,eventId:''},false],
    ['receipt predates snapshot',c,s,{...r,committedAt:2099},false],
    ['snapshot predates request',c,{...s,capturedAt:1999},r,false],
    ['invalid refresh time',c,{...s,lastRefreshAt:2200},r,false],
    ['invalid time',c,s,{...r,committedAt:Infinity},false],
    ['raw device value',c,{...s,deviceOS:'raw user agent'},r,false],
    ['missing refresh allowed',c,{...s,lastRefreshAt:null},r,true]
  ];
  for(const [name,a,b,d,expected] of cases){
    const out=correlate(a,b,d);
    if((out.status==='candidate_only')!==expected) throw Error(name);
    if(expected && Object.keys(out.row).sort().join(',')!=='auth_session_id,browser,device_os,evidence_kind,last_refresh_at,owner_id,signed_in_at,signed_out_at') throw Error('output shape');
  }
  return cases.length;
}

export { correlate, selfTest };

// R61 isolated proof of concept. Synthetic records only; not an auth integration.
// This tests a proposed evidence contract, not the shape of native Supabase logs.
'use strict';
function correlate(owner, snapshot, event) {
  if(!owner || !snapshot || !event) return null;
  if(snapshot.owner!==owner || event.owner!==owner) return null;
  if(typeof snapshot.sessionId!=='string'||!snapshot.sessionId||event.sessionId!==snapshot.sessionId) return null;
  if(event.source!=='verified-server' || event.type!=='session_signed_out' || event.scope!=='local') return null;
  if(!Number.isFinite(snapshot.startedAt)||!Number.isFinite(event.at)||event.at<snapshot.startedAt) return null;
  return {device:snapshot.device, startedAt:snapshot.startedAt, endedAt:event.at};
}
const a={owner:'synthetic-a',sessionId:'session-a1',device:'Test browser A',startedAt:100};
const a2={...a,sessionId:'session-a2',device:'Test browser B'};
const b={...a,owner:'synthetic-b',sessionId:'session-b1'};
const e={owner:a.owner,sessionId:a.sessionId,source:'verified-server',type:'session_signed_out',scope:'local',at:200};
let count=0;
function check(name, condition){if(!condition)throw Error(name);count++}
check('exact same owner and session',correlate(a.owner,a,e)?.endedAt===200);
check('same owner other session denied',correlate(a.owner,a2,e)===null);
check('different owner denied',correlate(b.owner,b,e)===null);
check('caller owner mismatch',correlate(b.owner,a,e)===null);
check('missing event session denied',correlate(a.owner,a,{...e,sessionId:undefined})===null);
check('missing snapshot session denied',correlate(a.owner,{...a,sessionId:undefined},e)===null);
check('browser claim denied',correlate(a.owner,a,{...e,source:'browser'})===null);
check('global scope cannot prove individual logout',correlate(a.owner,a,{...e,scope:'global'})===null);
check('others scope cannot prove individual logout',correlate(a.owner,a,{...e,scope:'others'})===null);
check('missing scope denied',correlate(a.owner,a,{...e,scope:undefined})===null);
check('refresh is not logout',correlate(a.owner,a,{...e,type:'refresh'})===null);
check('expired is not explicit logout',correlate(a.owner,a,{...e,type:'expired'})===null);
check('disappearance is not explicit logout',correlate(a.owner,a,null)===null);
check('invalid event time denied',correlate(a.owner,a,{...e,at:NaN})===null);
check('event before start denied',correlate(a.owner,a,{...e,at:99})===null);
check('invalid start time denied',correlate(a.owner,{...a,startedAt:NaN},e)===null);
check('no raw event or session ID in output',Object.keys(correlate(a.owner,a,e)).sort().join(',')==='device,endedAt,startedAt');
console.log('R61 synthetic evidence checks passed: '+count);

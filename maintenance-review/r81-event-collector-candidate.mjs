// R81 review-only collector capability gate; parent R80 7cc90a2.
// No runtime import, HTTP endpoint, external request, credentials, DB access,
// event persistence, auth trigger or logout execution.
// All capability/evidence flags here are synthetic interface fixtures,
// NOT verification or provider attestations. This gate never delivers receipts.
// The native hosted provider has no verified adapter to this contract.
// R80 correlate() and R79 table/RPC remain untouched.
//
// Future server adapter requirements:
// - Verify caller with Auth and the existing session_access_ok gate; derive owner
//   and current session from verified claims and an owner-scoped active row.
// - Never accept a browser-supplied owner, session ID, scope or evidence record.
// - Use server-generated operation ID; exact local-only intent; no global/others.
// - Obtain provider-authenticated committed evidence binding the owner, session,
//   operation, explicit action, actual affected-session count and commit time.
// - If the provider cannot supply this, leave history unavailable. Never mint a
//   receipt from a 204, a before/after snapshot, log proximity, or row deletion.
// - Only after evidence-source acceptance, hand verified inputs to R80 correlate;
//   no retries of uncertain logout; do not alter existing sign-out behavior.
// - Never block normal logout on history collection; no tokens or raw logs saved.
// - No persistent history before retention/privacy and isolated staging approval.
//
// References reviewed:
// https://supabase.com/docs/guides/auth/auth-hooks
// https://supabase.com/docs/guides/auth/audit-logs
// https://supabase.com/docs/guides/auth/signout
// https://github.com/supabase/auth/blob/master/internal/api/logout.go
// Upstream is not a guarantee of the hosted version. No logout hook documented;
// upstream native logout transaction emits an empty 204 response.
// Do not install triggers on auth.sessions or auth.audit_log_entries.

function collectorDecision({enabled=false, providerCapability=null, evidence=null}={}) {
  // Offline review only. No external inputs should reach a future trusted adapter.
  // A capability name or flag alone never establishes provider authenticity.
  if(enabled!==true) return {status:'disabled',deliver:false};
  if(providerCapability!== 'atomic_exact_session_logout_receipt_v1') return {status:'unsupported_provider',deliver:false};
  if(!evidence || evidence.origin!=='provider_transaction_commit' ||
     evidence.commitConfirmed!==true || evidence.exactSessionConfirmed!==true ||
     evidence.operationBindingConfirmed!==true ||
     evidence.scopeConfirmed!=='local' || evidence.affectedSessions!==1 ||
     evidence.transportVerified!==true) return {status:'insufficient_evidence',deliver:false};
  // No actual provider capability adapter has been verified. Even a fixture
  // matching the proposed interface MUST NOT become a receipt or be delivered.
  return {status:'candidate_contract_only',deliver:false};
}

function collectorSelfTest(){
 const p='atomic_exact_session_logout_receipt_v1';
 const e={origin:'provider_transaction_commit',commitConfirmed:true,exactSessionConfirmed:true,operationBindingConfirmed:true,scopeConfirmed:'local',affectedSessions:1,transportVerified:true};
 const cases=[
  ['default disabled',{},'disabled'],
  ['disabled even with evidence',{providerCapability:p,evidence:e},'disabled'],
  ['native hosted API unsupported',{enabled:true,providerCapability:'supabase_logout_204',evidence:e},'unsupported_provider'],
  ['unknown provider',{enabled:true},'unsupported_provider'],
  ['no evidence',{enabled:true,providerCapability:p},'insufficient_evidence'],
  ['ordinary 204',{enabled:true,providerCapability:p,evidence:{status:204}},'insufficient_evidence'],
  ['audit only',{enabled:true,providerCapability:p,evidence:{...e,origin:'audit_log'}},'insufficient_evidence'],
  ['deleted row only',{enabled:true,providerCapability:p,evidence:{...e,origin:'session_missing'}},'insufficient_evidence'],
  ['uncommitted',{enabled:true,providerCapability:p,evidence:{...e,commitConfirmed:false}},'insufficient_evidence'],
  ['ambiguous session',{enabled:true,providerCapability:p,evidence:{...e,exactSessionConfirmed:false}},'insufficient_evidence'],
  ['no operation binding',{enabled:true,providerCapability:p,evidence:{...e,operationBindingConfirmed:false}},'insufficient_evidence'],
  ['global scope',{enabled:true,providerCapability:p,evidence:{...e,scopeConfirmed:'global'}},'insufficient_evidence'],
  ['others scope',{enabled:true,providerCapability:p,evidence:{...e,scopeConfirmed:'others'}},'insufficient_evidence'],
  ['multiple deletions',{enabled:true,providerCapability:p,evidence:{...e,affectedSessions:2}},'insufficient_evidence'],
  ['unverified transport',{enabled:true,providerCapability:p,evidence:{...e,transportVerified:false}},'insufficient_evidence'],
  ['complete fixture never produces actual receipt',{enabled:true,providerCapability:p,evidence:e},'candidate_contract_only']
 ];
 for(const [name,input,status] of cases){const out=collectorDecision(input);if(out.status!==status||out.deliver!==false||Object.keys(out).length!==2)throw new Error(name);}
 return cases.length;
}

export { collectorDecision, collectorSelfTest };

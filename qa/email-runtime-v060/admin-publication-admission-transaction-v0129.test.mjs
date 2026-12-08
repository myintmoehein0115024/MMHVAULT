// Run against pinned V0129 candidate and V090 policy copied alongside it; no live pool.
import {ADMISSION_SQL,makePublicationAdmissionTransaction} from './admin-publication-admission-transaction-v0129.mjs';
import {createAppPublicationPolicy} from './admin-publication-policy-reference-v090.mjs';
async function runTests(api,policy){
 const uuid=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
 const actor={actorId:uuid(1),sessionId:uuid(2),verified:true,canPublishApp:true},id=uuid(3),ids=[uuid(4),uuid(5)],draft={category:"updates",audience:"multiple",ids,title:"Fixture",body:"Fixture"},recipients=ids.map(id=>({id,eligible:true,groups:["personal"]})),plan=policy.preview({actor,input:draft,recipients,now:1000,publicationId:id});
 const results=[];
 for(const scenario of ["final","first_step","short_count","missing_rows","wrong_recipient","duplicate_inbox","malformed_inbox","receipt_error","audit_error","expired_after_write","commit_error","cancel"]){
  const calls=[];let releases=[],fresh=true;
  const answer=(rows)=>({rowCount:rows.length,rows});
  const c={async query(q,args=[]){
   calls.push({q,args});const S=api.ADMISSION_SQL;
   if(q===S.fresh)return answer([{fresh}]);
   if(q===S.ensure)return {rowCount:0};
   if(q===S.touch)return {rowCount:1};
   if(q===S.slot)return answer([{actor_id:actor.actorId,active_publication_id:id}]);
   if(q===S.ledger)return answer([{publication_id:id,actor_id:actor.actorId,session_id:actor.sessionId,recipient_count:2,expires:1300,required_steps:2,confirmed_step:scenario==="first_step"?0:1,state:"pending"}]);
   if(q===S.payload)return answer([{created:1000,plan:{draft:plan.draft,ids:plan.ids}}]);
   if(q===S.consume||q===S.advance||q===S.cancel||q===S.cancelAudit)return {rowCount:1};
   if(q===S.inbox){
    if(scenario==="receipt_error")throw Error("fixture");
    if(scenario==="short_count")return answer([{recipient_id:ids[0],inbox_id:uuid(10)}]);
    if(scenario==="missing_rows")return {rowCount:2};
    if(scenario==="wrong_recipient")return answer([{recipient_id:ids[0],inbox_id:uuid(10)},{recipient_id:uuid(9),inbox_id:uuid(11)}]);
    if(scenario==="duplicate_inbox")return answer(ids.map(recipient_id=>({recipient_id,inbox_id:uuid(10)})));
    if(scenario==="malformed_inbox")return answer(ids.map(recipient_id=>({recipient_id,inbox_id:"invalid"})));
    if(scenario==="expired_after_write")fresh=false;
    return answer(ids.slice().reverse().map((recipient_id,i)=>({recipient_id,inbox_id:uuid(i+10)})));
   }
   if(q===S.audit){if(scenario==="audit_error")throw Error("fixture");return {rowCount:1}}
   if(q==="COMMIT"&&scenario==="commit_error")throw Error("unknown commit");
   if(["BEGIN ISOLATION LEVEL SERIALIZABLE","COMMIT","ROLLBACK"].includes(q))return {};
   throw Error("Unexpected query");
  },release(x){releases.push(x)}};
  const tx=api.makePublicationAdmissionTransaction({pool:{connect:async()=>c},authorizeCurrent:async()=>actor,resolveAudience:async()=>({complete:true,rows:recipients}),publicationPolicy:policy,authorizationDeadline:()=>1400});
  let ok=false;try{await tx(async t=>{await t.authorizeCurrent({fixture:true});await t.lockActorSlot(actor.actorId);await t.readActive(actor.actorId);if(scenario==="cancel")return t.cancelActive(actor.actorId,id);return t.confirmActive(actor.actorId,id,draft,scenario==="first_step"?1:2,2,1100)});ok=true}catch{}
  const S=api.ADMISSION_SQL,qs=calls.map(x=>x.q),receipt=calls.find(x=>x.q===S.inbox),success=["final","first_step","cancel"].includes(scenario);
  let pass=ok===success&&releases.length===1;
  if(scenario==="final")pass&&=qs.indexOf(S.consume)<qs.indexOf(S.inbox)&&qs.indexOf(S.inbox)<qs.indexOf(S.audit)&&qs.at(-1)==="COMMIT"&&JSON.stringify(receipt.args)===JSON.stringify([ids,"updates","Fixture","Fixture",id]);
  else if(scenario==="first_step"||scenario==="cancel")pass&&=!receipt&&!qs.includes(S.audit)&&qs.at(-1)==="COMMIT";
  else if(scenario==="commit_error")pass&&=releases[0]===true&&qs.filter(x=>x==="COMMIT").length===1&&!qs.includes("ROLLBACK");
  else pass&&=qs.at(-1)==="ROLLBACK"&&!qs.includes("COMMIT")&&(["audit_error","expired_after_write"].includes(scenario)||!qs.includes(S.audit));
  results.push({scenario,pass:!!pass});
 }
 return results;
}
const results=await runTests({ADMISSION_SQL,makePublicationAdmissionTransaction},createAppPublicationPolicy());
for(const r of results)console.log((r.pass?'PASS ':'FAIL ')+r.scenario);
if(results.some(r=>!r.pass))throw Error('Receipt transaction regression');

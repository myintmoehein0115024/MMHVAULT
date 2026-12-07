/* REVIEW ONLY: server-only PostgreSQL storage adapter. No driver, credentials,
 * real auth verifier, network listener, role grant or production wiring.
 * Use a dedicated staging role and authenticated session verification; the
 * supplied transaction runner MUST commit only after callback success and
 * rollback all changes on errors, including connection errors. Never expose
 * this adapter to a browser or permit arbitrary callbacks from clients. */
export function createM004PgGate({enabled=false,transaction,checkSession}={}){
 const reply=(status,error)=>({status,body:{error},headers:{"cache-control":"no-store"}});
 if(!enabled)return async()=>reply(503,"closed");
 if(typeof transaction!=="function"||typeof checkSession!=="function")throw Error("Trusted server transaction and session check required");
 const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
 const one=(r)=>{if(!r||!Array.isArray(r.rows)||r.rows.length!==1)throw Error("Expected one row");return r.rows[0]};
 const gate=async c=>one(await c.query("SELECT enabled, generation::text, admissions, mutations, (expires_at > clock_timestamp()) AS live FROM m004_staging_candidate.gate WHERE singleton=true FOR UPDATE"));
 const owner=async(c,s)=>{
  const r=await c.query("SELECT workspace FROM m004_staging_candidate.workspaces WHERE user_id=$1::uuid AND allowed=true",[s.userId]);
  if(!r||r.rows.length!==1)return null;
  const w=r.rows[0].workspace;
  return typeof w==="string"&&/^synthetic-[A-Za-z0-9_-]{1,110}$/.test(w)?w:null;
 };
 const open=g=>g.enabled===true&&g.live===true;
 const no=()=>reply(403,"forbidden");
 return async function withGate(s,fn){
  if(!s||s.active!==true||s.aal!=="aal2"||!uuid(s.userId)||!uuid(s.sessionId)||typeof fn!=="function")return no();
  // transaction must use one physical connection, resolve only after COMMIT,
  // roll back on rejection; never retry automatically. Session check MUST be
  // authoritative, scoped to verified claims and the same staging project.
  const admission=await transaction(async c=>{
   const g=await gate(c);
   if(!open(g)||await checkSession(c,s)!==true)return {denied:no()};
   const w=await owner(c,s);if(!w)return {denied:no()};
   if(g.admissions>=40)return {denied:reply(429,"request-limit")};
   const r=await c.query("UPDATE m004_staging_candidate.gate SET admissions=admissions+1 WHERE singleton=true AND enabled AND expires_at>clock_timestamp() AND admissions<40 RETURNING generation::text");
   if(r.rows.length!==1)return {denied:reply(403,"closed")};
   return {workspace:w,generation:one(r).generation};
  });
  if(admission.denied)return admission.denied;
  // Admission commits independently: a later failed operation still consumes
  // its request slot. A lost admission response may consume a slot without work.
  return transaction(async c=>{
   const g=await gate(c);
   if(!open(g)||g.generation!==admission.generation||await checkSession(c,s)!==true||await owner(c,s)!==admission.workspace)return no();
   const w=admission.workspace;let alive=true,attempted=false;
   const q=async(sql,args)=>{if(!alive)throw Error("Transaction closed");return c.query(sql,args)};
   const tx={
    owner:w,
    readConfig:async()=>{const r=one(await q("SELECT config, revision::text FROM m004_staging_candidate.workspaces WHERE workspace=$1",[w]));if(String(r.config.revision)!==r.revision||r.config.owner!==w)throw Error("Stored configuration mismatch");return r.config},
    readGraph:async()=>one(await q("SELECT graph FROM m004_staging_candidate.workspaces WHERE workspace=$1",[w])).graph,
    readReceipt:async op=>{if(!uuid(op))throw Error("Invalid operation");const r=await q("SELECT request, result FROM m004_staging_candidate.receipts WHERE workspace=$1 AND operation_id=$2::uuid",[w,op]);return r.rows[0]||null},
    listReceipts:async(after,limit)=>{if(!(after===null||uuid(after))||!Number.isInteger(limit)||limit<1||limit>8)throw Error("Invalid page");return (await q("SELECT result FROM m004_staging_candidate.receipts WHERE workspace=$1 AND ($2::uuid IS NULL OR operation_id>$2::uuid) ORDER BY operation_id LIMIT $3",[w,after,limit])).rows},
    commitChange:async x=>{
     if(attempted)throw Error("Repeated commit attempt");attempted=true;
     if(!x||!uuid(x.operationId)||!Number.isSafeInteger(x.expectedRevision)||x.expectedRevision<0||x.config?.owner!==w||x.config.revision!==x.expectedRevision+1||x.result?.operationId!==x.operationId||x.result?.revision!==String(x.config.revision)||x.result?.status!=="committed"||typeof x.request!=="string"||x.request.length>100000||JSON.stringify(x.config).length>5000000)throw Error("Invalid change");
     if(await checkSession(c,s)!==true)throw Error("Session revoked");
     const cap=await q("UPDATE m004_staging_candidate.gate SET mutations=mutations+1 WHERE singleton=true AND generation=$1::uuid AND enabled AND expires_at>clock_timestamp() AND mutations<8 RETURNING mutations",[admission.generation]);
     if(cap.rows.length!==1)return false;
     const updated=await q("UPDATE m004_staging_candidate.workspaces SET config=$1::jsonb,revision=revision+1 WHERE workspace=$2 AND revision=$3::bigint AND allowed=true RETURNING revision::text",[JSON.stringify(x.config),w,String(x.expectedRevision)]);
     if(one(updated).revision!==String(x.config.revision))throw Error("CAS conflict");
     one(await q("INSERT INTO m004_staging_candidate.receipts(workspace,operation_id,request,result) VALUES($1,$2::uuid,$3,$4::jsonb) RETURNING operation_id",[w,x.operationId,x.request,JSON.stringify(x.result)]));
     return true;
    }
   };
   try{return await fn(Object.freeze(tx))}finally{alive=false}
  });
 };
}

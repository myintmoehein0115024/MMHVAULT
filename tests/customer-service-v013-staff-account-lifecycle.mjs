// Offline V0.13 account lifecycle reference. Synthetic credential versions, never passwords.
// Not a runtime authorization boundary, database migration, or live provider integration.
function createStaffLifecycleFixture(){
 const accounts=new Map(),ops=new Map(),audit=[],admins=new Set(["fixture-admin"]);
 const valid=x=>typeof x==="string"&&/^demo-[a-z0-9-]{1,24}$/.test(x);
 const admin=c=>c?.realm==="admin"&&c.aal===2&&admins.has(c.id)&&c.active===true;
 const out=(ok,code,extra={})=>({ok,code,...extra});
 const read=id=>{const a=accounts.get(id);return a?{...a}:null};
 const record=(ctx,a,action,op)=>audit.push({actor:ctx.id,id:a.id,action,revision:a.revision,epoch:a.epoch,op});
 function command(ctx,p){
  if(!admin(ctx))return out(false,"denied");
  if(!p||Object.keys(p).sort().join(",")!=="action,confirm,expected,id,op"||p.confirm!==true||!valid(p.id)||!valid(p.op)||!Number.isSafeInteger(p.expected)||p.expected<0||!["create","reset","disable","enable","revoke"].includes(p.action))return out(false,"invalid");
  const old=ops.get(p.op),binding=JSON.stringify([ctx.id,p.id,p.action,p.expected]);
  if(old)return old.binding===binding?out(true,old.state,{revision:old.revision}):out(false,"operation-conflict");
  let a=accounts.get(p.id);
  if(p.action==="create"){
   if(a||p.expected!==0)return out(false,"revision-conflict");
   a={id:p.id,revision:1,epoch:1,enabled:false,credentialVersion:0,pending:p.op};
   accounts.set(p.id,a);ops.set(p.op,{binding,id:p.id,action:p.action,state:"pending",revision:a.revision});record(ctx,a,"create-pending",p.op);return out(true,"pending",{revision:a.revision});
  }
  if(!a||a.revision!==p.expected)return out(false,"revision-conflict");
  if(a.pending)return out(false,"pending-exists");
  if(p.action==="enable"&&(a.enabled||a.credentialVersion<1)||p.action==="disable"&&!a.enabled)return out(false,"state-conflict");
  a.epoch++;a.revision++;
  if(p.action==="reset"){a.enabled=false;a.pending=p.op;ops.set(p.op,{binding,id:p.id,action:p.action,state:"pending",revision:a.revision});record(ctx,a,"reset-pending",p.op);return out(true,"pending",{revision:a.revision})}
  if(p.action==="disable")a.enabled=false;
  if(p.action==="enable")a.enabled=true;
  ops.set(p.op,{binding,id:p.id,action:p.action,state:"committed",revision:a.revision});record(ctx,a,p.action,p.op);return out(true,"committed",{revision:a.revision});
 }
 // In a real service evidence must come only from a trusted independent provider adapter.
 // This fixture accepts a synthetic provider outcome, never an employee/browser assertion.
 function reconcile(ctx,op,evidence){
  if(!admin(ctx))return out(false,"denied");
  const o=ops.get(op);if(!o||o.state!=="pending")return out(false,"not-pending");
  const a=accounts.get(o.id);if(!a||a.pending!==op||a.revision!==o.revision)return out(false,"revision-conflict");
  if(!evidence||evidence.fixtureProvider!==true||evidence.op!==op||evidence.id!==a.id||evidence.outcome!=="confirmed"||evidence.credentialVersion!==a.credentialVersion+1)return out(false,"unconfirmed");
  a.credentialVersion=evidence.credentialVersion;a.pending=null;a.enabled=false;a.revision++;
  o.state="committed";o.revision=a.revision;record(ctx,a,o.action+"-confirmed",op);
  return out(true,"committed",{revision:a.revision});
 }
 function grant(id){const a=accounts.get(id);return a&&a.enabled&&!a.pending&&a.credentialVersion>0?{id:a.id,epoch:a.epoch,credentialVersion:a.credentialVersion}:null}
 function check(g){const a=g&&grant(g.id);return !!a&&a.epoch===g.epoch&&a.credentialVersion===g.credentialVersion}
 return {command,reconcile,grant,check,read,audit:()=>audit.map(x=>({...x})),revokeAdmin:()=>admins.clear()};
}
async function regressionLifecycle(createAdmission){
 const t=[],check=(name,v)=>{if(!v)throw Error("FAIL "+name);t.push(name)};
 const m=createStaffLifecycleFixture(),a={id:"fixture-admin",realm:"admin",aal:2,active:true},staff={id:"demo-agent",realm:"staff",aal:2,active:true},id="demo-agent";
 const cmd=(action,expected,op,ctx=a,extra={})=>m.command(ctx,{action,expected,id,op:"demo-"+op,confirm:true,...extra});
 const ev=(op,version,extra={})=>({fixtureProvider:true,op:"demo-"+op,id,outcome:"confirmed",credentialVersion:version,...extra});
 check("staff cannot create",cmd("create",0,"one",staff).code==="denied");
 check("low MFA cannot create",cmd("create",0,"one",{...a,aal:1}).code==="denied");
 check("confirmation required",cmd("create",0,"one",a,{confirm:false}).code==="invalid");
 check("reject raw password field",cmd("create",0,"one",a,{password:"synthetic"}).code==="invalid");
 check("create is disabled pending",cmd("create",0,"one").code==="pending"&&!m.grant(id));
 check("duplicate create same result",cmd("create",0,"one").code==="pending"&&m.audit().length===1);
 check("operation binding rejects changed action",cmd("reset",0,"one").code==="operation-conflict");
 check("pending prevents enable",cmd("enable",1,"enable-early").code==="pending-exists");
 check("uncertain provider no activation",m.reconcile(a,"demo-one",ev("one",1,{outcome:"uncertain"})).code==="unconfirmed"&&!m.grant(id));
 check("wrong credential version denied",m.reconcile(a,"demo-one",ev("one",2)).code==="unconfirmed");
 check("wrong provider operation denied",m.reconcile(a,"demo-one",ev("wrong",1)).code==="unconfirmed");
 check("staff cannot reconcile",m.reconcile(staff,"demo-one",ev("one",1)).code==="denied");
 check("confirmed creation still disabled",m.reconcile(a,"demo-one",ev("one",1)).ok&&!m.grant(id)&&m.read(id).revision===2);
 check("reconcile repeat no extra audit",!m.reconcile(a,"demo-one",ev("one",1)).ok&&m.audit().length===2);
 check("enable stale revision denied",cmd("enable",1,"stale").code==="revision-conflict");
 check("enable confirmed account",cmd("enable",2,"enable").ok&&!!m.grant(id));
 const old=m.grant(id);check("active grant",m.check(old));
 const origin="https://fixture.invalid";let pendingSeq=0,sessionSeq=0;const pending=new Map(),sessions=new Map();
 const token=(kind,n)=>"fixture_"+kind+"_"+String(n).padStart(32,"0");
 const h=createAdmission({enabled:true,origin,ingress:async()=>({trusted:true,key:"fixture-ip"}),reserve:async()=>true,beginPassword:async x=>{const g=m.grant(x.account);if(!g||x.password!=="fixture-only")return null;const k=token("pending",++pendingSeq);pending.set(k,g);return {ok:true,stage:"mfa_required",pending:k}},completeMfa:async x=>{const g=pending.get(x.pending);pending.delete(x.pending);if(!m.check(g)||x.code!=="123456")return null;const k=token("session",++sessionSeq);sessions.set(k,g);return {ok:true,aal:2,staffSession:k}},checkSession:async x=>m.check(sessions.get(x.session))?{ok:true,aal:2,realm:"staff"}:null,revokeSession:async x=>{pending.delete(x.pending);sessions.delete(x.session);return true}});
 const call=(route,body={},extra={})=>h({method:"POST",origin,contentType:"application/json",route,body:JSON.stringify(body),...extra}),login=()=>call("login",{account:id,password:"fixture-only"}),cookie=r=>r.cookies.find(x=>!x.includes("Max-Age=0")).split(";")[0].split("=")[1],mfa=p=>call("mfa",{code:"123456"},{pendingCookie:p}),status=s=>call("status",{},{staffCookie:s});
 const p1=cookie(await login()),s1=cookie(await mfa(p1)),p2=cookie(await login());
 check("existing session authorized",(await status(s1)).status===200);
 check("reset atomically disables and revokes",cmd("reset",3,"reset").code==="pending"&&!m.check(old)&&!m.grant(id));
 check("old session rejected after reset",(await status(s1)).status===403);
 check("pending MFA rejected after reset",(await mfa(p2)).status===403);
 check("login denied while reset pending",(await login()).status===403);
 check("reset uncertain remains disabled",!m.reconcile(a,"demo-reset",ev("reset",2,{outcome:"uncertain"})).ok&&!m.grant(id));
 check("reset confirmation stays disabled",m.reconcile(a,"demo-reset",ev("reset",2)).ok&&!m.grant(id));
 check("explicit enable after reset",cmd("enable",5,"enable2").ok&&m.grant(id).credentialVersion===2);
 const s2=cookie(await mfa(cookie(await login())));
 check("new session works old remains denied",(await status(s2)).status===200&&(await status(s1)).status===403);
 check("revoke sessions preserves enabled",cmd("revoke",6,"revoke").ok&&!!m.grant(id)&&(await status(s2)).status===403);
 const s3=cookie(await mfa(cookie(await login())));
 check("disable revokes fresh session",cmd("disable",7,"disable").ok&&(await status(s3)).status===403);
 check("enable does not revive old sessions",cmd("enable",8,"enable3").ok&&(await status(s3)).status===403);
 check("no credential secret in audit",!JSON.stringify(m.audit()).includes("fixture-only")&&!JSON.stringify(m.audit()).includes("123456"));
 check("audit excludes session token",!JSON.stringify(m.audit()).includes(s3));
 m.revokeAdmin();check("revoked admin denied",cmd("disable",9,"late").code==="denied");
 return {passed:t.length,tests:t};
}
export {createStaffLifecycleFixture,regressionLifecycle};

function createLifecycle(snapshot,randomId){
 const copy=x=>JSON.parse(JSON.stringify(x)),own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
 let db=snapshot?JSON.parse(snapshot):{tick:100,actors:{a:{epoch:1,active:true},b:{epoch:1,active:true}},sessions:{a1:{actor:"a",epoch:1,aal:2,active:true},a2:{actor:"a",epoch:1,aal:2,active:true},b1:{actor:"b",epoch:1,aal:2,active:true},low:{actor:"a",epoch:1,aal:1,active:true}},ops:{},quota:{},audit:[],writes:0};let fail=false;
 const valid=x=>typeof x==="string"&&/^op-[a-f0-9]{32}$/.test(x),hash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
 const ident=sid=>{const s=own(db.sessions,sid)?db.sessions[sid]:null,a=s&&db.actors[s.actor];return a&&a.active&&s.active&&s.aal===2&&a.epoch===s.epoch?{actor:s.actor,epoch:s.epoch}:null};
 const state=(o,t)=>["issued","pending"].includes(o.state)&&o.deadline<=t?"expired":o.state;
 const minimal=(o,t)=>({op:o.op,status:state(o,t)});
 const error=status=>({status});
 const actorOp=(a,id)=>{const o=own(db.ops,id)?db.ops[id]:null;return o&&o.actor===a.actor?o:null};
 // Candidate independent gateway limiter: fixed windows, actor scoped; recovery has its own bucket.
 function admit(a,bucket){const window=Math.floor(db.tick/60),key=a.actor+":"+bucket,cap={write:6,read:12,close:4}[bucket];const q=db.quota[key];if(!q||q.window!==window)db.quota[key]={window,count:0};if(db.quota[key].count>=cap)return false;db.quota[key].count++;return true}
 function run(sid,bucket,fn,write=false){const a=ident(sid);if(!a)return error("denied");if(!admit(a,bucket))return error("limited");const next=copy(db);const v=fn(a,next);if(write){if(fail){fail=false;return error("unavailable")}db=next}return copy(v)}
 function issue(sid){return run(sid,"write",(a,n)=>{const pending=Object.values(n.ops).find(x=>x.actor===a.actor&&["issued","pending"].includes(x.state));if(pending)return minimal(pending,n.tick);
 const id=randomId();if(!valid(id)||own(n.ops,id))return error("unavailable");n.ops[id]={op:id,actor:a.actor,epoch:a.epoch,state:"issued",deadline:n.tick+60,binding:null};return minimal(n.ops[id],n.tick)},true)}
 function register(sid,id,binding){return run(sid,"write",(a,n)=>{if(!valid(id)||!hash(binding))return error("invalid");const o=actorOp(a,id);if(!o)return error("unknown");const x=n.ops[id];if(x.state==="closed")return minimal(x,n.tick);if(x.epoch!==a.epoch)return error("epoch-conflict");if(x.binding!==null&&x.binding!==binding)return error("receipt-conflict");if(state(x,n.tick)==="expired")return error("expired");if(x.state==="issued"){x.state="pending";x.binding=binding}return minimal(x,n.tick)},true)}
 function execute(sid,id,binding){return run(sid,"write",(a,n)=>{if(!valid(id)||!hash(binding))return error("invalid");const o=actorOp(a,id);if(!o)return error("unknown");const x=n.ops[id];if(x.state==="closed")return error("closed");if(x.epoch!==a.epoch)return error("epoch-conflict");if(x.state==="issued")return error("unregistered");if(x.binding!==binding)return error("receipt-conflict");if(x.state==="committed")return error("duplicate");if(state(x,n.tick)==="expired")return error("expired");x.state="committed";n.writes++;n.audit.push({op:id,actor:a.actor,event:"committed"});return error("saved")},true)}
 function close(sid,id,confirm){return run(sid,"close",(a,n)=>{if(!valid(id)||confirm!==true)return error("invalid");const o=actorOp(a,id);if(!o)return error("unknown");const x=n.ops[id];if(["issued","pending"].includes(x.state)){x.state="closed";n.audit.push({op:id,actor:a.actor,event:"closed"})}return minimal(x,n.tick)},true)}
 function read(sid,id){return run(sid,"read",(a,n)=>{if(!valid(id))return error("invalid");const o=actorOp(a,id);return o?minimal(o,n.tick):error("unknown")})}
 function list(sid){return run(sid,"read",(a,n)=>{const rows=Object.values(n.ops).filter(o=>o.actor===a.actor);return {status:"ok",pending:rows.filter(o=>["issued","pending"].includes(o.state)).map(o=>minimal(o,n.tick)),recent:rows.filter(o=>["closed","committed"].includes(o.state)).slice(-20).reverse().map(o=>minimal(o,n.tick))}})}
 return {issue,register,execute,close,read,list,snapshot:()=>JSON.stringify(db),advance:n=>{if(!Number.isSafeInteger(n)||n<0)throw Error("clock");db.tick+=n},failNext:()=>{fail=true},rotate:()=>{db.actors.a.epoch++;db.sessions.a2.epoch++},revoke:s=>{db.sessions[s].active=false}};
}

function regression1019(factory){
 let seq=0;const issuer=()=>"op-"+(++seq).toString(16).padStart(32,"0"),fake="op-"+"f".repeat(32),h1="a".repeat(64),h2="b".repeat(64);let s=factory(null,issuer);const pass=[],fail=[],check=(n,v)=>(v?pass:fail).push(n),st=x=>x.status,db=()=>JSON.parse(s.snapshot()),knowledge=()=>JSON.stringify({ops:db().ops,audit:db().audit,writes:db().writes});
 check("low assurance issue denied",st(s.issue("low"))==="denied");
 check("unknown arbitrary close creates no fence",st(s.close("a1",fake,true))==="unknown"&&Object.keys(db().ops).length===0);
 check("unknown ID execution blocked",st(s.execute("a1",fake,h1))==="unknown");
 let issued=s.issue("a1"),id=issued.op;check("server issued valid ID",issued.status==="issued"&&/^op-[a-f0-9]{32}$/.test(id));
 check("lost issue response same actor recovers",s.issue("a2").op===id&&Object.keys(db().ops).length===1);
 let before=knowledge();check("second session discovery",s.list("a2").pending[0].op===id&&knowledge()===before);
 check("other actor lookup isolated",st(s.read("b1",id))==="unknown");check("other actor closure isolated",st(s.close("b1",id,true))==="unknown");
 check("execute before registration denied",st(s.execute("a1",id,h1))==="unregistered");check("register exact ID",st(s.register("a1",id,h1))==="pending");check("write quota shared across sessions",st(s.register("a2",id,h1))==="pending"&&st(s.execute("a2",id,h1))==="limited");
 check("read remains available under write limit",st(s.read("a2",id))==="pending");
 check("close explicit confirmation",st(s.close("a2",id,false))==="invalid");s.failNext();check("close failure atomic",st(s.close("a2",id,true))==="unavailable"&&db().ops[id].state==="pending");
 check("close quota independent",st(s.close("a1",id,true))==="closed");check("close quota blocks excessive calls",st(s.close("a1",id,true))==="limited");check("closure audited once",db().audit.length===1);
 s.advance(20);check("window reset does not reset ID",st(s.execute("a1",id,h1))==="closed");const id2=s.issue("a1").op;check("fresh issuance after closure",id2!==id);
 check("register id2",st(s.register("a2",id2,h1))==="pending");check("different digest blocked",st(s.register("a1",id2,h2))==="receipt-conflict");s.failNext();check("execution atomic failure",st(s.execute("a1",id2,h1))==="unavailable"&&db().writes===0&&db().ops[id2].state==="pending");check("execute retry exact",st(s.execute("a2",id2,h1))==="saved"&&db().writes===1);
 check("committed cannot close",st(s.close("a1",id2,true))==="committed");
 s=factory(s.snapshot(),issuer);check("quota survives snapshot restore",st(s.execute("a1",id2,h1))==="limited");check("terminal survives snapshot",st(s.read("a1",id2))==="committed");
 s.advance(60);check("duplicate after window reset",st(s.execute("a1",id2,h1))==="duplicate"&&db().writes===1);
 const id3=s.issue("a1").op;s.advance(60);check("expiry boundary",st(s.read("a2",id3))==="expired");check("expired admission blocked",st(s.register("a2",id3,h1))==="expired");check("expired issue not silently replaced",s.issue("a1").op===id3);
 s.rotate();check("old epoch denied",st(s.read("a1",id3))==="denied");check("new epoch sees expired",st(s.read("a2",id3))==="expired");check("new epoch cannot register old",st(s.register("a2",id3,h1))==="epoch-conflict");check("new epoch close",st(s.close("a2",id3,true))==="closed");
 const id4=s.issue("a2").op;check("no arbitrary registration",st(s.register("a2",fake,h1))==="unknown");check("close issued before registration",st(s.close("a2",id4,true))==="closed");s.advance(60);check("late registration denied",st(s.register("a2",id4,h1))==="closed");
 const other=s.issue("b1").op;check("separate actor budget",typeof other==="string"&&other!==id4);
 before=knowledge();for(let i=0;i<12;i++)s.read("a2",id2);check("read throttle",st(s.read("a2",id2))==="limited");check("read does not change knowledge journal",knowledge()===before);check("close still available under read throttle",st(s.close("a2",id4,true))==="closed");
 s.advance(60);check("read reset",st(s.read("a2",id2))==="committed");check("minimal recent no digest",!JSON.stringify(s.list("a2")).includes(h1));s.revoke("a2");check("revoked identity denied",st(s.list("a2"))==="denied");
 return {passed:pass.length,pass,fail};
}
export {createLifecycle,regression1019};

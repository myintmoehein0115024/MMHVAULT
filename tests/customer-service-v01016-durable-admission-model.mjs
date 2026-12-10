function createJournalFixture(serialized,digest){
 const copy=x=>JSON.parse(JSON.stringify(x)),own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k),id=x=>typeof x==="string"&&/^[a-z][a-z0-9-]{0,63}$/.test(x)&&!["constructor","prototype"].includes(x);
 let db=serialized?JSON.parse(serialized):{now:100,generation:1,revision:0,actors:{a:{role:"author",epoch:1},b:{role:"author",epoch:1},m:{role:"member",epoch:1}},sessions:{a1:{actor:"a",epoch:1,aal:2,active:true,expires:10000},a2:{actor:"a",epoch:1,aal:2,active:true,expires:10000},b1:{actor:"b",epoch:1,aal:2,active:true,expires:10000},m1:{actor:"m",epoch:1,aal:2,active:true,expires:10000},low:{actor:"a",epoch:1,aal:1,active:true,expires:10000}},ops:{},drafts:{},audit:[]};
 let fail=false,busy=false;
 function tx(fn,write=false){if(busy)throw Error("busy");busy=true;try{const n=copy(db),v=fn(n);if(write){if(fail){fail=false;throw Error("injected")}db=n}return copy(v)}finally{busy=false}}
 const identity=(n,sid)=>{const s=own(n.sessions,sid)?n.sessions[sid]:null,a=s&&n.actors[s.actor];return s&&a&&s.active&&s.aal===2&&s.epoch===a.epoch&&s.expires>n.now&&a.role==="author"?{id:s.actor,epoch:a.epoch}:null};
 const status=(s,extra={})=>({status:s,...extra}),valid=q=>q&&Object.keys(q).sort().join(",")==="body,expected,generation,id,op"&&id(q.id)&&id(q.op)&&Number.isSafeInteger(q.expected)&&q.expected>=0&&Number.isSafeInteger(q.generation)&&q.generation>0&&typeof q.body==="string"&&q.body.length>0&&q.body.length<=4000;
 const minimal=(o,n)=>({op:o.op,status:o.state==="pending"&&o.deadline<=n.now?"expired":o.state});
 const key=(a,op)=>a.id+":"+op;
 function register(sid,q,confirm){if(!valid(q)||confirm!==true)return status("invalid");return tx(n=>{const a=identity(n,sid);if(!a)return status("denied");const k=key(a,q.op),h=digest(q);if(!/^[a-f0-9]{64}$/.test(h))return status("invalid");const old=n.ops[k];if(old){if(old.epoch!==a.epoch)return status("epoch-conflict");if(old.digest!==h)return status("receipt-conflict");return minimal(old,n)}if(q.generation!==n.generation)return status("generation-conflict");if(Object.values(n.ops).some(o=>o.actor===a.id&&o.state==="pending"))return status("pending-exists");n.ops[k]={actor:a.id,epoch:a.epoch,op:q.op,digest:h,state:"pending",deadline:n.now+60};return minimal(n.ops[k],n)},true)}
 function save(sid,q,confirm){if(!valid(q)||confirm!==true)return status("invalid");return tx(n=>{const a=identity(n,sid);if(!a)return status("denied");const o=n.ops[key(a,q.op)];if(!o)return status("unregistered");if(o.state==="closed")return status("closed");if(o.epoch!==a.epoch)return status("epoch-conflict");if(o.digest!==digest(q))return status("receipt-conflict");if(q.generation!==n.generation)return status("generation-conflict");if(o.state==="committed")return status("duplicate",{revision:o.result.revision});if(o.deadline<=n.now)return status("expired");const d=n.drafts[q.id];if(d&&d.actor!==a.id)return status("denied");if(q.expected!==(d?.revision??0))return status("revision-conflict");n.drafts[q.id]={actor:a.id,revision:q.expected+1,body:q.body};o.state="committed";o.result={revision:q.expected+1};n.audit.push({actor:a.id,op:q.op,revision:++n.revision});return status("saved",{revision:o.result.revision})},true)}
 function close(sid,op,confirm){if(!id(op)||confirm!==true)return status("invalid");return tx(n=>{const a=identity(n,sid);if(!a)return status("denied");const o=n.ops[key(a,op)];if(!o)return status("unknown");if(o.state==="pending")o.state="closed";return minimal(o,n)},true)}
 function list(sid){return tx(n=>{const a=identity(n,sid);if(!a)return status("denied");const rows=Object.values(n.ops).filter(o=>o.actor===a.id);const pending=rows.find(o=>o.state==="pending");return status("ok",{pending:pending?minimal(pending,n):null,recent:rows.filter(o=>o.state!=="pending").slice(-20).reverse().map(o=>minimal(o,n))})})}
 function lookup(sid,op){if(!id(op))return status("invalid");return tx(n=>{const a=identity(n,sid);if(!a)return status("denied");const o=n.ops[key(a,op)];return o?minimal(o,n):status("unknown")})}
 return {register,save,close,list,lookup,snapshot:()=>JSON.stringify(db),failNext(){fail=true},advanceTime(n){db.now+=n},advanceGeneration(){db.generation++},revoke(s){db.sessions[s].active=false},rotate(){db.actors.a.epoch++;db.sessions.a2.epoch=db.actors.a.epoch}};
}

function regression1016(factory){
 // Fixture-only digest oracle; no production hashing implementation.
 const payloads=["First","Second","Different","Third","Fourth"];const hash=q=>{const i=payloads.indexOf(q.body);if(i<0)throw Error("unknown fixture body");const n=i+1+q.expected*8+q.generation*64+["demo","other-demo","new-demo"].indexOf(q.id)*512;return n.toString(16).padStart(64,"0")};
 let h=factory(null,hash);const pass=[],fail=[],check=(n,b)=>(b?pass:fail).push(n),q=(op,body="First",expected=0,id="demo",generation=1)=>({op,body,expected,id,generation}),st=x=>x.status,db=()=>JSON.parse(h.snapshot());
 check("unregistered save rejected",st(h.save("a1",q("first"),true))==="unregistered");
 check("member register denied",st(h.register("m1",q("first"),true))==="denied");
 check("low AAL denied",st(h.list("low"))==="denied");
 check("explicit admission confirmation",st(h.register("a1",q("first"),false))==="invalid");
 let snap=h.snapshot();h.failNext();try{h.register("a1",q("first"),true)}catch(e){check("admission rollback",e.message==="injected"&&h.snapshot()===snap)}
 check("register pending",st(h.register("a1",q("first"),true))==="pending");
 check("no body in journal",!JSON.stringify(db().ops).includes("First"));
 check("idempotent registration",st(h.register("a2",q("first"),true))==="pending"&&Object.keys(db().ops).length===1);
 check("changed binding rejected",st(h.register("a2",q("first","Different"),true))==="receipt-conflict");
 check("one pending per actor",st(h.register("a2",q("second"),true))==="pending-exists");
 check("device two discovers pending",h.list("a2").pending.op==="first");
 check("list minimal",JSON.stringify(h.list("a2").pending)==='{"op":"first","status":"pending"}');
 check("other actor cannot discover",h.list("b1").pending===null&&st(h.lookup("b1","first"))==="unknown");
 check("other actor cannot close",st(h.close("b1","first",true))==="unknown");
 check("payload mismatch rejected",st(h.save("a2",q("first","Different"),true))==="receipt-conflict");
 snap=h.snapshot();h.failNext();try{h.save("a1",q("first"),true)}catch(e){check("save rollback preserves pending",e.message==="injected"&&h.snapshot()===snap)}
 check("device two commits",st(h.save("a2",q("first"),true))==="saved");
 check("same request duplicate",st(h.save("a1",q("first"),true))==="duplicate");
 check("committed cannot close",st(h.close("a1","first",true))==="committed");
 check("terminal listing",h.list("a2").recent[0].status==="committed"&&h.list("a2").pending===null);
 check("single audit",db().audit.length===1);
 check("new operation admission",st(h.register("a1",q("second","Second",1),true))==="pending");
 h=factory(h.snapshot(),hash);
 check("restart restores pending",h.list("a2").pending.op==="second");
 h.advanceTime(60);
 check("deadline read status expired",st(h.lookup("a2","second"))==="expired");
 snap=h.snapshot();check("expired read is read-only",h.list("a1").pending.status==="expired"&&h.snapshot()===snap);
 check("expired mutation blocked",st(h.save("a2",q("second","Second",1),true))==="expired");
 check("expired pending still blocks new",st(h.register("a1",q("third","Third",1),true))==="pending-exists");
 check("close needs confirmation",st(h.close("a1","second",false))==="invalid");
 snap=h.snapshot();h.failNext();try{h.close("a2","second",true)}catch(e){check("closure rollback",e.message==="injected"&&h.snapshot()===snap)}
 check("expired explicit closure",st(h.close("a2","second",true))==="closed");
 check("late write fenced",st(h.save("a1",q("second","Second",1),true))==="closed");
 check("closed registration not reopened",st(h.register("a1",q("second","Second",1),true))==="closed");
 check("another op after close",st(h.register("a1",q("third","Third",1),true))==="pending");
 h.rotate();
 check("old session denied",st(h.list("a1"))==="denied");
 check("new epoch discovers old pending",h.list("a2").pending.op==="third");
 check("epoch cannot commit old admission",st(h.save("a2",q("third","Third",1),true))==="epoch-conflict");
 check("new epoch closes old admission",st(h.close("a2","third",true))==="closed");
 check("new epoch admission",st(h.register("a2",q("fourth","Fourth",1),true))==="pending");
 h.advanceGeneration();
 check("generation mismatch",st(h.save("a2",q("fourth","Fourth",1),true))==="generation-conflict");
 check("generation independent close",st(h.close("a2","fourth",true))==="closed");
 check("old generation new registration blocked",st(h.register("a2",q("fifth","Fourth",1),true))==="generation-conflict");
 check("new generation registration",st(h.register("a2",q("fifth","Fourth",1,"demo",2),true))==="pending");
 h.revoke("a2");check("revocation blocks recovery",st(h.lookup("a2","fifth"))==="denied");
 check("only one actual knowledge write",db().audit.length===1&&db().drafts.demo.body==="First");
 return {passed:pass.length,pass,fail};
}
export {createJournalFixture,regression1016};

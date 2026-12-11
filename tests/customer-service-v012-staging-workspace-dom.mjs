async function regressionWorkspace(code){
 const pass=[],check=(n,v)=>{if(!v)throw Error(n);pass.push(n)};
 let sequence=0;const crypto={getRandomValues(a){a.fill(++sequence);return a}};
 const lib=new Function("crypto",code.replace("export {createTransport,sameOriginSender,mountAdminSupport,mountMemberSupport};","")+"\nreturn {createTransport,sameOriginSender,mountAdminSupport,mountMemberSupport};")(crypto);
 let sent=0;const disabled=lib.createTransport({getAccessToken:async()=>"test",send:async()=>{sent++}});
 check("disabled no calls",(await disabled.call("list")).status===503&&sent===0);
 let fetchArgs;const sender=lib.sameOriginSender(async(...a)=>{fetchArgs=a;return {status:200,json:async()=>({ok:true,data:{}})}});
 await sender({route:"list",method:"POST",authorization:"Bearer fixture",body:"{}"});
 check("relative same origin endpoint",fetchArgs[0]==="/api/customer-service/list"&&fetchArgs[1].redirect==="error"&&fetchArgs[1].headers.Authorization==="Bearer fixture"&&!fetchArgs[1].body.includes("fixture"));
 let resolveToken;const t=lib.createTransport({enabled:true,getAccessToken:()=>new Promise(r=>resolveToken=r),send:async()=>{sent++}});
 const wait=t.call("list");t.invalidate();resolveToken("synthetic");check("stale token callback blocked",(await wait).status===401&&sent===0);
 class E{
  constructor(tag){this.tagName=tag;this.children=[];this._text="";this.value="";this.hidden=false;this.disabled=false;this.events={};this.ownerDocument=doc}
  get textContent(){return this._text+this.children.map(c=>c.textContent).join(" ")}set textContent(v){this._text=String(v);this.children=[]}
  get childNodes(){return this.children}
  append(...c){this.children.push(...c)}replaceChildren(...c){this._text="";this.children=c}
  addEventListener(k,f){this.events[k]=f}
  click(){if(!this.disabled)return this.onclick?.()??this.events.click?.()}
  attachShadow(){return this.shadowRoot=new Shadow()}
 }
 class Shadow extends E{constructor(){super("shadow");this.nodes={}}set innerHTML(s){for(const m of s.matchAll(/<([a-z][a-z0-9]*)\b([^>]*\bid="([^"]+)"[^>]*)>/g)){const n=new E(m[1]);n.hidden=/\bhidden\b/.test(m[2]);this.nodes[m[3]]=n;this.children.push(n)}}getElementById(id){return this.nodes[id]}}
 const doc={createElement:t=>new E(t)};
 const cid="11111111-1111-1111-1111-111111111111";let messages=[{seq:1,kind:"member",body:"First fictional question"}],rev=2,memberRev=2,notes=[],unknown=false,requests=[],sessionListeners=[];
 function fixture(role){return {enabled:true,getAccessToken:async()=>role,send:async req=>{requests.push(req);const p=JSON.parse(req.body),staff=role!=="member";const data=(d)=>({status:200,body:{ok:true,data:d}});switch(req.route){case "me":return data({identity:role==="member"?"a":"agent",role});case "list":return data({cases:[{id:cid,topic:"Help",state:"human",unread:0}]});case "detail":return data({id:cid,topic:"Help",state:"human",support:"human",owner:"agent",rev:staff?rev:memberRev,messages:[...messages],notes:[...notes],lastSeq:messages.length});case "seen":return data({id:cid});case "note":notes.push({seq:notes.length+1,body:p.body});rev++;return data({id:cid});case "send":if(unknown){unknown=false;throw Error("lost response")}messages.push({seq:messages.length+1,kind:staff?"staff":"member",body:p.body});rev++;memberRev++;return data({id:cid});default:return {status:400,body:{ok:false,code:"invalid"}}}},onSessionChange:f=>{sessionListeners.push(f);return ()=>{}}}}
 const root1=new E("div"),mem=lib.mountMemberSupport(root1,fixture("member")),M=id=>root1.shadowRoot.getElementById(id);
 await mem.start();check("member workspace ready",!M("workspace").hidden&&M("who").textContent==="a");await M("queue").children[0].click();check("member conversation composer",!M("composer").hidden&&M("note").hidden);
 M("body").value="Follow-up";await M("send").click();check("member send through service",messages.at(-1).body==="Follow-up"&&M("messages").textContent.includes("Follow-up"));
 const root2=new E("div"),staff=lib.mountAdminSupport(root2,fixture("agent")),S=id=>root2.shadowRoot.getElementById(id);await staff.start();await S("queue").children[0].click();check("staff sees same member message",S("messages").textContent.includes("Follow-up")&&!S("note").hidden);
 S("body").value="Staff-only note";await S("note").click();check("staff note projection",S("messages").textContent.includes("Staff-only note"));
 await M("refresh").click();check("member filters accidental notes",!M("messages").textContent.includes("Staff-only note"));
 S("body").value="Public answer";unknown=true;await S("send").click();check("unknown outcome visible",!S("uncertain").hidden&&S("send").disabled);
 const prior=requests.filter(x=>x.route==="send").at(-1).body;await S("retry").click();check("explicit exact request reused",requests.filter(x=>x.route==="send").at(-1).body===prior&&messages.at(-1).body==="Public answer");
 await M("refresh").click();check("member receives staff answer",M("messages").textContent.includes("Public answer")&&!M("messages").textContent.includes("Staff-only note"));
 M("body").value="Unsent";sessionListeners[0]();check("host session change clears sensitive content",M("workspace").hidden&&M("body").value===""&&M("messages").textContent==="");
 const root3=new E("div"),wrong=lib.mountAdminSupport(root3,fixture("member"));await wrong.start();check("member blocked from staff mount",root3.shadowRoot.getElementById("workspace").hidden);
 const root4=new E("div"),off=lib.mountMemberSupport(root4,{...fixture("member"),enabled:false});const before=requests.length;await off.start();check("disabled workspace never sends",requests.length===before&&root4.shadowRoot.getElementById("signin").disabled);
 mem.dispose();staff.dispose();wrong.dispose();off.dispose();check("dispose clears panel",root1.shadowRoot.children.length===0&&root2.shadowRoot.children.length===0);
 return pass;
}
export {regressionWorkspace};

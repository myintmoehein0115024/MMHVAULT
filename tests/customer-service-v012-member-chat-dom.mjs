async function simulateMember(html){
 // Minimal event/tree/shadow simulation. Not browser layout or HTML parser verification.
 const pass=[],fail=[],events={};class E{
  constructor(tag){this.tagName=tag;this.children=[];this.parent=null;this.events={};this.attrs={};this._value="";this._text="";this.hidden=false;this.disabled=false;this.checked=false;this.readOnly=false;this.className="";this.classList={contains:k=>this.className.split(/\s+/).includes(k),toggle:(k,b)=>{const c=new Set(this.className.split(/\s+/).filter(Boolean));const next=b===undefined?!c.has(k):b;if(next)c.add(k);else c.delete(k);this.className=[...c].join(" ");return next},remove:k=>{this.classList.toggle(k,false)}}}
  get value(){return this._value}set value(x){this._value=String(x)}
  get textContent(){return this._text+this.children.map(c=>c.textContent).join(" ")}set textContent(x){this._text=String(x);this.children=[]}
  append(...xs){for(const x of xs){x.parent=this;this.children.push(x);if(this.tagName==="select"&&this.children.length===1)this.value=x.value||x.textContent}}
  replaceChildren(...xs){for(const x of this.children)x.parent=null;this.children=[];this._text="";if(this.tagName==="select")this.value="";this.append(...xs)}
  addEventListener(k,f){(this.events[k]??=[]).push(f)}
  setAttribute(k,v){this.attrs[k]=String(v)}
  emit(k){if(k==="click"&&this.disabled)return;const e={target:this,preventDefault(){this.prevented=true}};for(let n=this;n;n=n.parent)for(const fn of n.events[k]??[])fn(e);return e}
  click(){this.emit("click")}
  attachShadow(){this.shadowRoot=new E("shadow");return this.shadowRoot}
  getElementById(id){return find(this,n=>n.id===id)}
  cloneNode(deep){const n=new E(this.tagName);for(const k of ["id","className","value","hidden","disabled","checked","readOnly","_text"])n[k]=this[k];n.attrs={...this.attrs};if(deep)n.append(...this.children.map(c=>c.cloneNode(true)));return n}
 }
 function find(n,p){if(p(n))return n;for(const c of n.children){const x=find(c,p);if(x)return x}return null}
 function parseKnown(markup){const root=new E("fragment");for(const m of markup.matchAll(/<([a-z][a-z0-9]*)\b([^>]*\bid="([^"]+)"[^>]*)>/g)){const n=new E(m[1]);n.id=m[3];n.hidden=/\bhidden\b/.test(m[2]);n.disabled=/\bdisabled\b/.test(m[2]);root.append(n)}
 for(const m of markup.matchAll(/<select\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/select>/g)){const n=root.getElementById(m[1]);n.replaceChildren(...[...m[2].matchAll(/<option value="([^"]*)"[^>]*>([^<]*)<\/option>/g)].map(x=>{const o=new E("option");o.value=x[1];o.textContent=x[2];return o}))}return root}
 const cut=html.indexOf('<template id="kbTemplate">'),end=html.indexOf("</template>"),root=parseKnown(html.slice(0,cut)),template=new E("template");template.id="kbTemplate";template.content=parseKnown(html.slice(cut,end));root.append(template);
 const document={getElementById:id=>root.getElementById(id),createElement:t=>new E(t),documentElement:new E("html")},window={addEventListener:(k,f)=>events[k]=f},matchMedia=()=>({matches:false});
 new Function("document","window","matchMedia",html.slice(html.indexOf("<script>")+8,html.indexOf("</script>")))(document,window,matchMedia);
 const $=id=>document.getElementById(id),K=id=>$("kbHost").shadowRoot.getElementById(id),check=(n,v)=>{try{if((typeof v==="function"?v():v)!==true)throw Error("false");pass.push(n)}catch(e){fail.push({n,error:e.message})}},btn=(root,text)=>find(root,n=>n.tagName==="button"&&n.textContent===text),go=x=>btn($("nav"),x).click(),role=v=>{$("identity").value=v;$("identity").emit("change")},set=(n,v,k="input")=>{n.value=v;n.emit(k)},tick=()=>K("advanceWindow").click(),confirm=()=>{K("confirm").checked=true;K("confirm").emit("change")},act=async id=>{K(id).click();for(let i=0;i<8;i++)await Promise.resolve()},choose=id=>K("items").children.find(x=>x.tagName==="button"&&x.textContent.startsWith(id+" ·")).click(),body=(answer)=>{for(const l of ["en","zh","my"]){set(K("title-"+l),"Title "+l);set(K("answer-"+l),answer+" "+l)}},count=id=>Number(K(id).textContent),phase=()=>K("operationState").textContent;

 const rootContent=()=>$("content"),button=(name)=>btn(rootContent(),name),chat=id=>find(rootContent(),n=>n.tagName==="button"&&n.textContent.startsWith(id+" ·")),chooseChat=id=>chat(id).click(),text=()=>rootContent().textContent;
 check("signed out cannot access member chat",()=>!$("memberDraft")&&$("kbHost").hidden);
 role("member-a");check("member gets only two navigation entries",()=>$("nav").children.length===2&&!btn($("nav"),"Knowledge Base")&&!btn($("nav"),"Support Agents"));
 check("member A own queue",()=>!!chat("CS-001")&&!chat("CS-002")&&!chat("CS-003"));check("no staff content",()=>!text().includes("Internal notes")&&$("kbHost").hidden);
 chooseChat("CS-001");set($("memberDraft"),"Member A question");role("member-b");check("unsent member input blocks identity change",()=>$("identity").value==="member-a"&&$("memberDraft").value==="Member A question");
 button("Send message").click();check("member sends message",()=>text().includes("Member A question")&&$("memberDraft").value==="");
 go("New conversation");set($("memberSubject"),"New demo case");set($("memberDraft"),"New fictional question");button("Create conversation").click();
 check("new member conversation created",()=>!!chat("CS-004")&&text().includes("New fictional question")&&text().includes("Awaiting human support"));
 role("member-b");check("member B cannot view A cases",()=>!!chat("CS-002")&&!chat("CS-001")&&!chat("CS-004")&&!text().includes("New fictional question"));
 chooseChat("CS-002");set($("memberDraft"),"Member B question");button("Send message").click();check("member B sends own message",()=>text().includes("Member B question"));
 role("lead");go("Live Chat");check("member A new chat in supervisor queue",()=>!!chat("CS-004")&&chat("CS-004").textContent.includes("1 unread"));
 check("member B queue unread",()=>chat("CS-002").textContent.includes("2 unread"));chooseChat("CS-004");check("member message visible to supervisor",()=>text().includes("New fictional question"));
 const target=find(rootContent(),n=>n.attrs["aria-label"]==="Assign agent");set(target,"agent","change");button("Assign").click();
 check("assignment changes human support",()=>text().includes("CS-004 · In progress · agent · Human")&&!$("replyInput"));
 role("agent");go("Live Chat");chooseChat("CS-004");check("assigned agent sees original message",()=>text().includes("New fictional question")&&!!$("replyInput")&&!chat("CS-004").textContent.includes("unread"));
 set($("noteInput"),"PRIVATE STAFF NOTE");button("Add internal note").click();check("staff note stored",()=>text().includes("PRIVATE STAFF NOTE"));
 set($("replyInput"),"Public demo reply");role("member-a");check("unsent staff reply blocks role switch",()=>$("identity").value==="agent");button("Send demo reply").click();check("reply visible in staff view",()=>text().includes("Public demo reply"));
 role("member-a");check("member unread from reply only",()=>chat("CS-004").textContent.includes("1 unread"));chooseChat("CS-004");
 check("member receives public reply",()=>text().includes("Public demo reply")&&text().includes("MMHVAULT Support")&&text().includes("Human support"));
 check("staff note never rendered in member view",()=>!text().includes("PRIVATE STAFF NOTE")&&!text().includes("Internal notes")&&!text().includes(" · agent · "));
 check("member unread cleared on open",()=>!chat("CS-004").textContent.includes("unread"));
 set($("memberDraft"),"Second member question");button("Send message").click();role("agent");go("Conversations");check("member followup increments staff unread",()=>chat("CS-004").textContent.includes("1 unread"));chooseChat("CS-004");check("agent sees followup",()=>text().includes("Second member question"));
 button("Resolve").click();role("member-a");chooseChat("CS-004");check("resolved member conversation read-only",()=>!$("memberDraft")&&text().includes("resolved or closed"));
 role("lead");go("Conversations");chooseChat("CS-004");button("Close conversation").click();role("member-a");chooseChat("CS-004");check("closed case read only",()=>!$("memberDraft")&&text().includes("Closed"));
 go("New conversation");set($("memberSubject"),"Discarded demo topic");set($("memberDraft"),"Discarded demo input");$("logout").click();check("logout clears member composer",()=>!$("memberDraft")&&!text().includes("Discarded demo input")&&$("kbHost").hidden);
 role("member-b");check("no leaked member A content",()=>!chat("CS-004")&&!text().includes("Public demo reply")&&!text().includes("PRIVATE STAFF NOTE"));
 return {passed:pass.length,pass,fail};
}
export {simulateMember};

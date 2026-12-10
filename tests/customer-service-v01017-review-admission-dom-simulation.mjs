// Minimal DOM event simulation: not Chromium, WebKit, or layout testing.
async function simulatePreview(html){
 const nodes=new Map(),winEvents={},pass=[],fail=[];
 class N{
  constructor(tag){this.tagName=tag;this.children=[];this.events={};this.attrs={};this._value="";this._text="";this.hidden=false;this.disabled=false;this.checked=false;this.readOnly=false;this.parent=null;this.classList={set:new Set(),contains(x){return this.set.has(x)},toggle(x,b){if(b)this.set.add(x);else this.set.delete(x)}}}
  set id(x){this._id=x;nodes.set(x,this)}get id(){return this._id}
  set value(x){this._value=String(x)}get value(){return this._value}
  set textContent(x){this._text=String(x);this.children=[]}get textContent(){return this._text+this.children.map(x=>x.textContent).join(" ")}
  append(...xs){for(const x of xs){x.parent=this;this.children.push(x)}}
  replaceChildren(...xs){this.children=[];this._text="";this.append(...xs);if(this.tagName==="select")this.value=xs[0]?.value??""}
  addEventListener(k,f){(this.events[k]??=[]).push(f)}setAttribute(k,v){this.attrs[k]=v}
  emit(k){if(k==="click"&&this.disabled)return;const e={target:this,preventDefault(){this.prevented=true}};for(let n=this;n;n=n.parent){for(const f of n.events[k]??[])f(e)}return e}
 }
 const markup=html.slice(0,html.indexOf("<script>"));
 for(const m of markup.matchAll(/<([a-z][a-z0-9]*)\b([^>]*\bid="([^"]+)"[^>]*)>/g)){const n=new N(m[1]);n.id=m[3];n.hidden=/\bhidden\b/.test(m[2]);n.disabled=/\bdisabled\b/.test(m[2]);}
 for(const m of markup.matchAll(/<select\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/select>/g)){const n=nodes.get(m[1]);const opts=[...m[2].matchAll(/<option value="([^"]*)"[^>]*>([^<]*)<\/option>/g)].map(x=>{const o=new N("option");o.value=x[1];o.textContent=x[2];return o});n.replaceChildren(...opts)}
 const document={getElementById:id=>{if(!nodes.has(id))throw Error("missing element "+id);return nodes.get(id)},createElement:tag=>new N(tag),documentElement:new N("html")},window={addEventListener:(k,f)=>winEvents[k]=f},matchMedia=()=>({matches:false});
 new Function("document","window","matchMedia",html.slice(html.indexOf("<script>")+8,html.indexOf("</script>")))(document,window,matchMedia);
 const $=id=>document.getElementById(id),set=(id,value,event="input")=>{$(id).value=value;$(id).emit(event)},click=id=>$(id).emit("click"),confirm=()=>{$("confirm").checked=true;$("confirm").emit("change")},choose=(id)=>{$("items").children.find(x=>x.tagName==="button"&&x.textContent.startsWith(id+" ·")).emit("click")},check=(n,fn)=>{try{if(fn()!==true)throw Error("false");pass.push(n)}catch(e){fail.push({n,error:e.message})}},role=v=>set("role",v,"change"),body=(answer)=>{for(const l of ["en","zh","my"]){set("title-"+l,"Title "+l);set("answer-"+l,answer+" "+l)}},count=id=>Number($(id).textContent);
 const flush=async()=>{for(let i=0;i<5;i++)await Promise.resolve()},phase=()=> $("operationState").textContent,mode=v=>set("transportMode",v,"change"),act=async id=>{click(id);await flush()},closeConfirm=()=>{$("confirmClose").checked=true;$("confirmClose").emit("change")},newDraft=(id,answer)=>{click("newArticle");set("articleId",id);body(answer)};
 check("initial restriction",()=>$("workspace").hidden&&$("operationPanel").hidden);
 role("member");check("member denied",()=>$("workspace").hidden&&$("role").value==="out");
 role("author");check("author session",()=>!$("workspace").hidden&&phase()==="Ready");
 newDraft("demo-one","First");role("reviewer");check("dirty role guard",()=>$("role").value==="author"&&$("answer-en").value==="First en");
 confirm();mode("drop-after");click("save");check("registration immediately locks duplicate",()=>phase()==="Registering"&&$("save").disabled&&$("newArticle").disabled);click("save");await flush();
 check("lost committed response unknown",()=>phase()==="Unknown"&&!$("recoveryControls").hidden&&$("save").disabled);
 click("auditNav");check("unresolved navigation blocked",()=>$("auditPanel").hidden);
 role("reviewer");check("unresolved role switch blocked",()=>$("role").value==="author");
 check("close needs confirmation",()=>$("closeOperation").disabled);await act("recoverReceipt");
 check("exact receipt recovers saved",()=>phase()==="Saved"&&count("draftCount")===1&&$("versionLabel").textContent.includes("Revision 1")&&$("recoveryControls").hidden);
 set("answer-en","Not committed");confirm();mode("drop-before");await act("save");check("lost before processing unknown",()=>phase()==="Unknown");await act("checkStatus");check("unknown status not terminal",()=>phase()==="Unknown"&&!$("recoveryControls").hidden);
 await act("recoverReceipt");check("missing receipt remains unknown",()=>phase()==="Unknown");
 closeConfirm();await act("closeOperation");check("explicit closure reloads saved content",()=>phase()==="Closed"&&$("answer-en").value==="First en"&&$("versionLabel").textContent.includes("Revision 1"));
 set("answer-en","Second en");confirm();mode("drop-after");await act("save");closeConfirm();await act("closeOperation");check("close after commit cannot undo",()=>phase()==="Saved"&&$("versionLabel").textContent.includes("Revision 2")&&$("answer-en").value==="Second en");
 check("saved version comparison",()=>!$("compare").hidden&&$("compareStatus").textContent.startsWith("1 of 2"));
 set("history","1","change");confirm();check("history read only",()=>$("answer-en").readOnly&&$("save").disabled);set("history","2","change");
 confirm();await act("submit");check("async submit",()=>count("reviewCount")===1&&$("rounds").textContent.includes("Round 1"));
 role("reviewer");choose("demo-one");confirm();check("review reason required",()=>$("return").disabled&&$("approve").disabled);
 set("reason","Clarify this");mode("drop-after");await act("return");check("review response unknown",()=>phase()==="Unknown"&&$("reason").disabled);await act("checkStatus");check("review status recovery",()=>phase()==="Saved"&&count("draftCount")===1&&$("rounds").textContent.includes("Clarify this"));
 role("author");choose("demo-one");set("answer-en","Third en");confirm();await act("save");confirm();await act("submit");check("resubmit retains round history",()=>$("rounds").textContent.includes("Round 2")&&$("rounds").textContent.includes("Clarify this"));
 role("reviewer");choose("demo-one");set("reason","Reviewed");confirm();mode("hold");click("approve");await flush();check("held response in saving",()=>phase()==="Saving"&&!$("releaseResponse").disabled);
 click("signout");check("forced signout clears content during save",()=>$("workspace").hidden&&$("operationPanel").hidden&&$("answer-en").value===""&&$("reason").value===""&&$("rounds").children.length===0&&$("audit").children.length===0&&$("leftVersion").textContent==="");
 role("author");check("prior committed result seen on refresh",()=>count("approvedCount")===1);
 newDraft("demo-two","New");confirm();mode("hold");click("save");await flush();check("new session saving",()=>phase()==="Saving"&&$("articleId").value==="demo-two");
 await act("releaseResponse");check("old callback cannot overwrite current operation",()=>phase()==="Saving"&&$("articleId").value==="demo-two"&&!$("releaseResponse").disabled);
 await act("releaseResponse");check("new callback completes",()=>phase()==="Saved"&&count("draftCount")===1&&$("versionLabel").textContent.includes("Revision 1"));
 newDraft("never-created","Temporary");confirm();mode("drop-before");await act("save");closeConfirm();await act("closeOperation");check("closed new draft clears hidden inputs",()=>phase()==="Closed"&&$("detail").hidden&&$("articleId").value===""&&$("answer-en").value===""&&$("leftVersion").textContent==="");check("controls restored after closed create",()=>!$("newArticle").disabled&&!$("restart").disabled);choose("demo-two");
 set("answer-en","Private temporary text");confirm();mode("drop-before");await act("save");check("uncommitted op tracked",()=>phase()==="Unknown");click("signout");check("logout clears unsaved payload",()=>$("answer-en").value===""&&$("operationPanel").hidden);
 role("other");check("other author cannot see pending operation",()=>phase()==="Ready"&&$("recoveryControls").hidden);click("signout");role("author");
 check("original actor restores pending ID only",()=>phase()==="Unknown"&&$("recoverReceipt").disabled&&$("articleId").value===""&&$("answer-en").value==="");
 await act("checkStatus");check("unknown after relogin stays locked",()=>phase()==="Unknown"&&$("newArticle").disabled);
 closeConfirm();await act("closeOperation");check("relogin close unlocks",()=>phase()==="Closed"&&!$("newArticle").disabled);
 choose("demo-two");check("saved content survived closure",()=>$("answer-en").value==="New en");click("compete");set("answer-en","Stale edit");confirm();await act("save");
 check("conflict locks editor",()=>phase()==="Blocked"&&!$("conflictPanel").hidden&&$("answer-en").value==="Stale edit"&&$("save").disabled);
 check("conflict reload requires confirmation",()=>$("reloadConflict").disabled);click("reloadConflict");check("unconfirmed reload preserves input",()=>$("answer-en").value==="Stale edit");
 click("auditNav");check("conflict navigation blocked",()=>$("auditPanel").hidden);$("confirmReload").checked=true;$("confirmReload").emit("change");await act("reloadConflict");
 check("explicit reload gets competing revision",()=>phase()==="Ready"&&$("conflictPanel").hidden&&$("versionLabel").textContent.includes("Revision 2")&&$("answer-en").value==="Competing saved revision"&&$("save").disabled);
 set("answer-en","Reviewed fresh edit");confirm();await act("save");check("fresh revision saved after reload",()=>phase()==="Saved"&&$("versionLabel").textContent.includes("Revision 3")&&$("answer-en").value==="Reviewed fresh edit");
 newDraft("register-lost-before","Temporary A");confirm();set("registrationMode","drop-before","change");await act("save");
 check("lost registration before arrival locks UI",()=>phase()==="Unknown"&&$("save").disabled);await act("checkStatus");check("missing registration does not trigger mutation",()=>phase()==="Unknown"&&count("draftCount")===1);closeConfirm();await act("closeOperation");check("missing registration fenced",()=>phase()==="Closed"&&$("detail").hidden);
 newDraft("register-lost-after","Temporary B");confirm();set("registrationMode","drop-after","change");await act("save");check("lost registration after arrival locks UI",()=>phase()==="Unknown");await act("checkStatus");check("registered pending discovered",()=>phase()==="Unknown"&&$("operationNote").textContent.includes("pending")&&count("draftCount")===1);
 click("signout");role("author2");check("second demo device finds admission",()=>phase()==="Unknown"&&$("recoverReceipt").disabled&&$("answer-en").value==="");closeConfirm();await act("closeOperation");check("second device closes pending registration",()=>phase()==="Closed"&&count("draftCount")===1);
 newDraft("held-registration","Temporary C");confirm();set("registrationMode","hold","change");click("save");await flush();check("held registration cannot save yet",()=>phase()==="Registering"&&count("draftCount")===1&&!$("releaseResponse").disabled);click("signout");role("author");check("re-login before registration reply",()=>phase()==="Unknown");closeConfirm();await act("closeOperation");await act("releaseResponse");check("stale registration callback cannot dispatch save",()=>phase()==="Closed"&&count("draftCount")===1&&$("detail").hidden);
 choose("demo-two");set("answer-en","Unsaved");click("expireSession");check("forced revocation ignores dirty form",()=>$("workspace").hidden&&$("operationPanel").hidden&&$("answer-en").value===""&&$("articleId").value===""&&$("role").value==="out");
 role("author");check("revoked author denied reentry",()=>$("workspace").hidden&&$("role").value==="out");
 role("reviewer");check("same actor unresolved operation restored",()=>phase()==="Unknown"&&!$("recoveryControls").hidden&&$("recoverReceipt").disabled&&$("newArticle").disabled);await act("checkStatus");check("relogin committed status resolves",()=>phase()==="Saved"&&$("recoveryControls").hidden&&count("approvedCount")===1);
 role("reviewer");choose("demo-one");check("other reviewer can see reviewed state",()=>count("approvedCount")===1&&$("rounds").textContent.includes("Reviewed"));
 click("auditNav");check("audit count excludes closed and retries",()=>$("audit").children.length===10);
 role("out");check("signed-out counters reset",()=>count("draftCount")===0&&count("approvedCount")===0&&$("audit").children.length===0);
 return {passed:pass.length,pass,fail};
}
export {simulatePreview};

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
 const tick=()=>click("advanceWindow"),issueMode=v=>set("issuanceMode",v,"change"),regMode=v=>set("registrationMode",v,"change");
 check("initial denied",()=>$("workspace").hidden);role("member");check("member denied",()=>$("workspace").hidden);role("author");check("author ready",()=>phase()==="Ready"&&!$("workspace").hidden);
 newDraft("demo-one","First");confirm();issueMode("drop-before");click("save");check("issuing locks editor",()=>phase()==="Issuing"&&$("save").disabled);await flush();
 check("lost issuance before delivery",()=>phase()==="Unknown"&&$("operationRef").textContent.startsWith("req-")&&count("draftCount")===0);
 await act("checkStatus");check("prepared status visible",()=>$("operationNote").textContent.includes("prepared"));check("no receipt before registration",()=>$("recoverReceipt").disabled);
 click("signout");check("logout clears payload and reference",()=>$("answer-en").value===""&&$("operationRef").textContent==="");
 role("other");check("other actor not shown ticket",()=>phase()==="Ready"&&$("recoveryControls").hidden);click("signout");role("author2");check("second session discovers prepared",()=>phase()==="Unknown"&&$("operationRef").textContent.startsWith("req-"));
 check("cancel needs confirmation",()=>$("closeOperation").disabled);closeConfirm();await act("closeOperation");check("prepared cancellation clears form",()=>phase()==="Closed"&&$("detail").hidden&&count("draftCount")===0);
 tick();newDraft("demo-two","Second");confirm();issueMode("drop-after");await act("save");check("lost issuance after delivery",()=>phase()==="Unknown"&&$("operationRef").textContent.startsWith("req-")&&count("draftCount")===0);
 await act("checkStatus");check("issued operation recovered",()=>$("operationRef").textContent.startsWith("op-")&&$("operationNote").textContent.includes("issued"));
 click("signout");role("author");check("second session discovers unregistered ID",()=>phase()==="Unknown"&&$("operationRef").textContent.startsWith("op-")&&$("recoverReceipt").disabled);
 closeConfirm();await act("closeOperation");check("issued closure no draft",()=>phase()==="Closed"&&count("draftCount")===0);
 tick();newDraft("held-issue","Held");confirm();issueMode("hold");click("save");await flush();check("held issue stops before register",()=>phase()==="Issuing"&&!$("releaseResponse").disabled&&count("draftCount")===0);click("signout");role("author2");check("held issue discovered",()=>phase()==="Unknown");closeConfirm();await act("closeOperation");await act("releaseResponse");check("late callback cannot register",()=>phase()==="Closed"&&count("draftCount")===0&&$("detail").hidden);
 tick();newDraft("demo","First");confirm();mode("drop-after");await act("save");check("commit response loss",()=>phase()==="Unknown"&&!$("recoverReceipt").disabled);await act("recoverReceipt");check("receipt recovery",()=>phase()==="Saved"&&count("draftCount")===1&&$("versionLabel").textContent.includes("Revision 1"));
 set("answer-en","Second");confirm();await act("save");check("write quota blocks after preparation",()=>phase()==="Unknown"&&$("save").disabled);await act("checkStatus");check("quota failure leaves recoverable ticket or ID",()=>$("operationNote").textContent.includes("prepared")||$("operationNote").textContent.includes("issued"));
 closeConfirm();await act("closeOperation");check("close independent of write quota",()=>phase()==="Closed"&&$("answer-en").value==="First en");
 tick();choose("demo");set("answer-en","Second");confirm();regMode("drop-after");await act("save");check("lost registration",()=>phase()==="Unknown");await act("checkStatus");check("pending visible",()=>$("operationNote").textContent.includes("pending"));closeConfirm();await act("closeOperation");check("registered close preserves revision",()=>phase()==="Closed"&&$("versionLabel").textContent.includes("Revision 1"));
 tick();choose("demo");set("answer-en","Second");confirm();await act("save");check("edit succeeds",()=>phase()==="Saved"&&$("versionLabel").textContent.includes("Revision 2"));
 tick();confirm();await act("submit");check("submit succeeds",()=>phase()==="Saved"&&count("reviewCount")===1);
 tick();role("reviewer");choose("demo");set("reason","Clarify");confirm();await act("return");check("review return",()=>phase()==="Saved"&&count("draftCount")===1&&$("rounds").textContent.includes("Clarify"));
 tick();role("author");choose("demo");set("answer-en","Third");confirm();await act("save");tick();confirm();await act("submit");
 tick();role("reviewer");choose("demo");set("reason","Reviewed");confirm();await act("approve");check("review approval retains rounds",()=>phase()==="Saved"&&count("approvedCount")===1&&$("rounds").textContent.includes("Clarify")&&$("rounds").textContent.includes("Reviewed"));
 // Exercise read exhaustion in a new author session with an issued operation.
 tick();role("author");newDraft("quota-demo","Quota draft");confirm();issueMode("drop-after");await act("save");await act("checkStatus");
 check("issued reference before quota pause",()=>$("operationRef").textContent.startsWith("op-")&&phase()==="Unknown");
 for(let i=0;i<14&&$("quotaPanel").hidden;i++)await act("checkStatus");
 check("read quota pause retains identity",()=>!$("quotaPanel").hidden&&$("role").value==="author"&&$("workspace").hidden&&phase()==="Paused");
 check("paused clears draft content",()=>$("answer-en").value===""&&$("articleId").value===""&&$("reason").value==="");
 check("paused retains opaque reference",()=>$("operationRef").textContent.startsWith("op-")&&$("recoverReceipt").disabled&&!$("recoveryControls").hidden);
 await act("retryView");check("limited refresh stays paused",()=>!$("quotaPanel").hidden&&$("workspace").hidden);
 closeConfirm();await act("closeOperation");check("close works at read cap",()=>phase()==="Paused"&&$("operationNote").textContent.includes("Closed confirmed")&&$("operationRef").textContent==="");
 tick();check("clock does not auto reload",()=>$("workspace").hidden);await act("retryView");check("explicit refresh restores saved view",()=>!$("workspace").hidden&&$("quotaPanel").hidden&&phase()==="Ready"&&count("approvedCount")===1);
 click("expireSession");check("forced revocation clears all",()=>$("workspace").hidden&&$("answer-en").value===""&&$("reason").value===""&&$("operationRef").textContent==="");return {passed:pass.length,pass,fail};
}
export {simulatePreview};

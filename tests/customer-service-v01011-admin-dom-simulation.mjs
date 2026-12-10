// Minimal DOM event simulation: not Chromium, WebKit, or layout testing.
function simulatePreview(html){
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
 for(const m of markup.matchAll(/<([a-z][a-z0-9]*)\b([^>]*\bid="([^"]+)"[^>]*)>/g)){const n=new N(m[1]);n.id=m[3];n.hidden=/\bhidden\b/.test(m[2]);}
 for(const m of markup.matchAll(/<select\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/select>/g)){const n=nodes.get(m[1]);const opts=[...m[2].matchAll(/<option value="([^"]*)"[^>]*>([^<]*)<\/option>/g)].map(x=>{const o=new N("option");o.value=x[1];o.textContent=x[2];return o});n.replaceChildren(...opts)}
 const document={getElementById:id=>{if(!nodes.has(id))throw Error("missing element "+id);return nodes.get(id)},createElement:tag=>new N(tag),documentElement:new N("html")},window={addEventListener:(k,f)=>winEvents[k]=f},matchMedia=()=>({matches:false});
 new Function("document","window","matchMedia",html.slice(html.indexOf("<script>")+8,html.indexOf("</script>")))(document,window,matchMedia);
 const $=id=>document.getElementById(id),set=(id,value,event="input")=>{$(id).value=value;$(id).emit(event)},click=id=>$(id).emit("click"),confirm=()=>{$("confirm").checked=true;$("confirm").emit("change")},choose=(id)=>{$("items").children.find(x=>x.tagName==="button"&&x.textContent.startsWith(id+" ·")).emit("click")},check=(n,fn)=>{try{if(fn()!==true)throw Error("false");pass.push(n)}catch(e){fail.push({n,error:e.message})}},role=v=>set("role",v,"change"),body=(answer)=>{for(const l of ["en","zh","my"]){set("title-"+l,"Title "+l);set("answer-"+l,answer+" "+l)}},count=id=>Number($(id).textContent);
 check("initial signed-out restriction",()=>!$("restricted").hidden&&$("workspace").hidden);
 role("member");check("member denied",()=>$("workspace").hidden&&$("rounds").children.length===0);
 role("author");check("author workspace",()=>!$("workspace").hidden&&!$("newArticle").disabled);
 click("newArticle");set("articleId","demo-one");body("First");check("new draft dirty",()=>$("dirtyStatus").textContent==="Unsaved changes");
 role("reviewer");check("role switch blocked and reverted",()=>$("role").value==="author"&&!$("dirtyNotice").hidden&&$("answer-en").value==="First en");
 click("auditNav");check("navigation blocked",()=>$("auditPanel").hidden);
 click("restart");check("restart blocked",()=>$("answer-en").value==="First en");
 click("newArticle");check("new article blocked",()=>$("articleId").value==="demo-one");
 confirm();click("save");check("saved draft",()=>count("draftCount")===1&&$("dirtyStatus").textContent==="No unsaved changes");
 set("answer-en","Second en");confirm();check("submit disabled when dirty",()=>$("submit").disabled);
 set("search","no-match");check("filter preserves unsaved editor",()=>$("answer-en").value==="Second en"&&!$("detail").hidden);
 set("search","");click("save");check("edit saved version two",()=>$("versionLabel").textContent.includes("Revision 2")&&!$("compare").hidden);
 check("compare displays saved values",()=>$("leftVersion").textContent.includes("First en")&&$("rightVersion").textContent.includes("Second en")&&$("compareStatus").textContent.startsWith("1 of 2"));
 set("compareLang","zh","change");check("comparison language",()=>$("compareStatus").textContent.startsWith("0 of 2")&&$("leftVersion").textContent.includes("First zh"));
 set("answer-en","Unsaved");set("history","1","change");check("version switch blocked",()=>$("history").value==="2"&&$("answer-en").value==="Unsaved");
 const e={preventDefault(){this.prevented=true}};winEvents.beforeunload(e);check("unload guard invoked",()=>e.prevented===true);
 click("discard");check("explicit discard restores saved",()=>$("answer-en").value==="Second en"&&$("dirtyNotice").hidden);
 set("history","1","change");confirm();check("old version read only",()=>$("answer-en").readOnly&&$("save").disabled&&$("submit").disabled);
 set("history","2","change");confirm();click("submit");check("review submitted",()=>count("reviewCount")===1&&$("rounds").textContent.includes("Round 1"));
 role("reviewer");choose("demo-one");confirm();check("reason required",()=>$("return").disabled&&$("approve").disabled&&!$("reasonWrap").hidden);
 set("reason","   ");check("blank reason denied",()=>$("return").disabled);
 set("reason","Clarify this");check("reason enables action",()=>!$("return").disabled);
 role("author");check("review reason role guard",()=>$("role").value==="reviewer"&&$("reason").value==="Clarify this");
 click("return");check("return preserves reason",()=>count("draftCount")===1&&$("rounds").textContent.includes("Clarify this"));
 role("author");choose("demo-one");set("answer-en","Third en");confirm();click("save");confirm();click("submit");check("resubmit retains prior round",()=>count("reviewCount")===1&&$("rounds").textContent.includes("Round 2")&&$("rounds").textContent.includes("Clarify this"));
 role("reviewer");choose("demo-one");set("reason","Reviewed <b>literal</b>");confirm();click("approve");check("approve with literal reason",()=>count("approvedCount")===1&&$("rounds").textContent.includes("Reviewed <b>literal</b>")&&$("reasonWrap").hidden);
 click("restart");choose("demo-one");check("restart restores review history",()=>$("rounds").textContent.includes("Round 1")&&$("rounds").textContent.includes("Round 2")&&$("rounds").textContent.includes("Clarify this"));
 click("auditNav");check("audit panel",()=>!$("auditPanel").hidden&&$("audit").children.length===7);
 role("member");check("role clear removes sensitive DOM",()=>$("workspace").hidden&&$("rounds").children.length===0&&$("leftVersion").textContent===""&&$("audit").children.length===0&&$("reason").value===""&&$("answer-en").value==="");
 role("author");click("kbNav");click("newArticle");set("articleId","discard-me");click("auditNav");click("discard");check("discard new draft",()=>$("detail").hidden&&$("dirtyNotice").hidden&&count("approvedCount")===1);click("auditNav");check("navigation allowed after discard",()=>!$("auditPanel").hidden);
 return {passed:pass.length,pass,fail};
}
export {simulatePreview};

// Exact bundle with minimal DOM double; not a browser test.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const html=readFileSync('tests/m004-category-selection-offline.html','utf8');
const script=html.slice(html.indexOf('<script>')+8,html.lastIndexOf('</script>'));
async function uiChecks(script,assert){
 class E{
  constructor(tag){this.tagName=tag;this.children=[];this.handlers={};this.dataset={};this.style={setProperty(){}};this.disabled=false;this._value="";this._text="";this.attrs={}}
  set value(v){this._value=String(v)}
  get value(){return this._value}
  set textContent(v){this._text=String(v);this.children=[]}
  get textContent(){return this._text+this.children.map(x=>x.textContent).join(" ")}
  get options(){return this.children}
  append(...a){this.children.push(...a)}
  replaceChildren(...a){this.children=a;this._value=""}
  setAttribute(k,v){this.attrs[k]=String(v)}
  addEventListener(k,fn){(this.handlers[k]??=[]).push(fn)}
  fire(k){if(k==="click"&&this.disabled)return;for(const fn of this.handlers[k]??[])fn({target:this})}
 }
 const ids={};for(const id of ["status","content","summary","currency","manage-root","manage-parent","manage-name","manage-add","manage-existing","manage-state","manage-rename-name","manage-rename","manage-archive","manage-restore","tx-root","tx-path","tx-amount","tx-add","tx-history","reset","refresh","stale"])ids[id]=new E("div");
 ids.currency.value="THB";ids["manage-root"].value=ids["tx-root"].value="Dining";
 const tabs=["budget","analyze","future"].map(x=>{const b=new E("button");b.dataset.tab=x;return b});
 const document={getElementById:id=>ids[id],querySelector:s=>ids[s.slice(1)],querySelectorAll:s=>s==="[data-tab]"?tabs:Object.values(ids).filter(x=>x!==ids.status&&x!==ids.content&&x!==ids.summary&&x!==ids["tx-history"]),createElement:t=>new E(t)};
 const api=new Function("document",script+"\nreturn {controller,action,syncDemoControls};")(document);
 const wait=async()=>{for(let i=0;i<30;i++)await Promise.resolve()};
 let n=0;const ok=(v,l)=>{assert(v,l);n++},click=async id=>{ids[id].fire("click");await wait()},select=(id,v)=>{ids[id].value=v;ids[id].fire("change")};
 await wait();ok(api.controller.state().status==="ready","boot");
 ok(ids["tx-path"].value===""&&ids["tx-add"].disabled,"initial explicit selection");ok(ids["manage-existing"].value===""&&ids["manage-archive"].disabled,"initial manage disabled");
 select("tx-path","coffee");ok(!ids["tx-add"].disabled,"explicit transaction selection");
 select("manage-existing","breakfast");ok(!ids["manage-archive"].disabled,"explicit manage selection");
 ids["manage-rename-name"].value="Morning meal";await click("manage-rename");ok(ids["tx-path"].value==="coffee"&&ids["tx-path"].options.some(x=>x.textContent==="Morning meal / Coffee"),"rename preserves stable selection");
 await click("manage-archive");ok(ids["tx-path"].value===""&&ids["tx-add"].disabled,"archive clears invalid path");
 ok(ids["manage-existing"].value==="breakfast"&&!ids["manage-restore"].disabled,"restore explicit archive");
 const total=api.controller.state().view.spent;ids["tx-amount"].value="10";await click("tx-add");ok(api.controller.state().view.spent===total,"disabled no unintended transaction");
 await click("manage-restore");ok(ids["tx-path"].value===""&&ids["tx-add"].disabled,"restore does not auto select");
 select("tx-path","coffee");await click("tx-add");ok(api.controller.state().view.spent===total+10,"explicit transaction");
 select("tx-root","Shopping");ok(ids["tx-path"].value===""&&ids["tx-add"].disabled,"root clears transaction path");
 select("manage-root","Shopping");ok(ids["manage-existing"].value===""&&ids["manage-archive"].disabled,"root clears management selection");
 select("tx-path","clothes");await click("stale");ok(ids["manage-existing"].disabled&&ids["tx-add"].disabled&&ids.summary.children.length===0,"stale disabled");
 await click("reset");ok(api.controller.state().status==="ready"&&ids["tx-path"].value===""&&ids["tx-amount"].value===""&&ids["tx-add"].disabled,"reset clears form");
 return n;
}
console.log('PASS '+await uiChecks(script,(v,l)=>assert.ok(v,l))+' selection checks');

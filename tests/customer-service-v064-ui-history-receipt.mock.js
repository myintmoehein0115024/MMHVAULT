// V0.6.4 offline DOM/receipt acceptance, not browser or service testing.
async function runV064(makeDOM,ids,run,createIntegrated,createSendQueue){
 const d=makeDOM(ids),$=id=>d.getElementById(id),checks=[];
 const check=(name,ok)=>{if(!ok)throw Error(name);checks.push(name)};
 const flush=async()=>{for(let i=0;i<30;i++)await Promise.resolve()};
 const role=async v=>{$("role").value=v;$("role").onchange();await flush()};
 const submit=async text=>{$("body").value=text;$("composer").onsubmit({preventDefault(){}});await flush()};
 const queueClick=async label=>{const b=$("queue").children[0]?.children.find(x=>x.textContent===label);if(!b?.onclick)throw Error("missing "+label);b.onclick();await flush()};
 const click=async(id,label)=>{const b=$(id).children.find(x=>x.textContent===label);if(!b?.onclick)throw Error("missing "+label);b.onclick();await flush()};
 run(d);await role("m1");
 check("history empty", $("historyCount").textContent==="0 / 0 条历史消息（模拟）"&&$("historyMore").hidden);
 for(let i=1;i<=21;i++){await submit("fixture-"+i);await queueClick("完成模拟发送")}
 check("latest 20 visible",$("messages").children.length===20&&$("messages").children[0].textContent==="member： fixture-2"&&!$("historyMore").hidden);
 $("historyMore").onclick();check("older page loaded",$("messages").children.length===21&&$("messages").children[0].textContent==="member： fixture-1"&&$("historyMore").hidden);
 $("transportRefresh").onclick();await flush();check("same revision retains loaded history",$("messages").children.length===21);
 await submit("lost fixture");await queueClick("模拟回执丢失");check("unknown state displayed",$("queue").textContent.includes("待确认")&&$("send").disabled);
 check("no discard or retry for unknown",!$("queue").children[0].children.some(x=>["丢弃","重试"].includes(x.textContent)));
 await submit("blocked fixture");check("unknown blocks duplicate submission",$("queue").children.length===1&&$("body").value==="blocked fixture");
 $("transportOffline").checked=true;$("transportOffline").onchange();await flush();check("offline hides unknown queue",$("queue").hidden&&$("historyBar").hidden);
 $("transportOffline").checked=false;$("transportOffline").onchange();await flush();check("unknown survives reconnect",$("queue").textContent.includes("待确认"));
 await queueClick("查询发送回执");check("receipt clears pending",$("queue").children.length===0&&!$("send").disabled);
 check("receipt does not duplicate",$("messages").children.filter(x=>x.textContent==="member： lost fixture").length===1);
 check("new revision resets page size",$("messages").children.length===20);
 await role("m2");check("identity switch hides previous messages",$("messages").children.length===0&&$("historyCount").textContent==="0 / 0 条历史消息（模拟）");
 await role("m1");check("member reload history latest only",$("messages").children.length===20);
 const w=createIntegrated(),q=createSendQueue(w),u={role:"member",id:"m1"},other={role:"member",id:"m2"};let pending=q.begin(u,"t1",1,"receipt sample");q.complete(u,"t1",pending.id,true);
 check("receipt denied other member",w.messageReceipt(other,"t1",pending.id,"receipt sample").status==="denied");
 check("receipt body bound",w.messageReceipt(u,"t1",pending.id,"different").status==="operation_conflict");
 check("unknown cannot abandon",!q.abandon(u,"t1",pending.id).ok);
 check("unknown cannot retry",!q.retry(u,"t1",pending.id).ok);
 check("recover once",q.recover(u,"t1",pending.id).state==="sent"&&!q.recover(u,"t1",pending.id).ok);
 await click("actions","转人工");await role("admin");await click("navItems","Conversations");await click("actions","分配给 a");await role("a");
 $("transportOffline").checked=true;$("transportOffline").onchange();await flush();
 check("staff logout available while disconnected",!$("transportLogout").hidden&&$("composer").inert);
 $("transportLogout").onclick();await flush();
 check("offline staff logout clears transcript",$("messages").textContent===""&&$("transportBar").hidden);
 return checks;
}
if(typeof module!=="undefined")module.exports={runV064};

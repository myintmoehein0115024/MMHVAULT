
// Minimal offline DOM fixture, not a real browser or CSS layout engine.
function makeDOM(ids){
 const map=new Map();
 class E{
  constructor(tag='div'){this.tagName=tag;this.children=[];this.dataset={};this.attributes={};this.value='';this.checked=false;this.hidden=false;this.disabled=false;this.inert=false;this._text='';}
  set textContent(v){this._text=String(v);this.children=[]}
  get textContent(){return this._text+this.children.map(x=>typeof x==='string'?x:x.textContent).join('')}
  append(...x){this.children.push(...x)}
  replaceChildren(...x){this._text='';this.children=x}
  contains(x){return this===x||this.children.some(y=>typeof y!=='string'&&y.contains(x))}
  setAttribute(k,v){this.attributes[k]=String(v)}
  focus(){}
 }
 for(const id of ids)map.set(id,new E());
 map.get('mode').value='all';map.get('role').value='admin';
 return {getElementById:id=>{if(!map.has(id))throw Error('missing '+id);return map.get(id)},createElement:t=>new E(t),createTextNode:t=>String(t),documentElement:new E('html')};
}
async function runUI(doc,run){
 const $=id=>doc.getElementById(id);const checks=[],check=(name,ok)=>{if(!ok)throw Error(name);checks.push(name)};
 const flush=async()=>{for(let i=0;i<25;i++)await Promise.resolve()};
 const click=(id,text)=>{const b=$(id).children.find(x=>x.textContent===text);if(!b?.onclick)throw Error('missing button '+text);b.onclick()};
 const role=async v=>{$('role').value=v;$('role').onchange();await flush()};
 const submit=id=>$(id).onsubmit({preventDefault(){}});
 run(doc);await flush();
 check('admin overview preserved',!$('overview').hidden&&$('transportBar').hidden);
 await role('m1');
 check('member sync ready',!$('transportBar').hidden&&$('transportStatus').textContent==='已同步（模拟）'&&!$('composer').inert);
 $('body').value='fixture member message';submit('composer');await flush();
 check('queued message visible',$('queue').textContent.includes('发送中'));
 const q=$('queue').children[0].children.find(x=>x.textContent==='完成模拟发送');
 q.onclick();await flush();
 check('committed message visible',$('messages').textContent.includes('fixture member message'));
 $('body').value='unsent draft';$('transportOffline').checked=true;$('transportOffline').onchange();
 check('offline clears immediately',$('messages').textContent===''&&$('composer').inert);
 await flush();check('offline status',$('transportStatus').textContent.includes('模拟离线'));
 submit('composer');await flush();check('offline draft retained',$('body').value==='unsent draft'&&$('queue').children.length===0);
 $('transportOffline').checked=false;$('transportOffline').onchange();await flush();
 check('reconnect restores message and draft',$('messages').textContent.includes('fixture member message')&&$('body').value==='unsent draft'&&!$('composer').inert);
 $('transportRefresh').onclick();await flush();check('manual refresh no duplicates',$('messages').children.filter(x=>x.tagName==='p').length===1);
 click('actions','转人工');await flush();check('handoff waiting',$('detail').textContent.includes('等待人工'));
 await role('admin');click('navItems','Conversations');await flush();click('actions','分配给 a');await flush();
 check('admin assigned staff',$('detail').textContent.includes('人工处理中'));
 await role('a');check('assigned staff sees member',$('messages').textContent.includes('fixture member message'));
 $('body').value='fixture staff reply';submit('composer');await flush();$('queue').children[0].children.find(x=>x.textContent==='完成模拟发送').onclick();await flush();
 await role('m1');check('member sees staff reply',$('messages').textContent.includes('fixture staff reply'));
 const refresh=$('transportRefresh').onclick;refresh();$('role').value='m2';$('role').onchange();
 check('identity switch clears old snapshot immediately',$('messages').textContent==='');
 await flush();check('late refresh cannot reveal previous member',!$('messages').textContent.includes('fixture member message')&&!$('messages').textContent.includes('fixture staff reply'));
 await role('a');click('actions','退出模拟会话');await flush();check('staff logout clears transcript',$('messages').textContent===''&&$('transportBar').hidden);
 return checks;
}

if(typeof module!=='undefined')module.exports={makeDOM,runUI};

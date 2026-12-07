import assert from 'node:assert/strict';
import {createM004NativeHost} from '../js/mmhvault-nested-native-host-m004.mjs';
let n=0;const ok=(v,m)=>{assert.ok(v,m);n++};
class N{
 constructor(tag,doc){this.tagName=tag;this.ownerDocument=doc;this.parentNode=null;this.children=[];this.events=new Map();this.style={};this.value='';this.textContent='';this.id='';this.className=''}
 get isConnected(){return this===this.ownerDocument.body||!!this.parentNode?.isConnected}
 append(...nodes){for(const x of nodes){x.remove();x.parentNode=this;this.children.push(x)}}
 after(x){const p=this.parentNode;if(!p)throw Error('Detached');x.remove();x.parentNode=p;p.children.splice(p.children.indexOf(this)+1,0,x)}
 remove(){if(this.parentNode){const p=this.parentNode;p.children=p.children.filter(x=>x!==this);this.parentNode=null}}
 replaceChildren(...x){for(const c of this.children)c.parentNode=null;this.children=[];this.append(...x)}
 contains(x){return x===this||this.children.some(c=>c.contains(x))}
 closest(tag){return this.tagName===tag?this:this.parentNode?.closest(tag)||null}
 setAttribute(){}
 addEventListener(k,f,capture=false){const a=this.events.get(k)||[];a.push({f,capture});this.events.set(k,a)}
 removeEventListener(k,f,capture=false){this.events.set(k,(this.events.get(k)||[]).filter(x=>x.f!==f||x.capture!==capture))}
}
const flatten=x=>[x,...x.children.flatMap(flatten)];
const doc={createElement(tag){return new N(tag,this)},getElementById(id){return flatten(this.body).find(x=>x.id===id)||null}};doc.body=doc.createElement('body');
const make=(tag,id,parent)=>{const x=doc.createElement(tag);x.id=id||'';parent.append(x);return x};
const form=make('form','txForm',doc.body),label=make('label','',form),category=make('select','txCategory',label),panel=make('div','mmhManagerCategoriesPanelV445',doc.body),list=make('div','txList',doc.body);
category.value='Dining';
const owner='synthetic-m004',root={type:'t',transaction:'x',category:'c'},s={syntheticOnly:true,isolatedWorkspace:true,owner,configOwner:owner};
let ready=true,scope=s,errs=0,reads=0;
const bridge={enabled:true,blocksNativeSubmit:()=>true,view:()=>ready?{owner,root,levels:[{options:[{id:'a',name:'Breakfast'}],selected:'a'}],busy:false,hasPending:false,status:'ready'}:null,roots:()=>[{ids:root,label:'Dining'}],tree:()=>({serialize:()=>({nodes:[]}),children:()=>[],isActive:()=>false,get:()=>null}),historyLabel:()=>({label:'Dining → Breakfast'}),newNodeId:()=> 'id',choose:()=>{},change:()=>{},saveSimulation:()=>{},recover:()=>{}};
const off=createM004NativeHost({bridge:{enabled:false},document:{getElementById(){throw Error('no DOM access')}}});ok(!off.enabled&&!off.sync()&&!off.blocksNativeSubmit(),'disabled no DOM access');
const host=createM004NativeHost({bridge,document:doc,scope:()=>scope,readRows:()=>{reads++;return [{user_id:owner}]},onError:()=>errs++});
ok(host.sync(),'native hosts mount');
const entry=doc.getElementById('mmhM004NativeEntry'),manager=doc.getElementById('mmhM004NativeManage'),history=doc.getElementById('mmhM004NativeHistory');
ok(form.children.indexOf(entry)===form.children.indexOf(label)+1,'entry directly after native category');
ok(manager.parentNode===panel&&history.parentNode===list.parentNode,'manager and history placement');
ok(category.value==='Dining'&&category.children.length===0,'native category untouched');
ok(flatten(entry).some(x=>x.tagName==='select'&&x.value==='a'),'nested select mounted');
ok(flatten(entry).filter(x=>x.tagName==='button').every(x=>x.type==='button'),'no native submit buttons');
ok(host.blocksNativeSubmit()&&form.events.get('submit').length===1,'capture guard installed');
let prevented=false,stopped=false;form.events.get('submit')[0].f({preventDefault(){prevented=true},stopImmediatePropagation(){stopped=true}});ok(prevented&&stopped,'native submit blocked');
ok(host.sync()&&doc.getElementById('mmhM004NativeEntry')===entry&&form.events.get('submit').length===1,'refresh without duplicate slots/listeners');
ok(reads===2&&history.children[0].textContent==='Dining → Breakfast','history refreshed');
scope={...s,realSession:true};ok(!host.sync()&&!entry.isConnected&&!manager.isConnected&&!history.isConnected&&!host.blocksNativeSubmit(),'real session detaches');
ok(form.events.get('submit').length===0,'submit listener removed');
scope={...s,configOwner:'other'};ok(!host.sync(),'owner mismatch denied');
scope=s;ok(host.sync(),'isolated workspace remount');
const old=doc.getElementById('mmhM004NativeManage');old.remove();ok(host.sync()&&doc.getElementById('mmhM004NativeManage')!==old,'host replacement repaired');
ready=false;ok(!host.sync()&&!doc.getElementById('mmhM004NativeEntry'),'unready view detached');
ready=true;ok(host.sync(),'ready again');host.dispose();ok(!host.sync()&&!doc.getElementById('mmhM004NativeManage')&&form.events.get('submit').length===0,'dispose permanent');
const collision=make('div','mmhM004NativeEntry',doc.body);const second=createM004NativeHost({bridge,document:doc,scope:()=>s,onError:()=>errs++});ok(!second.sync()&&collision.isConnected&&!second.blocksNativeSubmit(),'existing host collision never removed');
collision.remove();ok(second.sync(),'collision resolved');second.dispose();
ok(errs===1,'error reported once');
console.log('PASS: '+n+' M004 native placement assertions');
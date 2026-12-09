/* V0.0.4 isolated reference model. Synthetic IDs/data only. No network, DB, auth or browser integration. */
'use strict';
function runCustomerServiceV004MockTests(){
 const tests=[];const check=(name,pass)=>tests.push({name,pass:!!pass});
 const denied=f=>{try{f();return false}catch(e){return e.message==='denied'}};
 const bad=()=>{throw Error('denied')};
 const now={value:1000};
 const sessions=new Map([
 ['agent-a',{role:'agent',id:'staff-a',mfa:true,active:true,scope:new Set(['c-a'])}],
 ['agent-b',{role:'agent',id:'staff-b',mfa:true,active:true,scope:new Set(['c-b'])}],
 ['agent-low',{role:'agent',id:'staff-low',mfa:false,active:true,scope:new Set(['c-a'])}],
 ['a-phone',{role:'member',id:'member-a',active:true}],['a-desktop',{role:'member',id:'member-a',active:true}],['b-phone',{role:'member',id:'member-b',active:true}]
 ]);
 const profiles=new Map([['member-a',{uid:'0001',metadata:{full_name:'Mock A',name:'Fallback A',secret:'never return'},email:'a@example.invalid'}],['member-b',{uid:'0002',metadata:{name:'Mock B'},email:'b@example.invalid'}]]);
 const conversations=new Map([['c-a',{owner:'member-a'}],['c-b',{owner:'member-b'}]]);
 const messages=new Map([['reply-a1',{conversation:'c-a',kind:'support-reply'}],['reply-a2',{conversation:'c-a',kind:'support-reply'}],['reply-b1',{conversation:'c-b',kind:'support-reply'}],['member-a1',{conversation:'c-a',kind:'member-message'}],['legacy-a',{conversation:'c-a',kind:'support-reply',legacy:true}]]);
 const receipts=new Map(),audit=[];
 const session=token=>{const s=sessions.get(token);if(!s?.active)bad();return s};
 function authorizeAgent(token,cid){const s=session(token),c=conversations.get(cid);if(!c||s.role!=='agent'||s.mfa!==true||!s.scope.has(cid))bad();return c}
 function authorizeMember(token,cid){const s=session(token),c=conversations.get(cid);if(!c||s.role!=='member'||s.id!==c.owner)bad();return c}
 function nickname(metadata){for(const field of ['full_name','name']){const v=metadata?.[field];if(typeof v==='string'&&v.trim())return v.trim().slice(0,40)}return null}
 function detail(token,cid){const c=authorizeAgent(token,cid),p=profiles.get(c.owner);if(!p)bad();return {uid:p.uid,nickname:nickname(p.metadata)}}
 function receiptKey(cid,id){return JSON.stringify([cid,id])}
 function validReply(cid,id){const m=messages.get(id);return !!m&&m.conversation===cid&&m.kind==='support-reply'&&!m.legacy}
 // Visibility is a client behavior gate, not proof that a human has actually read a message.
 function visibleIds(view){if(!view?.active||!view.foreground||!view.conversation||!Array.isArray(view.items))return[];return [...new Set(view.items.filter(x=>x.rendered&&x.visible&&x.conversation===view.conversation&&x.kind==='support-reply'&&!x.legacy).map(x=>x.id))]}
 // Synchronous atomic reference model; real database locking and concurrency are not tested here.
 function acknowledge(token,cid,ids){const c=authorizeMember(token,cid);if(!Array.isArray(ids)||ids.length<1||ids.length>50||ids.some(id=>typeof id!=='string'||!validReply(cid,id)))bad();const keys=[...new Set(ids)];for(const id of keys){const key=receiptKey(cid,id);if(!receipts.has(key)){receipts.set(key,{owner:c.owner,readAt:now.value});audit.push({kind:'first-read',cid,id})}}return keys.map(id=>({id,readAt:receipts.get(receiptKey(cid,id)).readAt}))}
 function readStates(token,cid,ids){authorizeAgent(token,cid);if(!Array.isArray(ids)||ids.length>50||ids.some(id=>typeof id!=='string'))bad();return ids.map(id=>{const r=validReply(cid,id)?receipts.get(receiptKey(cid,id)):null;return {id,readAt:r?.readAt??null}})}
 function checkmark(persisted,state){return !persisted?'pending':Number.isFinite(state?.readAt)?'double':'single'}
 function removeConversation(cid){const c=conversations.get(cid);if(!c)return;for(const [id,m] of messages)if(m.conversation===cid){receipts.delete(receiptKey(cid,id));messages.delete(id)}conversations.delete(cid)}
 // Client request binding; server-side auth must still be rechecked on each request.
 function createDetailGuard(){let epoch=0,current=null,unlocked=false;return{open(cid){current=cid;unlocked=true;return ++epoch},close(){current=null;unlocked=false;++epoch},accept(ticket,cid,result){return unlocked&&ticket===epoch&&cid===current?result:null}}}
 check('nickname full_name precedence',detail('agent-a','c-a').nickname==='Mock A');
 check('nickname name fallback',detail('agent-b','c-b').nickname==='Mock B');
 check('detail contains only UID and nickname',Object.keys(detail('agent-a','c-a')).sort().join(',')==='nickname,uid');
 profiles.get('member-a').metadata={full_name:'  Updated  '};check('nickname update',detail('agent-a','c-a').nickname==='Updated');
 profiles.get('member-a').metadata={full_name:'  ',name:''};check('unset nickname remains null',detail('agent-a','c-a').nickname===null);
 check('no email fallback',!JSON.stringify(detail('agent-a','c-a')).includes('@'));
 check('cross-agent detail denial',denied(()=>detail('agent-a','c-b')));
 check('MFA gate',denied(()=>detail('agent-low','c-a')));
 check('member cannot read agent detail',denied(()=>detail('a-phone','c-a')));
 check('UID is not conversation authority',denied(()=>detail('agent-a','0001')));
 check('arbitrary UUID is not conversation authority',denied(()=>detail('agent-a','member-a')));
 check('unknown session denied',denied(()=>detail('unknown','c-a')));
 const guard=createDetailGuard(),ticket=guard.open('c-a');guard.open('c-b');check('stale detail rejected after switch',guard.accept(ticket,'c-a',{nickname:'old'})===null);
 const fresh=guard.open('c-a');check('current detail accepted',guard.accept(fresh,'c-a',{uid:'0001'}).uid==='0001');
 guard.close();check('logout invalidates pending detail',guard.accept(fresh,'c-a',{uid:'0001'})===null);
 sessions.get('agent-a').active=false;check('revoked session denied',denied(()=>detail('agent-a','c-a')));sessions.get('agent-a').active=true;
 sessions.get('agent-a').scope.delete('c-a');check('revoked scope denied',denied(()=>detail('agent-a','c-a')));sessions.get('agent-a').scope.add('c-a');
 check('no receipt from send alone',checkmark(true,readStates('agent-a','c-a',['reply-a1'])[0])==='single');
 check('pending is not sent',checkmark(false,{readAt:1000})==='pending');
 const view={active:true,foreground:true,conversation:'c-a',items:[{id:'reply-a1',rendered:true,visible:true,conversation:'c-a',kind:'support-reply'},{id:'reply-a2',rendered:true,visible:false,conversation:'c-a',kind:'support-reply'},{id:'reply-b1',rendered:true,visible:true,conversation:'c-b',kind:'support-reply'},{id:'member-a1',rendered:true,visible:true,conversation:'c-a',kind:'member-message'},{id:'legacy-a',rendered:true,visible:true,conversation:'c-a',kind:'support-reply',legacy:true}]};
 check('visible rendered reply only',visibleIds(view).join(',')==='reply-a1');
 check('hidden tab no acknowledgment',visibleIds({...view,foreground:false}).length===0);
 check('inactive conversation no acknowledgment',visibleIds({...view,active:false}).length===0);
 check('unrendered reply excluded',visibleIds({...view,items:[{...view.items[0],rendered:false}]}).length===0);
 check('duplicate visible ids deduplicated',visibleIds({...view,items:[view.items[0],view.items[0]]}).length===1);
 check('cross-member receipt denied',denied(()=>acknowledge('b-phone','c-a',['reply-a1'])));
 check('cross-conversation ID denied',denied(()=>acknowledge('a-phone','c-a',['reply-b1'])));
 check('forged message ID denied',denied(()=>acknowledge('a-phone','c-a',['forged'])));
 check('incoming member message denied',denied(()=>acknowledge('a-phone','c-a',['member-a1'])));
 check('legacy ID denied',denied(()=>acknowledge('a-phone','c-a',['legacy-a'])));
 check('agent cannot acknowledge for member',denied(()=>acknowledge('agent-a','c-a',['reply-a1'])));
 check('invalid batch atomic rejection',denied(()=>acknowledge('a-phone','c-a',['reply-a1','forged']))&&receipts.size===0);
 check('empty batch denied',denied(()=>acknowledge('a-phone','c-a',[])));
 check('oversized batch denied',denied(()=>acknowledge('a-phone','c-a',Array(51).fill('reply-a1'))));
 check('first read uses server model clock',acknowledge('a-phone','c-a',visibleIds(view))[0].readAt===1000);
 check('confirmed receipt double check',checkmark(true,readStates('agent-a','c-a',['reply-a1'])[0])==='double');
 check('unseen reply remains single',checkmark(true,readStates('agent-a','c-a',['reply-a2'])[0])==='single');
 now.value=2000;check('second device duplicate preserves first read',acknowledge('a-desktop','c-a',['reply-a1'])[0].readAt===1000);
 check('duplicate request no duplicate audit',audit.length===1&&receipts.size===1);
 now.value=500;check('backward clock duplicate preserves first read',acknowledge('a-phone','c-a',['reply-a1'])[0].readAt===1000);
 check('other agent receipt denied',denied(()=>readStates('agent-b','c-a',['reply-a1'])));
 check('MFA required for receipt query',denied(()=>readStates('agent-low','c-a',['reply-a1'])));
 check('legacy and unrelated status remain unknown',readStates('agent-a','c-a',['legacy-a','reply-b1','unknown']).every(x=>x.readAt===null));
 now.value=3000;acknowledge('b-phone','c-b',['reply-b1']);removeConversation('c-a');
 check('conversation deletion clears own receipts',!receipts.has(receiptKey('c-a','reply-a1'))&&!messages.has('reply-a1'));
 check('deletion preserves unrelated conversation',receipts.has(receiptKey('c-b','reply-b1'))&&messages.has('reply-b1'));
 check('deleted conversation cannot be read',denied(()=>detail('agent-a','c-a')));
 check('deleted conversation cannot acknowledge',denied(()=>acknowledge('a-phone','c-a',['reply-a1'])));
 check('receipt read output minimal',Object.keys(readStates('agent-b','c-b',['reply-b1'])[0]).sort().join(',')==='id,readAt');
 return tests;
}
if(typeof module!=='undefined'&&module.exports){module.exports={runCustomerServiceV004MockTests};if(require.main===module){const results=runCustomerServiceV004MockTests();console.log(JSON.stringify({passed:results.filter(t=>t.pass).length,total:results.length,results},null,2));if(results.some(t=>!t.pass))process.exitCode=1}}

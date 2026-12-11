// Explicitly authorized synthetic test sessions only. No auto-run, no credentials in source.
// call(identity, route, payload) must use the approved isolated HTTP endpoint and real test JWTs.
// key() must return fresh req-<32 hex> from a cryptographic random generator.
async function runTrialAcceptance({approved=false,call,key}={}){
 if(approved!==true||typeof call!=='function'||typeof key!=='function')throw Error('trial not authorized');
 const pass=[],check=(n,v)=>{if(!v)throw Error(n);pass.push(n)},req=(who,route,p={})=>call(who,route,p);
 const ok=(r)=>{if(r?.status!==200||r.body?.ok!==true)throw Error('expected success');return r.body.data};
 const write=(who,route,p)=>req(who,route,{...p,key:key()});
 const a=ok(await req('memberA','me')),b=ok(await req('memberB','me')),staff=ok(await req('agent','me')),lead=ok(await req('lead','me'));
 check('four distinct approved accounts',new Set([a.identity,b.identity,staff.identity,lead.identity]).size===4&&a.role==='member'&&b.role==='member'&&staff.role==='agent'&&lead.role==='lead');
 const x=ok(await write('memberA','create',{topic:'Synthetic support A',body:'Trial message A'})),y=ok(await write('memberB','create',{topic:'Synthetic support B',body:'Trial message B'}));
 check('separate case IDs',x.id!==y.id);
 const listA=ok(await req('memberA','list')),listB=ok(await req('memberB','list'));
 check('member list isolation',listA.cases.some(c=>c.id===x.id)&&!listA.cases.some(c=>c.id===y.id)&&listB.cases.some(c=>c.id===y.id)&&!listB.cases.some(c=>c.id===x.id));
 check('foreign detail denied',(await req('memberB','detail',{id:x.id})).status===404);
 check('foreign write denied',(await write('memberB','send',{id:x.id,rev:x.rev,body:'Forbidden fixture'})).status===404);
 check('member audit denied',(await req('memberA','audit')).status===403);
 const taken=ok(await write('agent','take',{id:x.id,rev:x.rev}));
 const before=ok(await req('memberA','detail',{id:x.id}));
 const note=ok(await write('agent','note',{id:x.id,rev:taken.rev,body:'SYNTHETIC STAFF NOTE'}));
 const after=ok(await req('memberA','detail',{id:x.id}));
 check('internal note does not change public revision or cursor',before.rev===after.rev&&before.lastSeq===after.lastSeq&&!('notes' in after)&&!('owner' in after)&&!JSON.stringify(after).includes('SYNTHETIC STAFF NOTE'));
 const staffView=ok(await req('agent','detail',{id:x.id}));check('assigned staff sees note',staffView.notes.some(n=>n.body==='SYNTHETIC STAFF NOTE'));
 const reply={id:x.id,rev:note.rev,body:'Synthetic staff reply',key:key()};
 const sent=ok(await req('agent','send',reply));const replay=ok(await req('agent','send',reply));check('exact duplicate receipt',sent.id===replay.id&&sent.rev===replay.rev&&replay.replayed===true);
 check('changed duplicate denied',(await req('agent','send',{...reply,body:'Changed fixture'})).status===409);
 const memberView=ok(await req('memberA','detail',{id:x.id}));
 check('member sees one reply',memberView.messages.filter(m=>m.body==='Synthetic staff reply').length===1&&memberView.unread===1);
 ok(await write('memberA','seen',{id:x.id,seq:memberView.lastSeq}));
 check('read marker persisted',ok(await req('memberA','detail',{id:x.id})).unread===0);
 const follow=ok(await write('memberA','send',{id:x.id,rev:memberView.rev,body:'Synthetic followup'}));
 const staffLatest=ok(await req('agent','detail',{id:x.id}));
 check('staff receives followup',staffLatest.messages.some(m=>m.body==='Synthetic followup')&&staffLatest.rev>=follow.rev);
 const resolved=ok(await write('agent','resolve',{id:x.id,rev:staffLatest.rev}));
 const closed=ok(await write('lead','close',{id:x.id,rev:resolved.rev}));
 const final=ok(await req('memberA','detail',{id:x.id}));
 check('terminal status read-only',final.state==='closed'&&(await write('memberA','send',{id:x.id,rev:final.rev,body:'Late fixture'})).status===409);
 check('closure recorded',closed.id===x.id);
 check('second member unaffected',ok(await req('memberB','detail',{id:y.id})).messages.length===1);
 const audit=ok(await req('lead','audit'));check('audit metadata only',audit.events.some(e=>e.cid===x.id&&e.action==='close')&&!JSON.stringify(audit).includes('Synthetic staff reply')&&!JSON.stringify(audit).includes('SYNTHETIC STAFF NOTE'));
 return {passed:pass.length,checks:pass,caseIds:[x.id,y.id]};
}
export {runTrialAcceptance};

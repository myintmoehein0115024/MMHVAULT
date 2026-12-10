'use strict';
// Offline read-position model layered on V0.6.3 synthetic service. Not database persistence or authorization.
function createReadState(service,{mode='closed'}={}){
 const positions=new Map();
 const valid=n=>Number.isSafeInteger(n)&&n>0;
 function state(ctx,thread,{revision=null,seen=null}={}){
  if(mode!=='synthetic-only')return {status:'denied'};
  let page=service.page(ctx,thread,{limit:50});
  if(page.status!=='ok')return {status:page.status};
  if(seen!==null&&(!valid(seen)||!valid(revision)))return {status:'invalid'};
  if(seen!==null&&revision!==page.revision)return {status:'conflict'};
  const rev=page.revision,items=[...page.items];let pages=1;
  while(page.before!==null){
   if(++pages>4)return {status:'fixture_limit'};
   page=service.page(ctx,thread,{before:page.before,revision:rev,limit:50});
   if(page.status!=='ok')return {status:page.status};
   items.push(...page.items);
  }
  const key=JSON.stringify([ctx.id,ctx.role,ctx.epoch,thread]);
  let last=positions.get(key)||0;
  if(seen!==null){
   if(!items.some(x=>x.seq===seen))return {status:'invalid'};
   last=Math.max(last,seen);positions.set(key,last);
  }
  const incoming=ctx.role==='member'?'staff':'member';
  return {status:'ok',last_seq:last,unread:items.filter(x=>x.seq>last&&x.from===incoming).length,revision:rev};
 }
 return {state};
}
function runV065(createService){
 const checks=[],check=(n,v)=>{if(!v)throw Error(n);checks.push(n)};
 const service=createService({mode:'synthetic-only'}),read=createReadState(service,{mode:'synthetic-only'});
 const m={id:'m1',role:'member',epoch:1},m2={id:'m2',role:'member',epoch:1},s={id:'s1',role:'staff',epoch:1},s2={id:'s2',role:'staff',epoch:1};
 const state=(c=m,o={},t='t1')=>read.state(c,t,o);
 check('default closed',createReadState(service).state(m,'t1').status==='denied');
 check('production closed',createReadState(service,{mode:'production'}).state(m,'t1').status==='denied');
 check('empty unread',state().unread===0);
 check('other member denied',state(m2).status==='denied');
 check('unassigned staff denied',state(s2).status==='denied');
 for(let i=1;i<=7;i++){
  const r=service.send(i%2?m:s,'t1',{operation:'fixture-'+i,body:'message-'+i,revision:i});
  if(r.status!=='sent')throw Error('fixture seed');
 }
 check('member counts incoming staff only',state().unread===3);
 check('staff counts incoming member only',state(s).unread===4);
 check('mark through existing message',state(m,{revision:8,seen:5}).last_seq===5&&state().unread===1);
 check('same epoch second device shares position',state({...m,device:'second'}).last_seq===5);
 check('older device position cannot regress',state(m,{revision:8,seen:3}).last_seq===5);
 check('invalid future sequence denied',state(m,{revision:8,seen:99}).status==='invalid');
 check('stale revision denied',state(m,{revision:7,seen:8}).status==='conflict');
 check('missing revision denied',state(m,{seen:8}).status==='invalid');
 check('invalid write leaves position unchanged',state().last_seq===5);
 check('staff position independent',state(s).last_seq===0);
 check('staff mark does not alter member',state(s,{revision:8,seen:4}).unread===2&&state().last_seq===5);
 check('other thread independent',state(m2,{},'t2').last_seq===0&&state(m2,{},'t2').unread===0);
 check('new incoming message increments unread',service.send(s,'t1',{operation:'new',body:'new',revision:8}).status==='sent'&&state().unread===2);
 check('reassignment removes prior staff access',service.fixtureChange('t1',{owner:'s2'})&&state(s).status==='denied'&&state(s2).unread===4);
 check('new actor epoch does not inherit position',service.fixtureRevoke('m1')&&state({...m,epoch:2}).last_seq===0&&state(m).status==='denied');
 check('closed history remains readable',service.fixtureChange('t1',{mode:'closed'})&&state({...m,epoch:2}).unread===4);
 return checks;
}
if(typeof module!=='undefined')module.exports={createReadState,runV065};

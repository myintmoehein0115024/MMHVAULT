'use strict';
// Synthetic reference model only, not connected to runtime, storage or authentication.
function runV008(){
 const result=[],check=(name,pass)=>result.push({name,pass:!!pass});
 const throws=(fn,code)=>{try{fn();return false}catch(e){return e.message===code}};
 const err=code=>{throw Error(code)};
 let clock=1000;const grants=new Map([['a',{active:true,expires:9999}],['b',{active:true,expires:9999}]]);
 const sessions=new Map([['a1',{owner:'a',active:true,aal:2}],['a2',{owner:'a',active:true,aal:2}],['b1',{owner:'b',active:true,aal:2}],['low',{owner:'a',active:true,aal:1}],['member',{owner:'member',active:true,aal:2}]]);
 const records=new Map(),operations=new Map(),retired=new Set();
 const languages=new Set(['zh','en','my']);
 function actor(token){const s=sessions.get(token),g=grants.get(s?.owner);if(!s?.active||s.aal!==2||!g?.active||g.expires<=clock)err('denied');return s.owner}
 function idKey(owner,id){return JSON.stringify([owner,id])}
 function list(token,lang){const owner=actor(token);if(!languages.has(lang))err('invalid');return [...records.values()].filter(r=>r.owner===owner&&r.lang===lang).map(({id,lang,text,revision})=>({id,lang,text,revision}));}
 function mutate(token,command){const owner=actor(token);const {op,id,lang,action,expected}=command;
  if(!['add','edit','delete'].includes(action)||!languages.has(lang)||typeof id!=='string'||!id||id.length>64||typeof op!=='string'||!op||op.length>64||!Number.isSafeInteger(expected)||expected<0)err('invalid');
  const text=action==='delete'?'':typeof command.text==='string'?command.text.trim():'';
  if(action!=='delete'&&(!text||text.length>300))err('invalid');
  const opKey=idKey(owner,op),key=idKey(owner,id),payload=JSON.stringify([id,lang,action,expected,text]),prior=operations.get(opKey);
  if(prior){if(prior.payload!==payload)err('operation_conflict');return {...prior.response,replayed:true}}
  const old=records.get(key);
  if(action==='add'){if(expected!==0||old||retired.has(key))err('conflict');if(list(token,lang).length>=12)err('limit')}
  else if(!old||old.lang!==lang||old.revision!==expected)err('conflict');
  if(action!=='delete'&&[...records.values()].some(r=>r.owner===owner&&r.lang===lang&&r.id!==id&&r.text===text))err('duplicate');
  if(expected>=Number.MAX_SAFE_INTEGER)err('conflict');
  const response={id,lang,revision:expected+1,deleted:action==='delete'};
  if(action==='delete'){records.delete(key);retired.add(key)}else records.set(key,{owner,id,lang,text,revision:expected+1});
  operations.set(opKey,{payload,response});return {...response,replayed:false};
 }
 const add=(id='t1',op='op1',text='Mock text',lang='zh')=>({id,op,text,lang,action:'add',expected:0});
 check('empty list',list('a1','zh').length===0);
 check('create revision one',mutate('a1',add()).revision===1);
 check('second session sees template',list('a2','zh')[0].text==='Mock text');
 check('different staff cannot see template',list('b1','zh').length===0);
 check('same identifier isolated by owner',mutate('b1',add()).revision===1&&list('b1','zh').length===1);
 check('replay returns same version',mutate('a2',add()).replayed&&list('a1','zh').length===1);
 check('operation payload mismatch denied',throws(()=>mutate('a1',add('t1','op1','different')),'operation_conflict'));
 check('duplicate text denied',throws(()=>mutate('a1',add('t2','op2')),'duplicate'));
 check('other language independent',mutate('a1',add('t3','op3','Mock text','en')).revision===1);
 check('unsupported language denied',throws(()=>mutate('a1',add('t4','op4','text','fr')),'invalid'));
 check('empty text denied',throws(()=>mutate('a1',add('t4','op4',' ')),'invalid'));
 check('length denied',throws(()=>mutate('a1',add('t4','op4','x'.repeat(301))),'invalid'));
 const edit={id:'t1',op:'edit1',lang:'zh',action:'edit',expected:1,text:'Updated'};
 check('update increments version',mutate('a2',edit).revision===2);
 check('stale competing edit denied',throws(()=>mutate('a1',{...edit,op:'edit2',text:'Old'}),'conflict'));
 check('edit retry returns recorded version',mutate('a1',edit).replayed);
 check('cross owner edit cannot alter a',throws(()=>mutate('b1',{...edit,expected:2}),'conflict')&&list('a1','zh')[0].text==='Updated');
 check('wrong language update denied',throws(()=>mutate('a1',{...edit,op:'edit3',lang:'en',expected:2}),'conflict'));
 check('MFA denied',throws(()=>list('low','zh'),'denied'));
 check('member not staff denied',throws(()=>mutate('member',add()),'denied'));
 const del={id:'t1',op:'delete1',lang:'zh',action:'delete',expected:2};
 check('delete confirmed version',mutate('a1',del).deleted&&list('a2','zh').length===0);
 check('delete retry idempotent',mutate('a2',del).replayed);
 check('retired ID cannot be recreated',throws(()=>mutate('a1',add('t1','recreate','Recreated')),'conflict'));
 check('late edit cannot resurrect deleted record',throws(()=>mutate('a2',{...edit,op:'late-edit',expected:2}),'conflict'));
 check('other owner unaffected by retired ID',list('b1','zh').some(r=>r.id==='t1'));
 check('other staff preserved',list('b1','zh').length===1);
 check('other language preserved',list('a1','en').length===1);
 for(let i=0;i<12;i++)mutate('a1',add('n'+i,'n'+i,'Template '+i));
 check('per-language cap',throws(()=>mutate('a1',add('extra','extra','Extra')),'limit'));
 check('rejected request leaves list unchanged',list('a1','zh').length===12);
 clock=9999;check('expired grant denied',throws(()=>list('a1','zh'),'denied'));
 clock=1000;grants.get('a').active=false;check('revoked grant denies replay',throws(()=>mutate('a1',del),'denied'));
 grants.get('a').active=true;sessions.get('a1').active=false;check('revoked session denies list',throws(()=>list('a1','zh'),'denied'));
 check('another valid session remains usable',list('a2','zh').length===12);
 check('no owner or operation metadata returned',Object.keys(list('a2','zh')[0]).sort().join(',')==='id,lang,revision,text');
 return result;
}
if(typeof module!=='undefined'&&module.exports){module.exports={runV008};if(require.main===module){const r=runV008();console.log(JSON.stringify({passed:r.filter(x=>x.pass).length,total:r.length,results:r},null,2));if(r.some(x=>!x.pass))process.exitCode=1}}

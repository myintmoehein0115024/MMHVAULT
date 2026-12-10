/* M004 third-slot registration coordinator contract. Default closed.
 * Not a server authorization implementation or a credential handler.
 * All ports must be independently reviewed, authenticated and server-scoped.
 * No existing Alpha/Beta user or role can be changed by this contract. */
export function createM004Registration({enabled=false,expiresAt,port,now=Date.now}={}){
 const slot='qa_v2_m004';
 const methods=['reserve','confirm','inspect','close'];
 let state='closed',busy=false,epoch=0,operation=null,revision=null,attempted=false;
 const counts={reserve:0,confirm:0,inspect:0};
 const valid=()=>enabled===true&&Number.isFinite(expiresAt)&&expiresAt>now()&&expiresAt-now()<=1800000;
 const id=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
 const snapshot=()=>Object.freeze({state,busy,counts:Object.freeze({...counts}),reconciliationRequired:attempted&&state!=='verified'});
 const admitted=()=>port?.dedicated===true&&methods.every(k=>typeof port[k]==='function');
 const close=()=>{epoch++;busy=false;operation=revision=null;if(state!=='verified')state='stopped';try{port?.close?.()}catch{}return snapshot()};
 const live=e=>{if(e!==epoch||!valid())throw Error('closed')};
 const same=x=>x?.slot===slot&&x.operationId===operation&&x.admin===false;
 async function reserve(confirmed=false){
  if(state!=='closed'||busy||confirmed!==true||!valid()||!admitted())return snapshot();
  busy=true;state='reserving';const e=epoch;
  try{counts.reserve++;attempted=true;const x=await port.reserve({slot});live(e);
   if(x?.slot!==slot||!id(x.operationId)||x.status!=='reserved'||x.admin!==false||!Number.isSafeInteger(x.revision)||x.revision<1)throw Error('unconfirmed');
   operation=x.operationId;revision=x.revision;state='reserved';busy=false;return snapshot()
  }catch{return close()}finally{busy=false}
 }
 async function confirm(confirmed=false){
  if(state!=='reserved'||busy||confirmed!==true)return snapshot();
  if(!valid())return close();busy=true;state='confirming';const e=epoch;
  try{counts.confirm++;const x=await port.confirm({slot,operationId:operation,expectedRevision:revision});live(e);
   if(!same(x)||x.status!=='created'||!Number.isSafeInteger(x.revision)||x.revision!==revision+1)throw Error('unconfirmed');
   revision=x.revision;state='created';busy=false;return snapshot()
  }catch{return close()}finally{busy=false}
 }
 async function inspect(confirmed=false){
  if(state!=='created'||busy||confirmed!==true)return snapshot();
  if(!valid())return close();busy=true;const e=epoch;
  try{counts.inspect++;const x=await port.inspect({slot,operationId:operation});live(e);
   if(!same(x)||x.status!=='active'||x.revision!==revision||x.ownerBound!==true||x.isolated!==true||x.mfaVerified!==true||x.aal!=='aal2')throw Error('unconfirmed');
   state='verified';busy=false;return close()
  }catch{return close()}finally{busy=false}
 }
 return Object.freeze({reserve,confirm,inspect,close,snapshot});
}

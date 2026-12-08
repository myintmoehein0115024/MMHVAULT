// Pure app-only candidate. No I/O or authority; trusted server plan/resolver required.
export function createAppPublicationPolicy({maxRecipients=100,ttlSeconds=300}={}){
 if(!Number.isSafeInteger(maxRecipients)||maxRecipients<1||maxRecipients>100||!Number.isSafeInteger(ttlSeconds)||ttlSeconds<1||ttlSeconds>300)throw Error('Invalid publication limits');
 const categories=['announcements','updates','maintenance','support','security_alerts','personal','service'];
 const groups=['single','multiple','personal','business','all'];
 const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
 const exact=(x,ks)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
 const fail=()=>{throw Error('Publication rejected')};
 const admin=a=>{if(!a||a.verified!==true||a.canPublishApp!==true||!uuid(a.actorId)||!uuid(a.sessionId))fail();return {actorId:a.actorId,sessionId:a.sessionId}};
 const clock=n=>{if(!Number.isSafeInteger(n)||n<0||n>Number.MAX_SAFE_INTEGER-ttlSeconds)fail();return n};
 function normalize(input){
  if(!exact(input,['category','audience','ids','title','body'])||!categories.includes(input.category)||!groups.includes(input.audience)||!Array.isArray(input.ids)||input.ids.length>maxRecipients||input.ids.some(id=>!uuid(id))||new Set(input.ids).size!==input.ids.length)fail();
  if(input.audience==='single'?input.ids.length!==1:input.audience==='multiple'?input.ids.length<2:input.ids.length!==0)fail();
  if(typeof input.title!=='string'||typeof input.body!=='string'||!input.title.trim()||!input.body.trim()||[...input.title].length>150||[...input.body].length>2000||input.title.includes('\0')||input.body.includes('\0'))fail();
  return {category:input.category,audience:input.audience,ids:[...input.ids].sort(),title:input.title.trim(),body:input.body.trim()};
 }
 function resolve(input,rows){
  if(!Array.isArray(rows)||!rows.length||rows.length>maxRecipients||rows.some(r=>!r||!uuid(r.id)||r.eligible!==true||!Array.isArray(r.groups)||r.groups.some(g=>!['personal','business'].includes(g))))fail();
  const ids=rows.map(r=>r.id).sort();
  if(new Set(ids).size!==ids.length)fail();
  if(['single','multiple'].includes(input.audience)&&JSON.stringify(ids)!==JSON.stringify(input.ids))fail();
  if(['personal','business'].includes(input.audience)&&rows.some(r=>!r.groups.includes(input.audience)))fail();
  return ids;
 }
 function preview({actor,input,recipients,now,publicationId}){
  const owner=admin(actor),draft=normalize(input),ids=resolve(draft,recipients),created=clock(now);
  if(!uuid(publicationId))fail();
  return {publicationId,...owner,draft,ids,count:ids.length,created,expires:created+ttlSeconds,step:0,required:draft.audience==='single'?1:2,state:'pending'};
 }
 function confirm({actor,plan,input,recipients,now,step,confirmedCount}){
  const owner=admin(actor),time=clock(now);
  if(!plan||plan.state!=='pending'||!uuid(plan.publicationId)||owner.actorId!==plan.actorId||owner.sessionId!==plan.sessionId||!Number.isSafeInteger(plan.created)||plan.expires!==plan.created+ttlSeconds||time<plan.created||time>=plan.expires)fail();
  const draft=normalize(input),ids=resolve(draft,recipients),required=draft.audience==='single'?1:2;
  if(JSON.stringify(draft)!==JSON.stringify(plan.draft)||JSON.stringify(ids)!==JSON.stringify(plan.ids)||plan.count!==ids.length||plan.required!==required||!Number.isInteger(plan.step)||plan.step<0||plan.step>=required||step!==plan.step+1||confirmedCount!==ids.length)fail();
  return {...plan,step,state:step===required?'ready':'pending'};
 }
 return Object.freeze({normalize,preview,confirm});
}

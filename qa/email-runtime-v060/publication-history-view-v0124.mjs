// V0124 offline response projection for V0108 history shape. No auth, storage, transport or delivery authority.
export function projectPublicationHistory(response,limit){
 const unavailable=()=>({state:'unavailable',records:[],more:false,sendEnabled:false});
 const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
 const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
 const timestamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
 const categories=['announcements','updates','maintenance','support','security_alerts','personal','service'];
 if(!Number.isInteger(limit)||limit<1||limit>20||!exact(response,['state','records','more'])||response.state!=='available'||!Array.isArray(response.records)||typeof response.more!=='boolean'||response.records.length>limit||(response.more&&response.records.length!==limit))return unavailable();
 const seen=new Set(),records=[];
 for(const r of response.records){
  if(!exact(r,['publicationId','status','recipientCount','category','confirmedStep','requiredSteps','eventAt'])||!uuid(r.publicationId)||seen.has(r.publicationId)||!timestamp(r.eventAt)||!Number.isInteger(r.recipientCount)||r.recipientCount<1||r.recipientCount>100||![1,2].includes(r.requiredSteps)||!Number.isInteger(r.confirmedStep)||r.confirmedStep<0)return unavailable();
  if(r.status==='published'){if(!categories.includes(r.category)||r.confirmedStep!==r.requiredSteps)return unavailable()}
  else if(r.status==='cancelled'){if(r.category!==null||r.confirmedStep>=r.requiredSteps)return unavailable()}
  else return unavailable();
  const previous=records.at(-1);
  // SQL sorts full-precision timestamps before projecting milliseconds; ties preserve server order.
  if(previous&&previous.eventAt<r.eventAt)return unavailable();
  seen.add(r.publicationId);
  records.push({publicationId:r.publicationId,status:r.status,recipientCount:r.recipientCount,category:r.category,confirmedStep:r.confirmedStep,requiredSteps:r.requiredSteps,eventAt:r.eventAt});
 }
 return {state:records.length?'available':'empty',records,more:response.more,sendEnabled:false};
}

/* Same-tab reload recovery. Stores only owner-scoped month and version IDs.
 * Neither authentication nor a durable server receipt. No financial amounts. */
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const month=x=>typeof x==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(x);
export function createNativeBudgetJournal(storage){
 if(!storage||!['getItem','setItem','removeItem'].every(k=>typeof storage[k]==='function'))throw Error('Recovery storage unavailable');
 const key=owner=>{if(!uuid(owner))throw Error('Invalid owner');return 'mmhvault:m004:budget:v1:'+owner};
 function read(owner){
  const raw=storage.getItem(key(owner));if(raw===null)return null;
  if(typeof raw!=='string'||raw.length>300)throw Error('Invalid recovery reference');
  const v=JSON.parse(raw);
  if(!v||Object.keys(v).length!==4||!month(v.month)||!uuid(v.previous)||!uuid(v.next)||v.previous===v.next||!uuid(v.operationId))throw Error('Invalid recovery reference');
  return {month:v.month,previous:v.previous,next:v.next,operationId:v.operationId};
 }
 const equal=(a,b)=>!!a&&!!b&&['month','previous','next','operationId'].every(k=>a[k]===b[k]);
 function reserve(owner,v){
  if(read(owner)!==null||!v||!month(v.month)||!uuid(v.previous)||!uuid(v.next)||v.previous===v.next||!uuid(v.operationId))throw Error('Recovery review required');
  const r={month:v.month,previous:v.previous,next:v.next,operationId:v.operationId};
  storage.setItem(key(owner),JSON.stringify(r));if(!equal(read(owner),r))throw Error('Recovery reference unavailable');
  return r;
 }
 function clear(owner,v){
  if(!equal(read(owner),v))throw Error('Recovery reference changed');
  storage.removeItem(key(owner));if(read(owner)!==null)throw Error('Recovery reference remains');
 }
 return Object.freeze({read,reserve,clear,equal});
}

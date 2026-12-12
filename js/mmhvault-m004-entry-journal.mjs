/* M004 reload-only recovery journal. No financial data or authentication tokens.
 * Session storage is a convenience, never an authorization or cross-device lock.
 */
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
export function createM004EntryJournal(storage){
 const key=owner=>{if(!uuid(owner))throw Error('Invalid owner');return 'mmhvault:m004:entry:v1:'+owner};
 function read(owner){
  const v=storage.getItem(key(owner));
  if(v!==null&&!uuid(v))throw Error('Invalid recovery reference');
  return v;
 }
 function reserve(owner,operation){
  if(!uuid(operation)||read(owner)!==null)throw Error('Recovery review required');
  storage.setItem(key(owner),operation);
  if(read(owner)!==operation)throw Error('Recovery reference unavailable');
 }
 function clear(owner,operation){
  if(!uuid(operation)||read(owner)!==operation)throw Error('Recovery reference changed');
  storage.removeItem(key(owner));
  if(read(owner)!==null)throw Error('Recovery reference remains');
 }
 return Object.freeze({read,reserve,clear});
}

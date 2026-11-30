// Candidate adapter for isolated SQLite-backed Durable Objects. No resource or schema creation.
// Only the history store's known statements may be executed; caller owns initialization.
const READ='SELECT at,price,fetched_at FROM crypto_history_observations_v1 WHERE source=? AND symbol=? AND conflict=0 AND at>=? AND at<=? AND fetched_at<=? ORDER BY at ASC LIMIT ?';
const EXPIRY_CHECK='SELECT 1 AS pending FROM crypto_history_observations_v1 INDEXED BY crypto_history_expiry_v1 WHERE source=? AND at<? LIMIT 1';
const EXPIRY_DELETE='DELETE FROM crypto_history_observations_v1 WHERE (source,symbol,at) IN (SELECT source,symbol,at FROM crypto_history_observations_v1 INDEXED BY crypto_history_expiry_v1 WHERE source=? AND at<? ORDER BY at LIMIT ?)';
const WRITES=new Set([
 EXPIRY_DELETE,
 'INSERT INTO crypto_history_observations_v1(source,symbol,at,price,fetched_at) VALUES(?,?,?,?,?) ON CONFLICT(source,symbol,at) DO UPDATE SET conflict=1 WHERE price<>excluded.price',
 'DELETE FROM crypto_history_observations_v1 WHERE source=? AND symbol=? AND at IN (SELECT at FROM crypto_history_observations_v1 WHERE source=? AND symbol=? ORDER BY at DESC LIMIT -1 OFFSET ?)'
]);
export function createHistorySqlTransaction(storage,{onUsage}={}){
 if(typeof storage?.transactionSync!=='function'||typeof storage?.sql?.exec!=='function')throw new TypeError('synchronous SQL storage required');
 return function transaction(fn){
  if(typeof fn!=='function'||fn.constructor?.name==='AsyncFunction')throw new TypeError('synchronous callback required');
  let active=false,rowsRead=0,rowsWritten=0,statements=0,complete=true,committed=false;
  function execute(sql,args,read){
   if(!active||(read?sql!==READ&&sql!==EXPIRY_CHECK:!WRITES.has(sql)))throw new Error('invalid history SQL access');
   if((sql===EXPIRY_DELETE||sql===EXPIRY_CHECK)&&(args.length!==(sql===EXPIRY_DELETE?3:2)||typeof args[0]!=='string'||!Number.isSafeInteger(args[1])||args[1]<0||(sql===EXPIRY_DELETE&&(!Number.isSafeInteger(args[2])||args[2]<1||args[2]>256))))throw new Error('invalid expiry bounds');
   statements++;
   try{
    const cursor=storage.sql.exec(sql,...args);
    // Fully consume before reading counters; no cursor escapes the transaction.
    const rows=cursor.toArray();
    const r=cursor.rowsRead,w=cursor.rowsWritten;
    if(!Number.isSafeInteger(r)||r<0||!Number.isSafeInteger(w)||w<0||!Number.isSafeInteger(rowsRead+r)||!Number.isSafeInteger(rowsWritten+w)){complete=false;throw new Error('invalid SQL usage counters')}
    rowsRead+=r;rowsWritten+=w;
    return read?rows:undefined;
   }catch(e){complete=false;throw e}
  }
  try{
   const result=storage.transactionSync(()=>{
    active=true;
    try{
     const value=fn(Object.freeze({run:(sql,...args)=>execute(sql,args,false),all:(sql,...args)=>execute(sql,args,true)}));
     if(value&&typeof value.then==='function')throw new TypeError('asynchronous SQL callback');
     if(!complete)throw new Error('incomplete SQL usage');
     return value;
    }finally{active=false}
   });
   committed=true;return result;
  }finally{
   active=false;
   // Measurement only: not an account-wide quota guard. Failed statements may be unmeasured.
   if(typeof onUsage==='function'){try{onUsage(Object.freeze({rowsRead,rowsWritten,statements,complete,committed}))}catch{}}
  }
 };
}

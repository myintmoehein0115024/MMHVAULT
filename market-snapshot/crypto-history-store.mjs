// Offline history storage core. Requires an isolated synchronous atomic SQL adapter.
// Never initialize or bind this to production without a separately approved migration.
const MAX_AGE=30*86400000, INTERVAL=900000, MAX_POINTS=2976;
export const EXPIRY_BATCH_LIMIT=256;
export const HISTORY_SCHEMA=`CREATE TABLE IF NOT EXISTS crypto_history_observations_v1 (
 source TEXT NOT NULL, symbol TEXT NOT NULL, at INTEGER NOT NULL,
 price REAL NOT NULL, fetched_at INTEGER NOT NULL, conflict INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(source,symbol,at)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS crypto_history_expiry_v1 ON crypto_history_observations_v1(source,at);`;
export function createHistoryStore({transaction,allowedSymbols,policy={},clock=Date.now}={}){
 const symbols=new Set(allowedSymbols instanceof Set?allowedSymbols:[]);
 const source=policy.source,maxAge=policy.maxRetentionMs;
 const validSymbol=s=>typeof s==='string'&&/^[A-Z0-9]{2,20}USDT$/.test(s)&&s!=='USDTUSDT'&&symbols.has(s);
 const enabled=policy.retentionAllowed===true&&policy.publicationAllowed===true&&typeof source==='string'&&source.trim().length>0&&source.length<=100&&Number.isSafeInteger(maxAge)&&maxAge>0&&maxAge<=MAX_AGE&&symbols.size>0&&symbols.size<=100&&[...symbols].every(validSymbol)&&typeof transaction==='function';
 const validNow=now=>Number.isSafeInteger(now)&&now>=maxAge;
 // Bound logical deletion size. A remaining backlog blocks new history writes.
 const prune=(tx,now)=>{
  const cutoff=now-maxAge;
  tx.run('DELETE FROM crypto_history_observations_v1 WHERE (source,symbol,at) IN (SELECT source,symbol,at FROM crypto_history_observations_v1 INDEXED BY crypto_history_expiry_v1 WHERE source=? AND at<? ORDER BY at LIMIT ?)',source,cutoff,EXPIRY_BATCH_LIMIT);
  const remaining=tx.all('SELECT 1 AS pending FROM crypto_history_observations_v1 INDEXED BY crypto_history_expiry_v1 WHERE source=? AND at<? LIMIT 1',source,cutoff);
  if(!Array.isArray(remaining)||remaining.length>1||(remaining.length===1&&remaining[0]?.pending!==1))throw Error('invalid expiry check');
  return remaining.length===0;
 };
 return Object.freeze({
  async append(snapshot){
   if(!enabled)return false;
   const now=clock();
   if(!validNow(now)||!snapshot||snapshot.version!==1||snapshot.source!==source||!Number.isSafeInteger(snapshot.asOf)||!Number.isSafeInteger(snapshot.fetchedAt)||snapshot.asOf<0||snapshot.asOf>snapshot.fetchedAt||snapshot.fetchedAt>now||now-snapshot.fetchedAt>INTERVAL||!Array.isArray(snapshot.quotes)||snapshot.quotes.length<1||snapshot.quotes.length>symbols.size)return false;
   const seen=new Set();
   for(const q of snapshot.quotes){
    if(!q||!validSymbol(q.symbol)||seen.has(q.symbol)||q.unit!=='USDT'||typeof q.price!=='number'||!Number.isFinite(q.price)||q.price<=0||q.price>=1e15||!Number.isSafeInteger(q.at)||q.at<now-maxAge||q.at>snapshot.asOf||snapshot.fetchedAt-q.at>INTERVAL)return false;
    seen.add(q.symbol);
   }
   if(Math.max(...snapshot.quotes.map(q=>q.at))!==snapshot.asOf)return false;
   return transaction(tx=>{
    if(!prune(tx,now))return false;
    for(const q of snapshot.quotes){
     // Conflicting observations remain excluded until they expire; never silently overwrite a price.
     tx.run('INSERT INTO crypto_history_observations_v1(source,symbol,at,price,fetched_at) VALUES(?,?,?,?,?) ON CONFLICT(source,symbol,at) DO UPDATE SET conflict=1 WHERE price<>excluded.price',source,q.symbol,q.at,q.price,snapshot.fetchedAt);
     tx.run('DELETE FROM crypto_history_observations_v1 WHERE source=? AND symbol=? AND at IN (SELECT at FROM crypto_history_observations_v1 WHERE source=? AND symbol=? ORDER BY at DESC LIMIT -1 OFFSET ?)',source,q.symbol,source,q.symbol,MAX_POINTS);
    }
    return true;
   });
  },
  async pruneExpired(){
   const now=clock();if(!enabled||!validNow(now))return false;
   return transaction(tx=>prune(tx,now));
  },
  async readSnapshots({source:requested,symbol,start,end,limit}={}){
   const now=clock();
   if(!enabled||!validNow(now)||requested!==source||!validSymbol(symbol)||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end>now||start>end||end-start>maxAge||end<now-maxAge||!Number.isSafeInteger(limit)||limit<1||limit>MAX_POINTS)return null;
   return transaction(tx=>tx.all('SELECT at,price,fetched_at FROM crypto_history_observations_v1 WHERE source=? AND symbol=? AND conflict=0 AND at>=? AND at<=? AND fetched_at<=? ORDER BY at ASC LIMIT ?',source,symbol,Math.max(start,now-maxAge),end,end,limit).map(q=>({version:1,source,asOf:q.at,fetchedAt:q.fetched_at,quotes:[{symbol,unit:'USDT',price:q.price,at:q.at}]})));
  }
 });
}

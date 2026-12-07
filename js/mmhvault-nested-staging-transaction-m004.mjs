/* Server-only transaction runner candidate. checkout must pin TLS, project and dedicated role; release(true) must destroy the connection. No credentials or driver included. */
export function createM004TransactionRunner({enabled=false,checkout,expectedRole="m004_staging_runtime",expectedProject,runtimeProject}={}){
 if(!enabled)return async()=>{throw Error("closed")};
 if(typeof checkout!=="function"||expectedRole!=="m004_staging_runtime"||typeof expectedProject!=="string"||!/^[a-z0-9]{20}$/.test(expectedProject)||runtimeProject!==expectedProject)throw Error("Staging transaction configuration required");
 return async fn=>{
  if(typeof fn!=="function")throw Error("Callback required");
  const client=await checkout();
  let begun=false,committing=false,discard=false,open=false,busy=false;
  try{
   await client.query("BEGIN");begun=true;
   await client.query("SET LOCAL statement_timeout = '5000ms'");
   await client.query("SET LOCAL lock_timeout = '2000ms'");
   await client.query("SET LOCAL idle_in_transaction_session_timeout = '5000ms'");
   const r=await client.query("SELECT current_user AS role, session_user AS login");
   if(r?.rows?.length!==1||r.rows[0].role!==expectedRole||r.rows[0].login!==expectedRole)throw Error("Unexpected runtime identity");
   open=true;
   const scoped=Object.freeze({query:async(sql,args)=>{
    if(!open||busy||typeof sql!=="string")throw Error("Invalid transaction use");
    busy=true;try{return await client.query(sql,args)}finally{busy=false}
   }});
   let result;
   try{result=await fn(scoped)}finally{open=false}
   if(busy)throw Error("Outstanding query");
   committing=true;await client.query("COMMIT");begun=false;committing=false;
   return result;
  }catch(e){
   open=false;
   if(committing||busy)discard=true;
   if(begun&&!busy&&!committing){try{await client.query("ROLLBACK")}catch{discard=true}}
   else if(begun)discard=true;
   throw e;
  }finally{open=false;await client.release(discard)}
 };
}

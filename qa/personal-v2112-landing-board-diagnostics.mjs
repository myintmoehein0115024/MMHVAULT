// Fixed diagnostic labels only. Never return or log raw exceptions, SQL, credentials or hostnames.
const stages=new Set(["config","pool","connect","warmup","identity","begin","query","commit","rollback","release","contention","cleanup","verify","entry"]);
const kinds=new Set(["ok","failed","timeout","tls","auth","dns","network","permission","lock","invalid","unknown"]);
export function diagnosticKind(e){
 const code=typeof e?.code==="string"?e.code:"";
 if(["CERT_HAS_EXPIRED","CERT_NOT_YET_VALID","ERR_TLS_CERT_ALTNAME_INVALID","UNABLE_TO_VERIFY_LEAF_SIGNATURE","UNABLE_TO_GET_ISSUER_CERT","UNABLE_TO_GET_ISSUER_CERT_LOCALLY","DEPTH_ZERO_SELF_SIGNED_CERT","SELF_SIGNED_CERT_IN_CHAIN","ERR_SSL_WRONG_VERSION_NUMBER","ERR_OSSL_PEM_NO_START_LINE","ERR_OSSL_ASN1_WRONG_TAG"].includes(code))return "tls";
 if(["28P01","28000"].includes(code))return "auth";
 if(["ENOTFOUND","EAI_AGAIN"].includes(code))return "dns";
 if(["ETIMEDOUT","ESOCKETTIMEDOUT","57014"].includes(code)||["timeout exceeded when trying to connect","Connection terminated due to connection timeout","Query read timeout"].includes(e?.message))return "timeout";
 if(["ECONNRESET","ECONNREFUSED","EHOSTUNREACH","ENETUNREACH","EPIPE","08001","08006"].includes(code))return "network";
 if(code==="42501")return "permission";
 if(["55P03","40P01"].includes(code))return "lock";
 return "unknown";
}
export function safeDiagnostic(emit,stage,kind){
 if(typeof emit!=="function"||!stages.has(stage)||!kinds.has(kind))return;
 try{emit(Object.freeze({stage,kind}))}catch{}
}
export function runDiagnosticFixture(){
 const events=[];let passed=0;const check=x=>{if(!x)throw Error("Diagnostic fixture failed");passed++};
 for(const [error,kind] of [[{code:"28P01"},"auth"],[{code:"ERR_TLS_CERT_ALTNAME_INVALID"},"tls"],[{code:"ENOTFOUND"},"dns"],[{code:"ETIMEDOUT"},"timeout"],[{message:"timeout exceeded when trying to connect"},"timeout"],[{code:"ECONNREFUSED"},"network"],[{code:"42501"},"permission"],[{code:"55P03"},"lock"],[{code:"PRIVATE_SECRET",message:"PRIVATE_PASSWORD"},"unknown"]]){
  const actual=diagnosticKind(error);check(actual===kind);safeDiagnostic(x=>events.push(x),"connect",actual);
 }
 safeDiagnostic(x=>events.push(x),"PRIVATE_SECRET","failed");safeDiagnostic(x=>events.push(x),"connect","PRIVATE_PASSWORD");
 check(events.length===9&&!JSON.stringify(events).includes("PRIVATE"));
 safeDiagnostic(()=>{throw Error("sink failure")},"entry","ok");check(true);
 return {passed};
}

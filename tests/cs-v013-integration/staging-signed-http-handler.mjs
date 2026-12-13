// Offline candidate assembly: no listening socket, deployed service or configured key.
import {createIntegratedGateway} from './gateway-integrated-handler.mjs';
import {createStagingReplayConnection} from './staging-replay-connection.mjs';
import {createStagingStaffService} from './staging-staff-service.mjs';
export function createStagingSignedHttpHandler({enabled=false,approvedRuntime=false,approvedGateway=false,reviewedIsolation=false,approvedMfa=false,origin,key,Client,readConfig,readReplayConfig,readMfaKey,readProof,cursorKey,rateKey,clock=Date.now,connectionMode='direct',approvedSessionPooler=false}={}){
 const keys=[key,cursorKey,rateKey];
 const ready=(connectionMode==='direct'||(connectionMode==='session_pooler'&&approvedSessionPooler===true))&&enabled===true&&approvedRuntime===true&&approvedGateway===true&&reviewedIsolation===true&&approvedMfa===true&&keys.every(k=>Buffer.isBuffer(k)&&k.length===32)&&!key.equals(cursorKey)&&!key.equals(rateKey)&&!cursorKey.equals(rateKey)&&[Client,readConfig,readReplayConfig,readMfaKey,readProof,clock].every(x=>typeof x==='function');
 const ingress=async req=>req?.transport?.trusted===true?{trusted:true,key:req.transport.ipKey}:{trusted:false};
 const service=ready?createStagingStaffService({enabled:true,approvedRuntime:true,reviewedIsolation:true,approvedMfa:true,Client,readConfig,origin,ingress,readMfaKey,cursorKey:Buffer.from(cursorKey),rateKey:Buffer.from(rateKey),clock,connectionMode,approvedSessionPooler}):undefined;
 const connectReplay=createStagingReplayConnection({enabled:ready,approvedRuntime:ready,Client,readConfig:readReplayConfig,clock,connectionMode,approvedSessionPooler});
 return createIntegratedGateway({enabled:ready,approvedRuntime:ready,approvedGateway:ready,reviewedIsolation:ready,origin,key,connectReplay,readProof,service,clock});
}

// Credential-free TLS diagnostic only. Does not send a PostgreSQL startup packet.
import {connect as openTcp} from 'node:net';
import {connect as openTls} from 'node:tls';
import {X509Certificate} from 'node:crypto';
const HOST='aws-0-ap-northeast-2.pooler.supabase.com';
const CA="-----BEGIN CERTIFICATE-----\nMIIDxDCCAqygAwIBAgIUbLxMod62P2ktCiAkxnKJwtE9VPYwDQYJKoZIhvcNAQEL\nBQAwazELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5l\ndyBDYXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJh\nc2UgUm9vdCAyMDIxIENBMB4XDTIxMDQyODEwNTY1M1oXDTMxMDQyNjEwNTY1M1ow\nazELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5ldyBD\nYXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJhc2Ug\nUm9vdCAyMDIxIENBMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAqQXW\nQyHOB+qR2GJobCq/CBmQ40G0oDmCC3mzVnn8sv4XNeWtE5XcEL0uVih7Jo4Dkx1Q\nDmGHBH1zDfgs2qXiLb6xpw/CKQPypZW1JssOTMIfQppNQ87K75Ya0p25Y3ePS2t2\nGtvHxNjUV6kjOZjEn2yWEcBdpOVCUYBVFBNMB4YBHkNRDa/+S4uywAoaTWnCJLUi\ncvTlHmMw6xSQQn1UfRQHk50DMCEJ7Cy1RxrZJrkXXRP3LqQL2ijJ6F4yMfh+Gyb4\nO4XajoVj/+R4GwywKYrrS8PrSNtwxr5StlQO8zIQUSMiq26wM8mgELFlS/32Uclt\nNaQ1xBRizkzpZct9DwIDAQABo2AwXjALBgNVHQ8EBAMCAQYwHQYDVR0OBBYEFKjX\nuXY32CztkhImng4yJNUtaUYsMB8GA1UdIwQYMBaAFKjXuXY32CztkhImng4yJNUt\naUYsMA8GA1UdEwEB/wQFMAMBAf8wDQYJKoZIhvcNAQELBQADggEBAB8spzNn+4VU\ntVxbdMaX+39Z50sc7uATmus16jmmHjhIHz+l/9GlJ5KqAMOx26mPZgfzG7oneL2b\nVW+WgYUkTT3XEPFWnTp2RJwQao8/tYPXWEJDc0WVQHrpmnWOFKU/d3MqBgBm5y+6\njB81TU/RG2rVerPDWP+1MMcNNy0491CTL5XQZ7JfDJJ9CCmXSdtTl4uUQnSuv/Qx\nCea13BX2ZgJc7Au30vihLhub52De4P/4gonKsNHYdbWjg7OWKwNv/zitGDVDB9Y2\nCMTyZKG3XEu5Ghl1LEnI3QmEKsqaCLv12BnVjbkSeZsMnevJPs1Ye6TjjJwdik5P\no/bKiIz+Fq8=\n-----END CERTIFICATE-----\n";
const FP='80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA';
export async function probePoolerTls({dial=openTcp,upgrade=openTls,checkCa=()=>{const c=new X509Certificate(CA);return c.ca&&c.fingerprint256===FP&&Date.now()>=Date.parse(c.validFrom)&&Date.now()<Date.parse(c.validTo)&&c.verify(c.publicKey)},schedule=setTimeout,cancel=clearTimeout}={}){
 let tcp,secure,timer,stage='tcp';
 try{
 if(checkCa()!==true)return {ok:false,stage:'ca_invalid'};
 return await new Promise(resolve=>{
 let done=false;
 const finish=(ok,s)=>{if(done)return;done=true;resolve({ok,stage:s})};
 timer=schedule(()=>finish(false,stage+'_timeout'),5000);
 try{
 tcp=dial({host:HOST,port:5432,family:4});
 tcp.once('error',()=>finish(false,stage+'_failed'));tcp.once('end',()=>finish(false,stage+'_failed'));
 tcp.once('connect',()=>{if(done)return;stage='ssl_request';
 tcp.once('data',bytes=>{if(done)return;if(bytes.length!==1||bytes[0]!==83){finish(false,'ssl_request_failed');return}
 stage='tls';
 try{secure=upgrade({socket:tcp,servername:HOST,ca:CA,minVersion:'TLSv1.2',rejectUnauthorized:true});
 secure.once('error',()=>finish(false,'tls_failed'));secure.once('end',()=>finish(false,'tls_failed'));
 secure.once('secureConnect',()=>{if(secure.authorized!==true||!['TLSv1.2','TLSv1.3'].includes(secure.getProtocol()))finish(false,'tls_failed');else finish(true,'tls_verified')});
 }catch{finish(false,'tls_failed')}
 });
 try{tcp.write(new Uint8Array([0,0,0,8,4,210,22,47]))}catch{finish(false,'ssl_request_failed')}
 });
 }catch{finish(false,stage+'_failed')}
 });
 }catch{return {ok:false,stage:stage+'_failed'}}
 finally{if(timer!==undefined)cancel(timer);try{secure?.destroy()}catch{}try{tcp?.destroy()}catch{}}
}

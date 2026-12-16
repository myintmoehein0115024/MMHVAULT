// R65 isolated server-side adapter candidate. No HTTP handler or auth bypass.
// Call ONLY after the existing server-side session ownership/MFA checks.
// The reader and manifest are deployment-owned, never browser-supplied.
// No network lookup, logging, persistent cache or raw database response.
'use strict';
const COUNTRY_CODES=new Set('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(' '));
function v4(s){
 const a=s.split('.');
 if(a.length!==4||a.some(x=>!/^(0|[1-9][0-9]{0,2})$/.test(x)||Number(x)>255))return null;
 return a.reduce((n,x)=>(n<<8n)|BigInt(x),0n);
}
function parse(s){
 if(typeof s!=='string'||!s||s.length>45||s!==s.trim())return null;
 if(!s.includes(':')){const n=v4(s);return n===null?null:{family:4,n};}
 let x=s.toLowerCase();
 if(x.includes('.')){const p=x.lastIndexOf(':'),n=v4(x.slice(p+1));if(n===null)return null;x=x.slice(0,p+1)+(n>>16n).toString(16)+':'+(n&65535n).toString(16);}
 if(!/^[0-9a-f:]+$/.test(x))return null;
 const halves=x.split('::');if(halves.length>2)return null;
 const a=halves[0]?halves[0].split(':'):[],b=halves.length===2&&halves[1]?halves[1].split(':'):[];
 const size=a.length+b.length;
 if(halves.length===1?size!==8:size>=8)return null;
 const groups=halves.length===2?[...a,...Array(8-size).fill('0'),...b]:a;
 if(groups.some(g=>!/^[0-9a-f]{1,4}$/.test(g)))return null;
 const n=groups.reduce((acc,g)=>(acc<<16n)|BigInt('0x'+g),0n);
 return n>>32n===65535n?{family:4,n:n&4294967295n}:{family:6,n};
}
const ranges4=['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16','172.16.0.0/12','192.0.0.0/24','192.0.2.0/24','192.88.99.0/24','192.168.0.0/16','198.18.0.0/15','198.51.100.0/24','203.0.113.0/24','224.0.0.0/3'];
const ranges6=['2001::/23','2001:db8::/32','2002::/16','3fff::/20'];
const blocks=[...ranges4,...ranges6].map(s=>{const [ip,p]=s.split('/');return {...parse(ip),prefix:Number(p)};});
function publicAddress(ip){
 const x=parse(ip);if(!x)return false;
 // Conservative: IPv6 outside currently allocated global-unicast space is unavailable.
 if(x.family===6&&(x.n>>125n)!==1n)return false;
 return !blocks.some(b=>{if(b.family!==x.family)return false;const shift=BigInt((x.family===4?32:128)-b.prefix);return x.n>>shift===b.n>>shift;});
}
const unavailable=()=>({country_code:null,country_source:null});
function createResolver({reader,verifiedManifest,now=Date.now}={}){
 // Caller must separately compare the publisher checksum to the exact artifact
 // and validate a reviewed reader. A locally computed digest alone is not approval.
 const valid=()=>{const t=now();return verifiedManifest?.publisherVerified===true&&verifiedManifest?.readerReviewed===true&&verifiedManifest?.source==='db-ip-country-lite'&&Number.isFinite(verifiedManifest?.buildTime)&&Number.isFinite(t)&&t>=verifiedManifest.buildTime&&t-verifiedManifest.buildTime<=62*86400000&&typeof reader?.get==='function';};
 return function resolveAuthorizedSessionRow(row){
  try{
   if(!valid()||!publicAddress(row?.session_ip))return unavailable();
   const result=reader.get(row.session_ip);
   const code=result?.country?.iso_code;
   if(!COUNTRY_CODES.has(code))return unavailable();
   return {country_code:code,country_source:'db-ip-country-lite'};
  }catch{return unavailable();}
 };
}
// Candidate is not imported by any production or staging entrypoint.

function selfTest(){

let total=0;let called=0;const buildTime=100000;const manifest={publisherVerified:true,readerReviewed:true,source:'db-ip-country-lite',buildTime};
const reader={get(){called++;return {country:{iso_code:'TH'},sensitive:'never returned'};}};
function check(x){if(!x)throw Error('check '+total);total++;}
const resolve=createResolver({reader,verifiedManifest:manifest,now:()=>buildTime+1000});
check(resolve({session_ip:'8.8.8.8'}).country_code==='TH');
check(resolve({session_ip:'2001:4860:4860::8888'}).country_code==='TH');
check(resolve({session_ip:'::ffff:8.8.8.8'}).country_code==='TH');
const before=called;
for(const ip of [null,'','8.8.8.8/24','008.8.8.8','300.1.1.1','10.0.0.1','100.64.0.1','127.0.0.1','169.254.1.1','172.16.0.1','192.168.1.1','192.0.2.1','198.18.0.1','198.51.100.1','203.0.113.1','224.0.0.1','255.255.255.255','::1','::','::ffff:192.168.0.1','fc00::1','fe80::1','ff00::1','2001:db8::1','2002::1','3fff::1','2001:::1','fe80::1%eth0'])check(resolve({session_ip:ip}).country_code===null);
check(called===before);
for(const m of [undefined,{...manifest,publisherVerified:false},{...manifest,readerReviewed:false},{...manifest,source:'other'},{...manifest,buildTime:buildTime+2000},{...manifest,buildTime:NaN}])check(createResolver({reader,verifiedManifest:m,now:()=>buildTime+1000})({session_ip:'8.8.8.8'}).country_code===null);
check(createResolver({reader,verifiedManifest:manifest,now:()=>buildTime+63*86400000})({session_ip:'8.8.8.8'}).country_code===null);
check(createResolver({reader:{get(){throw Error('bad db')}},verifiedManifest:manifest,now:()=>buildTime})({session_ip:'8.8.8.8'}).country_code===null);
for(const r of [null,{}, {country:{iso_code:'ZZ'}},{country:{iso_code:'TH<script>'}},{registered_country:{iso_code:'TH'}}])check(createResolver({reader:{get:()=>r},verifiedManifest:manifest,now:()=>buildTime})({session_ip:'8.8.8.8'}).country_code===null);
check(Object.keys(resolve({session_ip:'8.8.8.8'})).sort().join(',')==='country_code,country_source');
return total;

}
console.log('R65 synthetic checks passed: '+selfTest());
export {createResolver};

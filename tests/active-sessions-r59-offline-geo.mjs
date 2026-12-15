// R59 offline country lookup proof of concept. Not loaded by the application.
// Synthetic RFC 5737 / RFC 3849 fixtures only. No network, member data or dependencies.
// The real DB-IP data, licensing attribution, reserved-address policy and resource
// measurements must be approved before integration.
'use strict';
function parseV4(input) {
  const parts=input.split('.');
  if(parts.length!==4||parts.some(p=>!/^(0|[1-9][0-9]{0,2})$/.test(p)||Number(p)>255)) return null;
  return parts.reduce((n,p)=>(n<<8n)|BigInt(p),0n);
}
function parseIp(input) {
  if(typeof input!=='string'||input.length>45||!input||input!==input.trim()) return null;
  if(!input.includes(':')) {const value=parseV4(input);return value===null?null:{family:4,value};}
  let text=input.toLowerCase();
  if(text.includes('.')){
    const end=text.lastIndexOf(':'),v4=parseV4(text.slice(end+1));
    if(v4===null)return null;
    text=text.slice(0,end+1)+(v4>>16n).toString(16)+':'+(v4&65535n).toString(16);
  }
  if(!/^[0-9a-f:]+$/.test(text))return null;
  const halves=text.split('::');
  if(halves.length>2)return null;
  const left=halves[0]?halves[0].split(':'):[];
  const right=halves.length===2&&halves[1]?halves[1].split(':'):[];
  const count=left.length+right.length;
  if((halves.length===1&&count!==8)||(halves.length===2&&count>=8))return null;
  const groups=halves.length===2?[...left,...Array(8-count).fill('0'),...right]:left;
  if(groups.some(x=>!/^[0-9a-f]{1,4}$/.test(x)))return null;
  const value=groups.reduce((n,p)=>(n<<16n)|BigInt('0x'+p),0n);
  // Normalize IPv4-mapped IPv6 so it uses the same IPv4 dataset.
  if((value>>32n)===65535n)return {family:4,value:value&4294967295n};
  return {family:6,value};
}
function buildIndex(records) {
  const index={4:[],6:[]};
  if(!Array.isArray(records))throw Error('Invalid dataset');
  for(const record of records){
    const a=parseIp(record?.start),b=parseIp(record?.end),country=record?.country;
    if(!a||!b||a.family!==b.family||a.value>b.value||typeof country!=='string'||!/^[A-Z]{2}$/.test(country)||country==='ZZ'||country==='XX')
      throw Error('Invalid range');
    index[a.family].push(Object.freeze({start:a.value,end:b.value,country}));
  }
  for(const list of Object.values(index)){
    list.sort((a,b)=>a.start<b.start?-1:a.start>b.start?1:0);
    for(let i=1;i<list.length;i++)if(list[i-1].end>=list[i].start)throw Error('Overlapping ranges');
    Object.freeze(list);
  }
  return Object.freeze(index);
}
function lookup(index,input) {
  const ip=parseIp(input);
  if(!ip)return null;
  const list=index[ip.family];let lo=0,hi=list.length-1;
  while(lo<=hi){
    const mid=lo+Math.floor((hi-lo)/2),r=list[mid];
    if(ip.value<r.start)hi=mid-1;
    else if(ip.value>r.end)lo=mid+1;
    else return r.country;
  }
  return null;
}
// All example addresses below are documentation-only. Country labels are artificial.
const index=buildIndex([
  {start:'2001:db8::10',end:'2001:db8::1f',country:'MM'},
  {start:'192.0.2.0',end:'192.0.2.127',country:'TH'},
  {start:'192.0.2.128',end:'192.0.2.255',country:'SG'}
]);
let passed=0;
function check(actual,expected,label){if(actual!==expected)throw Error(label+': '+String(actual));passed++}
function rejects(records,label){let rejected=false;try{buildIndex(records)}catch{rejected=true}check(rejected,true,label)}
check(lookup(index,'192.0.2.0'),'TH','first IPv4');
check(lookup(index,'192.0.2.127'),'TH','last range A');
check(lookup(index,'192.0.2.128'),'SG','first range B');
check(lookup(index,'192.0.2.255'),'SG','last IPv4');
check(lookup(index,'198.51.100.1'),null,'unmatched IPv4');
check(lookup(index,'2001:db8::10'),'MM','compressed IPv6');
check(lookup(index,'2001:0DB8:0:0:0:0:0:001f'),'MM','expanded IPv6');
check(lookup(index,'2001:db8::20'),null,'unmatched IPv6');
check(lookup(index,'::ffff:192.0.2.1'),'TH','mapped IPv4');
check(lookup(index,'::ffff:c000:0201'),'TH','mapped IPv4 hex');
for(const invalid of ['','192.0.2.999','192.00.2.1','192.0.2.1/24','2001:::1','2001:db8::1::2','2001:db8::gg','fe80::1%eth0',' 192.0.2.1','1:2:3:4:5:6:7:8:9','1:2:3:4:5:6:7:','192.0.2.1:443'])check(lookup(index,invalid),null,'invalid address '+invalid);
rejects([{start:'192.0.2.1',end:'192.0.2.0',country:'TH'}],'reversed range');
rejects([{start:'192.0.2.0',end:'2001:db8::1',country:'TH'}],'mixed family');
rejects([{start:'192.0.2.0',end:'192.0.2.10',country:'TH'},{start:'192.0.2.10',end:'192.0.2.20',country:'SG'}],'overlap');
rejects([{start:'192.0.2.0',end:'192.0.2.1',country:'ZZ'}],'unknown country');
check(lookup(buildIndex([]),'192.0.2.1'),null,'empty dataset');
console.log('R59 offline synthetic lookup checks passed: '+passed);

/* Isolated M004 visual report candidate. No auto download, print, storage,
 * network or production imports. Only verified synthetic report previews. */
import {createNestedReportPreview} from './mmhvault-nested-report-preview-m004.mjs';
import {reportLogo} from './mmhvault-cashflow-v2-report-format.mjs';
import {pdf,zip} from './mmhvault-cashflow-v2-report.mjs';
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const fail=m=>{throw Error(m)};
export function createNestedVisualReport({enabled=false,scope,read,win}={}){
 if(enabled!==true)return Object.freeze({enabled:false,encode:async()=>null,dispose(){}});
 if(!win?.document||typeof win.Image!=='function'||typeof win.atob!=='function')fail('Explicit isolated canvas host required');
 const preview=createNestedReportPreview({enabled:true,scope,read});
 let disposed=false,busy=false;
 async function encode(format,filter={}){
  if(disposed||busy||!['pdf','image'].includes(format))return null;
  busy=true;
  try{
   const request=JSON.parse(JSON.stringify(filter)),s=scope(),model=preview.prepare(request);
   if(!model||typeof Intl.Segmenter!=='function')return null;
   const owner=s.owner,epoch=s.epoch,stable=()=>!disposed&&scope()?.owner===owner&&scope()?.epoch===epoch&&equal(preview.prepare(request),model);
   if(!stable())return null;
   const logo=new win.Image();logo.src=reportLogo;await logo.decode();
   if(!stable())return null;
   const summary=model.sections.find(x=>x.key==='reportSummary'),records=model.sections.find(x=>x.key==='records'),bounds=model.sections.find(x=>x.key==='reportScope');
   if(!summary||!records||!bounds||records.rows.length>2000)return null;
   const pages=[],left=64,right=1126,bottom=1580,lineHeight=32;
   let canvas,ctx,y,pageNo=0;
   const segmenter=new Intl.Segmenter(undefined,{granularity:'grapheme'});
   const money=n=>new Intl.NumberFormat('en',{maximumFractionDigits:2,minimumFractionDigits:2}).format(n)+' '+model.scope.currency;
   function start(){
    if(++pageNo>100)fail('Report exceeds 100 pages');
    canvas=win.document.createElement('canvas');canvas.width=1190;canvas.height=1684;
    ctx=canvas.getContext('2d',{alpha:false});if(!ctx)fail('Canvas unavailable');
    ctx.fillStyle='#fff';ctx.fillRect(0,0,1190,1684);ctx.fillStyle='#1c2531';ctx.fillRect(0,0,1190,120);
    ctx.drawImage(logo,64,26,64,64);ctx.fillStyle='#edf0f6';ctx.font='bold 30px sans-serif';ctx.fillText('MMHVAULT · Report preview',150,57);
    ctx.font='20px sans-serif';ctx.fillText(model.scope.start+' – '+model.scope.end+' · '+model.scope.currency,150,88);
    ctx.fillStyle='#49576b';ctx.font='20px sans-serif';ctx.fillText('Synthetic only · Page '+pageNo,left,1640);y=150;
   }
   function finish(){
    const mime=format==='pdf'?'image/jpeg':'image/png',uri=canvas.toDataURL(mime,.93);
    if(typeof uri!=='string'||!uri.startsWith('data:'+mime+';base64,'))fail('Canvas encoding unavailable');
    const data=Uint8Array.from(win.atob(uri.split(',')[1]),c=>c.charCodeAt(0));
    if(format==='pdf'?(data[0]!==255||data[1]!==216):!(data[0]===137&&data[1]===80&&data[2]===78&&data[3]===71))fail('Invalid canvas signature');
    pages.push({bytes:data,width:canvas.width,height:canvas.height});
    canvas.width=0;canvas.height=0;
   }
   function newline(continuation){
    finish();start();
    if(continuation){ctx.font='bold 22px sans-serif';ctx.fillStyle='#365fae';ctx.fillText('Historical category path · continued',left,y+24);y+=lineHeight}
   }
   function text(value,{bold=false,continuation=false}={}){
    const font=(bold?'bold ':'')+'23px sans-serif';ctx.font=font;
    const wrapped=[];let line='';
    for(const part of segmenter.segment(String(value??'—'))){
     const ch=part.segment;
     if(line&&ctx.measureText(line+ch).width>right-left){wrapped.push(line);line=ch}else line+=ch;
     if(ctx.measureText(line).width>right-left)fail('Grapheme exceeds printable width');
    }
    if(line||!wrapped.length)wrapped.push(line);
    for(const item of wrapped){if(y+lineHeight>bottom)newline(continuation);ctx.font=font;ctx.fillStyle=bold?'#365fae':'#202a3a';ctx.fillText(item,left,y+24);y+=lineHeight}
   }
   start();text('Report scope',{bold:true});
   // Visual output uses human-readable scope; exact IDs remain in CSV/XLSX.
   for(const row of bounds.rows.filter(x=>!['Stable root','Stable path'].includes(x[0])))text(row[0]+': '+row[1]);
   text('Filtered totals',{bold:true});for(const row of summary.rows)text(row[0]+': '+money(row[1]));
   text('Historical category paths',{bold:true});
   if(!records.rows.length)text('No matching records.');
   for(const row of records.rows){
    if(y+lineHeight*3>bottom)newline(false);
    text(row[0]+' · '+row[1]+' · '+money(row[6]),{bold:true});
    text(row[2],{continuation:true});
    text('Account: '+row[3]+' · Original: '+row[5]+' '+row[4]+' · '+row[8],{continuation:true});y+=10;
   }
   finish();if(!stable())return null;
   const data=format==='pdf'?pdf(pages.map(p=>({jpeg:p.bytes,width:p.width,height:p.height}))):pages.length===1?pages[0].bytes:zip(pages.map((p,i)=>['page-'+(i+1)+'.png',p.bytes]));
   if(!stable())return null;
   return {format:format==='pdf'?'pdf':pages.length===1?'png':'zip',pageCount:pages.length,bytes:data};
  }catch{return null}finally{busy=false}
 }
 return Object.freeze({enabled:true,encode,dispose(){disposed=true;preview.dispose()}});
}

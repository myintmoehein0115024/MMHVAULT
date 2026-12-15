// R22 image normalization candidate. Only a reviewed, pinned decoder may be injected.
const MAX=3145728, PIXELS=12000000, EDGE=4096;
const types={'image/jpeg':'jpeg','image/png':'png','image/webp':'webp'};
const invalid=()=>Object.assign(new Error('invalid_image'),{code:'invalid_image'});
function signature(b,fmt){
 if(fmt==='jpeg')return b.length>=4&&b[0]===255&&b[1]===216&&b[2]===255;
 if(fmt==='png')return b.length>=8&&[137,80,78,71,13,10,26,10].every((x,i)=>b[i]===x);
 return b.length>=12&&Buffer.from(b.subarray(0,4)).toString('ascii')==='RIFF'&&Buffer.from(b.subarray(8,12)).toString('ascii')==='WEBP';
}
export function createPhotoNormalizer({enabled=false,sharp}={}){
 return async f=>{
  if(enabled!==true||typeof sharp!=='function')throw invalid();
  try{
   const format=Object.hasOwn(types,f?.type)?types[f.type]:null,b=f?.bytes;
   if(!format||!(b instanceof Uint8Array)||!b.length||b.length>MAX||!signature(b,format))throw invalid();
   const input=Buffer.from(b),options={failOn:'warning',limitInputPixels:PIXELS,animated:false,sequentialRead:true};
   const m=await sharp(input,options).timeout({seconds:5}).metadata();
   if(m.format!==format||!Number.isInteger(m.width)||!Number.isInteger(m.height)||m.width<1||m.height<1||m.width>EDGE||m.height>EDGE||m.width*m.height>PIXELS||(m.pages??1)!==1||m.pageHeight&&m.pageHeight!==m.height||m.delay?.length>1)throw invalid();
   const out=await sharp(input,options).timeout({seconds:5}).rotate().resize({width:2048,height:2048,fit:'inside',withoutEnlargement:true}).webp({quality:82,effort:3}).toBuffer();
   if(!(out instanceof Uint8Array)||out.length<1||out.length>MAX||!signature(out,'webp'))throw invalid();
   return {type:'image/webp',bytes:out};
  }catch{throw invalid()}
 };
}

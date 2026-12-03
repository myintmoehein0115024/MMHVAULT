// TEST/PREVIEW artifact only. No public file, scheduler, repository write or Gold API.
import {probeEcbOnce} from './public-market-v2112-ecb-only.mjs';
import {exportStaticFx,parseStaticFx} from './public-market-v2112-static-fx.mjs';
import {pathToFileURL} from 'node:url';
import {join,resolve} from 'node:path';
import {writeFile} from 'node:fs/promises';
export const ARTIFACT_NAME='mmhvault-ecb-reference-review.json';
export async function generateReviewArtifact({fetcher,clock=Date.now,previous=null}={}){
 let artifact=null;
 const metadata=await probeEcbOnce({fetcher,clock,onVerified:({xml,now,snapshot})=>{
  const result=exportStaticFx(xml,now,previous),verified=parseStaticFx(result.text,now);
  if(!verified||JSON.stringify(verified.fx)!==JSON.stringify(snapshot.fx)||verified.gold!==null)throw Error('artifact mismatch');
  artifact={text:result.text,changed:result.changed,sourceDate:verified.fx.date};
 }});
 if(!artifact||metadata.sourceDate!==artifact.sourceDate)throw Error('missing verified artifact');
 return {...artifact,metadata};
}
export async function saveReviewArtifact({fetcher,clock=Date.now,previous=null,writer}={}){
 if(typeof writer!=='function')throw TypeError('explicit isolated writer required');
 const result=await generateReviewArtifact({fetcher,clock,previous});
 await writer(ARTIFACT_NAME,result.text);
 return result.metadata;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const temp=process.env.RUNNER_TEMP;
 if(process.argv.length!==3||process.argv[2]!=='--approved-review-artifact'||process.env.GITHUB_ACTIONS!=='true'||!temp||!process.env.GITHUB_WORKSPACE||resolve(temp)===resolve(process.env.GITHUB_WORKSPACE)||resolve(temp).startsWith(resolve(process.env.GITHUB_WORKSPACE)+'/'))throw Error('approved isolated runner only');
 try{
  const metadata=await saveReviewArtifact({fetcher:fetch,writer:(name,text)=>writeFile(join(temp,name),text,{flag:'wx',mode:0o600})});
  console.log('ECB_REVIEW_ARTIFACT',JSON.stringify(metadata));
 }catch(e){console.error('ECB_REVIEW_ARTIFACT_FAILED',e.name);process.exitCode=1}
}

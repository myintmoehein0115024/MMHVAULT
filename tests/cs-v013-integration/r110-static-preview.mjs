// Static only: no repeated R102 network tests. Prior result copied verbatim.
if(process.env.CONTEXT!=='branch-deploy'||process.env.BRANCH!=='guest-support-r94-browser-preview'||process.env.SITE_ID!=='8008d8b7-28a9-4047-8823-60aaaacb90f3')throw Error('R110 scope denied');
console.log('R110 static preview branch only; no external QA or API calls at build time');

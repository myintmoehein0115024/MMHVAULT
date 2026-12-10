// Offline candidate: requires existing Playwright and browser binaries. No installation or hosting.
import { chromium, webkit } from "playwright";
import { readFile } from "node:fs/promises";
const html=await readFile(new URL("../previews/customer-service-v01017-review-admission-admin.html",import.meta.url),"utf8");
const engines={chromium,webkit};
const name=process.argv[2]||"chromium";
if(!Object.hasOwn(engines,name))throw Error("Use chromium or webkit");
const browser=await engines[name].launch({headless:true});
let checks=0;
const assert=(ok,label)=>{if(!ok)throw Error("FAIL: "+label);checks++;console.log("PASS: "+label)};
try{
 for(const profile of [{width:1280,height:900,colorScheme:"light"},{width:390,height:844,colorScheme:"dark"}]){
  const context=await browser.newContext({viewport:{width:profile.width,height:profile.height},colorScheme:profile.colorScheme});
  const page=await context.newPage(),errors=[],external=[];
  await page.route("**/*",route=>{external.push(route.request().url());return route.abort()});
  page.on("pageerror",e=>errors.push(e.message));
  await page.setContent(html);
  const el=id=>page.locator("#"+id),click=id=>el(id).click(),signIn=role=>el("role").selectOption(role),confirm=()=>el("confirm").check();
  const wait=async state=>{await page.waitForFunction(s=>document.getElementById("operationState").textContent===s,state)};
  assert(await el("workspace").isHidden(),"signed-out workspace hidden");
  await signIn("author");await wait("Ready");await click("newArticle");await el("articleId").fill("browser-demo");
  for(const k of ["en","zh","my"]){await el("title-"+k).fill("QA "+k);await el("answer-"+k).fill("First "+k)}
  await confirm();await el("transportMode").selectOption("drop-after");await click("save");await wait("Unknown");
  assert(await el("save").isDisabled(),"uncertain save locked");
  await click("signout");assert(await el("workspace").isHidden()&&await el("answer-en").inputValue()==="","signout clears input");
  await signIn("other");await wait("Ready");assert(await el("recoveryControls").isHidden(),"other actor does not recover");
  await click("signout");await signIn("author");await wait("Unknown");
  assert(await el("recoverReceipt").isDisabled(),"relogin retains only status reference");
  await click("checkStatus");await wait("Saved");
  await el("items").getByRole("button",{name:"browser-demo · draft",exact:true}).click();
  assert(await el("answer-en").inputValue()==="First en","committed draft reload");
  await click("compete");await el("answer-en").fill("Stale edit");await confirm();await click("save");await wait("Blocked");
  assert(await el("reloadConflict").isDisabled(),"conflict reload requires consent");
  assert(await el("answer-en").inputValue()==="Stale edit","conflict retains unsaved text");
  await el("confirmReload").check();await click("reloadConflict");await wait("Ready");
  assert(await el("answer-en").inputValue()==="Competing saved revision","explicit reload loads latest revision");
  assert(await el("save").isDisabled(),"new confirmation required");
  await el("answer-en").fill("Not committed");await confirm();await el("transportMode").selectOption("drop-before");await click("save");await wait("Unknown");
  await click("signout");await signIn("author");await wait("Unknown");await click("checkStatus");await wait("Unknown");
  assert(await el("newArticle").isDisabled(),"unknown after relogin remains locked");
  await el("confirmClose").check();await click("closeOperation");await wait("Closed");
  assert(await el("newArticle").isEnabled(),"confirmed close unlocks");
  await el("items").getByRole("button",{name:"browser-demo · draft",exact:true}).click();
  await el("answer-en").fill("Registration not delivered");await confirm();await el("registrationMode").selectOption("drop-before");await click("save");await wait("Unknown");
  assert(await el("save").isDisabled(),"missing registration locks save");
  await click("checkStatus");await wait("Unknown");await el("confirmClose").check();await click("closeOperation");await wait("Closed");
  assert(await el("answer-en").inputValue()==="Competing saved revision","unregistered operation does not mutate");
  await el("answer-en").fill("Registered but not executed");await confirm();await el("registrationMode").selectOption("drop-after");await click("save");await wait("Unknown");
  await click("checkStatus");await page.waitForFunction(()=>document.getElementById("operationNote").textContent.includes("pending"));
  assert(await el("newArticle").isDisabled(),"registered unresolved operation blocks new write");
  await click("signout");await signIn("author2");await wait("Unknown");
  assert(await el("recoverReceipt").isDisabled(),"second demo session has ID only");
  await el("confirmClose").check();await click("closeOperation");await wait("Closed");
  assert(await el("newArticle").isEnabled(),"second demo session closes admission");
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"no horizontal page overflow");
  assert(errors.length===0,"no browser page errors");
  assert(external.length===0,"no external network requests");
  await context.close();
 }
 console.log(JSON.stringify({engine:name,checks}));
}finally{await browser.close()}

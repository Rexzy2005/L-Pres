const test = require("node:test");
const assert = require("node:assert/strict");
const {chromium} = require("playwright");

const base = "http://127.0.0.1:3000";
const accounts = [
 {id:"farmer",role:"livestock-farmer",fullName:"Dara Musa",farmName:"Rukuba Farm",lga:"Bassa",species:["Cattle","Goats"]},
 {id:"health",role:"lpres-admin",domainRole:"health",fullName:"Animal Health Desk",organization:"L-PRES Plateau",lga:"Bassa"},
 {id:"partner",role:"market-partner",fullName:"Musa Yakubu",organization:"Plateau Produce Cooperative",lga:"Bassa"},
].map(x=>({phone:"08000000000",salt:"",verifier:"",species:[],onboardingComplete:true,active:true,...x}));
async function setAccount(page,id) {
 await page.evaluate(({accounts,id})=>{
   localStorage.setItem("lpres.ilms.accounts.v1",JSON.stringify({accounts,invites:[]}));
   sessionStorage.setItem("lpres.ilms.session.v1",id);
 },{accounts,id});
}
function noOverflow(page){return page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)}

test("guest lands on sign-in and can register without institutional privileges", {timeout:45000}, async ()=>{
 const browser=await chromium.launch();
 try{
  const page=await browser.newPage({viewport:{width:360,height:780}});
  await page.goto(base,{waitUntil:"domcontentloaded"});
  await page.locator("[data-ilms-brand]").first().getByText("Integrated Livestock Management System",{exact:true}).waitFor();
  assert.equal(await noOverflow(page),true);
  assert.equal(await page.locator('a[href="/ilms"]').count(),0);
  await page.goto(base+"/workspace/health",{waitUntil:"domcontentloaded"});
  await page.waitForURL("**/login");
  await page.goto(base+"/register",{waitUntil:"domcontentloaded"});
  await page.getByText("I rear livestock",{exact:true}).waitFor();
  assert.equal(await page.getByText("Administrator",{exact:true}).count(),0);
  await page.getByRole("radio",{name:/I rear livestock/}).check();
  await page.getByLabel("Full name").fill("Registry Test Farmer");
  await page.getByLabel("Phone number").fill("08012345678");
  await page.getByLabel(/Password/).fill("fictional-review-password");
  await page.getByRole("checkbox",{name:"I have read the privacy notice."}).check();
  await page.getByRole("button",{name:"Continue",exact:true}).click();
  await page.waitForURL("**/onboarding");
  await page.reload({waitUntil:"domcontentloaded"});
  await page.getByRole("heading",{name:"Set up your farm"}).waitFor();
  await page.getByLabel("Farm name").fill("Review Farm");
  await page.getByLabel("Local government area").selectOption("Bassa");
  await page.getByLabel("Community").fill("Rukuba");
  await page.getByRole("checkbox",{name:"Cattle",exact:true}).check();
  await page.getByRole("button",{name:"Go to workspace"}).click();
  await page.getByRole("heading",{name:"Welcome, Registry"}).waitFor();
  assert.equal(await noOverflow(page),true);
 }finally{await browser.close()}
});
test("farmer report persists and reaches only an authorized health workspace", {timeout:50000}, async ()=>{
 const browser=await chromium.launch();
 try{
  const page=await browser.newPage({viewport:{width:360,height:780}});
  await page.goto(base+"/login",{waitUntil:"domcontentloaded"});
  await setAccount(page,"farmer");
  await page.goto(base+"/workspace/health",{waitUntil:"domcontentloaded"});
  await page.getByRole("heading",{name:"Animal health",exact:true}).waitFor();
  assert.equal(await noOverflow(page),true);
  await page.getByLabel("Animal or group").selectOption("cow");
  await page.getByLabel("Observed symptoms").fill("Reduced appetite this morning");
  await page.getByLabel("Number affected").fill("1");
  await page.getByRole("button",{name:"Submit health report"}).click();
  await page.getByText("Reduced appetite this morning",{exact:true}).waitFor();
  await page.reload({waitUntil:"domcontentloaded"});
  await page.getByText("Reduced appetite this morning",{exact:true}).waitFor();
  await setAccount(page,"partner");
  await page.reload({waitUntil:"domcontentloaded"});
  await page.getByRole("heading",{name:"Page unavailable"}).waitFor();
  assert.equal(await page.getByText("Reduced appetite this morning",{exact:true}).count(),0);
  await setAccount(page,"health");
  await page.setViewportSize({width:1280,height:900});
  await page.reload({waitUntil:"domcontentloaded"});
  await page.getByText("Reduced appetite this morning",{exact:true}).waitFor();
  await page.getByRole("button",{name:"Start review"}).click();
  await page.getByText("In review",{exact:true}).waitFor();
  assert.equal(await noOverflow(page),true);
 }finally{await browser.close()}
});

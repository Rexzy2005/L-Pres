const assert=require("node:assert/strict");
const {test}=require("node:test");
const {chromium}=require("playwright");
const site="http://127.0.0.1:3011",password="isolated-ci-only-password";
const click=(page,title)=>page.getByRole("button",{name:title,exact:true}).click();
const fill=(page,label,value)=>page.getByLabel(label,{exact:true}).fill(value);
const visible=locator=>locator.waitFor({state:"visible",timeout:12000});
async function select(page,field,value){
  await page.getByRole("combobox",{name:field,exact:true}).click();
  const option=typeof value==="string"?page.getByRole("option",{name:value,exact:true}):page.getByRole("option",{name:value});
  await option.click();
}
async function api(page,path,method="GET",data){
  return page.evaluate(async envelope=>{
    const r=await fetch("/api/ilms-live",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(envelope)});
    return {status:r.status,body:r.status===204?null:await r.json()};
  },{path,method,data});
}
async function signIn(page,phone){
  await page.goto(site+"/login");
  await fill(page,"Phone number",phone);await fill(page,"Password",password);
  await click(page,"Sign in");await page.waitForURL("**/workspace");
}
async function register(page,phone,crop=false){
  await page.goto(site+"/register");await page.getByRole("radio",{name:crop?/I grow crops/:/I rear livestock/}).check();
  await fill(page,"Full name",crop?"Preview Crop User":"Preview Livestock User");
  await fill(page,"Phone number",phone);await fill(page,"Password (at least 8 characters)",password);
  await page.getByRole("checkbox",{name:"I have read the privacy notice."}).check();
  await click(page,"Continue");await page.waitForURL("**/onboarding");
  if(!crop) await fill(page,"Farm name","Pilot CI holding");
  await select(page,"Local government area","Jos South");
  await fill(page,"Community","CI community");
  if(!crop)await page.getByRole("checkbox",{name:"Cattle",exact:true}).check();
  await click(page,"Go to workspace");await page.waitForURL("**/workspace");
}

test("live workspace preserves records across browser contexts without reading simulated storage",async()=>{
  const browser=await chromium.launch();try{
    const context=await browser.newContext({viewport:{width:390,height:850}});
    // A poisoned review-store proves this mode never reads or falls back to it.
    await context.addInitScript(()=>{localStorage.setItem("lpres.ilms.workspace.v1","INVALID_REVIEW_ONLY");localStorage.setItem("lpres.ilms.accounts.v1","INVALID_REVIEW_ONLY")});
    const farmer=await context.newPage();
    await register(farmer,"08002347181");
    await farmer.goto(site+"/workspace/livestock");
    const farmForm=farmer.getByRole("button",{name:"Register farm",exact:true});
    await visible(farmForm);
    await fill(farmer,"Farm name","Pilot CI holding");
    await fill(farmer,"Community","CI community");
    await farmer.getByRole("checkbox",{name:"Cattle",exact:true}).check();
    await farmForm.click();
    await click(farmer,"Register livestock");
    await fill(farmer,"Name","Persistent CI cow");await select(farmer,"Species","Cattle");
    await fill(farmer,"Identifier (optional)","CI-EAR-TAG-FULL");await click(farmer,"Register livestock");
    await visible(farmer.getByText("Persistent CI cow",{exact:true}));
    await farmer.goto(site+"/workspace/records");
    await select(farmer,"Activity","Weight observation");
    await select(farmer,"Animal or group",/Persistent CI cow/);
    await fill(farmer,"Weight (kg)","231.5");await fill(farmer,"Notes","Saved through the real ILMS workspace");
    await click(farmer,"Save farm record");
    await visible(farmer.getByText("Saved through the real ILMS workspace",{exact:true}));
    assert(await farmer.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"mobile workspace should not overflow");
    assert(!await farmer.evaluate(()=>document.cookie.includes("lpres_session")));
    const cookieData=(await context.cookies()).filter(x=>x.name.startsWith("lpres_session_")).map(({name,path,httpOnly,sameSite})=>({name,path,httpOnly,sameSite}));
    assert.equal(cookieData.length,2,JSON.stringify(cookieData));
    assert(cookieData.every(c=>c.httpOnly&&c.path==="/api/ilms-live"&&c.sameSite==="Strict"));
    const second=await browser.newContext();
    const newBrowser=await second.newPage();
    await signIn(newBrowser,"08002347181");
    await newBrowser.goto(site+"/workspace/records");
    await visible(newBrowser.getByText("Saved through the real ILMS workspace",{exact:true}));
    await newBrowser.goto(site+"/dashboard");await newBrowser.waitForURL("**/workspace");
    const farms=await api(farmer,"/farms");assert.equal(farms.status,200);assert.equal(farms.body.length,1);
    const foreignId=farms.body[0].id;
    const crop=await (await browser.newContext()).newPage();
    await register(crop,"08002347182",true);
    await crop.goto(site+"/workspace/exchange");
    await visible(crop.getByRole("heading",{name:"Resource exchange",exact:true,level:1}));
    const listing=await api(crop,"/trade/listings","POST",{
      title:"Isolated CI feed",resource:"feed",category:"Groundnut haulms",unit:"kg",district:"Jos South",
      location:"Authorized CI handoff",condition:"Stored dry",quantity:"35",catalogue_visible:true
    });
    assert.equal(listing.status,201,JSON.stringify(listing.body));
    const published=await api(crop,`/trade/listings/${listing.body.id}/status`,"POST",{status:"active"});
    assert.equal(published.status,200,JSON.stringify(published.body));
    await farmer.goto(site+"/workspace/exchange");
    await visible(farmer.getByText("Isolated CI feed",{exact:true}));
    const guest=await (await browser.newContext({viewport:{width:390,height:844}})).newPage();
    await guest.goto(site);
    await guest.getByRole("navigation",{name:"Main navigation"}).getByRole("link",{name:"Marketplace",exact:true}).click();
    await guest.waitForURL("**/marketplace");
    await visible(guest.getByRole("link",{name:"Isolated CI feed",exact:true}));
    assert(await guest.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"mobile marketplace should not overflow");
    assert.equal(await guest.getByText("Authorized CI handoff").count(),0);
    await guest.getByRole("button",{name:"Request Isolated CI feed",exact:true}).click();
    await guest.waitForURL("**/login?marketListing="+listing.body.id);
    const access=guest.getByRole("navigation",{name:"Account access"});
    await access.getByRole("link",{name:"Create account",exact:true}).click();
    await guest.waitForURL("**/register?marketListing="+listing.body.id);
    await visible(guest.getByRole("radio",{name:/I grow crops/}));
    await access.getByRole("link",{name:"Sign in",exact:true}).click();
    await fill(guest,"Phone number","08002347181");
    await fill(guest,"Password",password);
    await click(guest,"Sign in");
    await guest.waitForURL("**/marketplace/"+listing.body.id+"?request=1");
    await guest.getByRole("link",{name:"Review and request",exact:true}).click();
    await guest.waitForURL("**/workspace/exchange?listing="+listing.body.id);
    await visible(guest.getByRole("button",{name:"Request exchange",exact:true}));
    const engagementBefore=await api(guest,"/trade/engagements?listing_id="+listing.body.id);
    assert.equal(engagementBefore.status,200);
    assert.equal(engagementBefore.body.items.length,0,"auth handoff must not create a request");
    const foreign=await api(crop,`/farms/${foreignId}`);
    assert.equal(foreign.status,404);
    const radio=await api(crop,"/tracking/devices/00000000-0000-0000-0000-000000000000/telemetry","POST",{});
    assert.equal(radio.status,404);
    await newBrowser.goto(site+"/workspace/account");
    await newBrowser.getByRole("main").getByRole("button",{name:"Sign out",exact:true}).click();
    await newBrowser.waitForURL("**/login");
    assert.equal((await api(newBrowser,"/auth/me")).status,401);
  }finally{await browser.close();}
});

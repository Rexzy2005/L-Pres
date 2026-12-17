const assert=require("node:assert/strict");
const {test}=require("node:test");
const {chromium}=require("playwright");
const origin="http://127.0.0.1:3011";
const password="local-ci-fixture-not-a-live-secret";
const submit=(page,name)=>page.getByRole("button",{name,exact:true}).click();
const shown=(page,selector)=>selector.waitFor({state:"visible",timeout:15000});

async function signIn(page,phone) {
  await page.goto(origin+"/login");
  await page.getByLabel("Phone number").fill(phone);
  await page.getByLabel("Password",{exact:true}).fill(password);
  await submit(page,"Sign in");
  await shown(page,page.getByRole("region",{name:"Your animals",exact:true}));
}
async function createFarmer(page,phone,fullName,farm){
  await page.goto(origin+"/register");
  await page.getByLabel("Full name").fill(fullName);
  await page.getByLabel("Phone number").fill(phone);
  await page.getByLabel("Password",{exact:true}).fill(password);
  await page.getByRole("checkbox",{name:"I have read the privacy notice."}).check();
  const registration=page.waitForResponse(r=>new URL(r.url()).pathname==="/api/farmer-preview"&&r.request().method()==="POST"&&r.request().postDataJSON().action==="register");
  await submit(page,"Create account");
  const registrationResponse=await registration;
  assert.equal(registrationResponse.status(),200);
  const sessionCookies=(await registrationResponse.headersArray()).filter(h=>h.name.toLowerCase()==="set-cookie"&&h.value.startsWith("lpres_preview_"));
  assert.equal(sessionCookies.length,2);
  for(const header of sessionCookies){
    assert(/;\s*HttpOnly/i.test(header.value),"preview cookies must be HTTP-only");
    assert(/;\s*SameSite=Strict/i.test(header.value),"preview cookies must be same-site strict");
    assert(/;\s*Path=\/api\/farmer-preview(?:;|$)/i.test(header.value),"preview credentials must be scoped to the gateway");
  }
  await page.getByLabel("Farm name",{exact:true}).fill(farm);
  await page.getByLabel("Local government area").selectOption("Jos South");
  await page.getByLabel("Community",{exact:true}).fill("Isolated CI community");
  await page.getByRole("checkbox",{name:"Cattle",exact:true}).check();
  await submit(page,"Save farm profile");
  await submit(page,"Create farm");
  await shown(page,page.getByRole("heading",{name:farm,exact:true}));
}

test("Farmer can sign in, register an animal and read a saved record from another browser context",async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const context=await browser.newContext({viewport:{width:360,height:800}});
    const page=await context.newPage();
    await createFarmer(page,"08000099201","Preview Farmer","Isolated workflow farm");
    await page.getByLabel("Animal name").fill("Juniper CI");
    await page.getByLabel("Animal species").selectOption("cattle");
    await page.getByLabel("Ear tag (optional)").fill("CI-JUNIPER-101");
    await submit(page,"Register animal");
    await shown(page,page.getByRole("status").getByText("Animal registered.",{exact:true}));
    await page.getByLabel("Animal for record").selectOption({label:"Juniper CI"});
    const forbidden=(await page.getByLabel("Animal for record").inputValue());
    await page.getByLabel("Weight (kg)").fill("225.5");
    await page.getByLabel("Record note (optional)").fill("Measured at first morning check");
    await submit(page,"Save record");
    await shown(page,page.getByText("Measured at first morning check",{exact:true}));
    assert(!await page.evaluate(()=>document.cookie.includes("lpres_preview")));
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"mobile preview must not overflow");
    const second=await browser.newContext();
    const page2=await second.newPage();
    await signIn(page2,"08000099201");
    await shown(page2,page2.getByText("Measured at first morning check",{exact:true}));
    await shown(page2,page2.getByRole("region",{name:"Your animals"}).getByText("Juniper CI",{exact:true}));
    await submit(page2,"Sign out");
    await shown(page2,page2.getByRole("button",{name:"Sign in",exact:true}));
    const stranger=await browser.newContext();
    const other=await stranger.newPage();
    await createFarmer(other,"08000099202","Separate Farmer","Other isolated farm");
    assert.equal(await other.getByText("Measured at first morning check",{exact:true}).count(),0);
    const browserOrigin=new URL(page.url()).origin;
    const otherOrigin=new URL(other.url()).origin;
    const foreignFarmId=(await context.request.post(browserOrigin+"/api/farmer-preview",{
      headers:{Origin:browserOrigin},data:{action:"session"}
    }).then(r=>r.json())).farms[0].id;
    const denied=await stranger.request.post(otherOrigin+"/api/farmer-preview",{
      headers:{Origin:otherOrigin},data:{action:"animal",input:{farmId:foreignFarmId,idempotency_key:"fa369e63-128a-4c75-98a9-4e32d9a67077",name:"Scope check",species:"cattle",kind:"individual",count:1}}
    });
    assert.equal(denied.status(),404);
    assert(forbidden);
    const crossOrigin=await context.request.post(browserOrigin+"/api/farmer-preview",{
      headers:{Origin:"https://another-origin.invalid"},data:{action:"session"}
    });
    assert.equal(crossOrigin.status(),403);
    const disabled=await context.request.post("http://127.0.0.1:3012/api/farmer-preview",{
      headers:{Origin:"http://127.0.0.1:3012"},data:{action:"session"}
    });
    assert.equal(disabled.status(),404);
  }finally{await browser.close();}
});

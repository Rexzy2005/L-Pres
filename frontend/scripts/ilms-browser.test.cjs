const test = require("node:test");
const assert = require("node:assert/strict");
const {chromium} = require("playwright");

const base = "http://127.0.0.1:3000";
const accounts = [
 {id:"farmer",role:"livestock-farmer",fullName:"Dara Musa",farmName:"Rukuba Farm",lga:"Bassa",species:["Cattle","Goats"]},
 {id:"health",role:"lpres-admin",domainRole:"health",fullName:"Animal Health Desk",organization:"L-PRES Plateau",lga:"Bassa"},
 {id:"crop",role:"crop-farmer",fullName:"Miri Yakubu",farmName:"Meadow Crop Farm",lga:"Bassa"},
 {id:"extension",role:"extension-worker",fullName:"Ladi Danjuma",organization:"Extension Desk",lga:"Bassa"},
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
  await page.getByRole("combobox",{name:/Local government area/}).click();
  await page.getByRole("option",{name:"Bassa",exact:true}).click();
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
  await page.goto(base,{waitUntil:"domcontentloaded"});
  await setAccount(page,"farmer");
  await page.goto(base+"/workspace/health",{waitUntil:"domcontentloaded"});
  await page.getByRole("heading",{name:"Animal health",exact:true}).waitFor();
  assert.equal(await noOverflow(page),true);
  const animals=page.getByRole("combobox",{name:/Animal or group/});
  await animals.focus();
  await page.keyboard.press("ArrowDown");
  await page.getByRole("option",{name:"Karu",exact:true}).waitFor();
  await page.keyboard.press("Enter");
  assert.match(await animals.innerText(),/Karu/);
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

test("dashboard main and hidden-scrollbar navigation scroll independently under the pinned header", {timeout:45000}, async ()=>{
 const browser=await chromium.launch();
 try{
  const page=await browser.newPage({viewport:{width:1160,height:510}});
  await page.goto(base,{waitUntil:"domcontentloaded"});await setAccount(page,"farmer");
  await page.goto(base+"/workspace/health",{waitUntil:"domcontentloaded"});
  await page.getByRole("heading",{name:"Animal health",exact:true}).waitFor();
  const sizes=await page.evaluate(()=>{
   const header=document.querySelector(".ilms-top"), side=document.querySelector(".ilms-side"), nav=side.querySelector("nav"), main=document.querySelector("#workspace-content");
   const before={top:header.getBoundingClientRect().top,side:side.getBoundingClientRect().top,left:side.getBoundingClientRect().left,bottom:side.getBoundingClientRect().bottom};
   main.scrollTop=180;nav.scrollTop=180;
   return {before,after:{top:header.getBoundingClientRect().top,side:side.getBoundingClientRect().top,left:side.getBoundingClientRect().left,bottom:side.getBoundingClientRect().bottom},position:getComputedStyle(header).position,bar:getComputedStyle(nav).scrollbarWidth,navScroll:nav.scrollTop,mainScroll:main.scrollTop,bodyScroll:window.scrollY};
  });
  assert.equal(sizes.position,"fixed");assert.deepEqual(sizes.before,sizes.after);
  assert.equal(sizes.before.bottom,510);assert.equal(sizes.bar,"none");
  assert.ok(sizes.mainScroll>0);assert.ok(sizes.navScroll>0);assert.equal(sizes.bodyScroll,0);
  await page.setViewportSize({width:360,height:740});
  await page.getByRole("button",{name:"More",exact:true}).click();
  await page.getByRole("navigation",{name:"Workspace navigation"}).getByRole("link",{name:"Veterinary directory"}).click();
  await page.getByRole("heading",{name:"Veterinary directory",exact:true}).first().waitFor();
  assert.equal(await noOverflow(page),true);
 }finally{await browser.close()}
});
test("an attachment survives navigation and an extension officer can open its exact conversation from an alert", {timeout:50000}, async ()=>{
 const browser=await chromium.launch();
 try{
  const page=await browser.newPage({viewport:{width:390,height:760}});
  await page.goto(base,{waitUntil:"domcontentloaded"});await setAccount(page,"farmer");
  await page.goto(base+"/workspace/messages",{waitUntil:"domcontentloaded"});
  await page.getByRole("heading",{name:"Extension support",exact:true}).waitFor();
  await page.getByLabel("Attach a file").setInputFiles({name:"farm-note.pdf",mimeType:"application/pdf",buffer:Buffer.from("%PDF-1.4\n%%EOF")});
  await page.getByText("farm-note.pdf",{exact:true}).waitFor();
  await page.getByLabel("Message",{exact:true}).fill("Please review the attached update.");
  await page.getByRole("button",{name:"Send message"}).click();
  await page.getByText("Please review the attached update.",{exact:true}).waitFor();
  await setAccount(page,"extension");
  await page.goto(base+"/workspace/notifications",{waitUntil:"domcontentloaded"});
  await page.getByText("New message: Extension support",{exact:true}).waitFor();
  await page.getByRole("link",{name:"View activity"}).click();
  await page.waitForURL("**/workspace/messages?conversation=*");
  await page.getByText("Please review the attached update.",{exact:true}).waitFor();
  const download=page.waitForEvent("download");
  await page.getByRole("button",{name:"farm-note.pdf"}).click();
  assert.equal((await download).suggestedFilename(),"farm-note.pdf");
 }finally{await browser.close()}
});

test("on mobile bell and profile stay in the pinned header, More opens the sliding drawer and Exchange filters fit", {timeout:45000}, async ()=>{
 const browser=await chromium.launch();
 try{
  const page=await browser.newPage({viewport:{width:390,height:740}});
  await page.goto(base,{waitUntil:"domcontentloaded"});await setAccount(page,"farmer");
  await page.goto(base+"/workspace/health",{waitUntil:"domcontentloaded"});
  await page.getByRole("heading",{name:"Animal health",exact:true}).waitFor();
  const actions=page.locator(".ilms-top-actions");
  assert.equal(await actions.getByRole("button").count(),0);
  assert.equal(await actions.getByRole("link").count(),2);
  await actions.getByRole("link",{name:/Notifications/}).waitFor();
  await actions.getByRole("link",{name:"Your account"}).waitFor();
  const scrolled=await page.evaluate(()=>{
    const h=document.querySelector(".ilms-top"), main=document.querySelector("#workspace-content"),before=h.getBoundingClientRect().top;
    main.scrollTop=200;
    return {before,after:h.getBoundingClientRect().top,scroll:main.scrollTop,body:window.scrollY};
  });
  assert.equal(scrolled.before,0);assert.equal(scrolled.after,0);assert.ok(scrolled.scroll>0);assert.equal(scrolled.body,0);
  const more=page.getByRole("navigation",{name:"Quick navigation"}).getByRole("button",{name:"More",exact:true});
  await more.click();
  const drawer=page.getByRole("dialog",{name:"Workspace menu"});
  await drawer.getByRole("button",{name:"Close workspace menu"}).waitFor();
  await page.waitForFunction(()=>Math.abs(document.querySelector("#workspace-drawer").getBoundingClientRect().left)<2);
  assert.equal(await page.locator("#workspace-drawer nav").evaluate(n=>getComputedStyle(n).scrollbarWidth),"none");
  await page.keyboard.press("Escape");
  await more.waitFor();
  assert.equal(await more.getAttribute("aria-expanded"),"false");
  await more.click();
  await drawer.getByRole("link",{name:"Resource exchange",exact:true}).click();
  await page.getByRole("searchbox",{name:"Search"}).waitFor();
  assert.equal(await noOverflow(page),true);
  const filters=page.getByRole("button",{name:"Filters",exact:true});
  await filters.click();
  await page.getByRole("combobox",{name:"Resource type"}).waitFor();
  await page.getByRole("searchbox",{name:"Search"}).fill("maize");
  await page.getByRole("heading",{name:"Maize stalk residue",exact:true}).waitFor();
  await page.getByRole("button",{name:"View listing"}).click();
  await page.getByRole("button",{name:"Send request"}).waitFor();
  assert.equal(await noOverflow(page),true);
  await setAccount(page,"crop");
  await page.goto(base+"/workspace",{waitUntil:"domcontentloaded"});
  const cropNav=page.getByRole("navigation",{name:"Quick navigation"});
  for(const label of ["Exchange","Listings","Requests","Messages"])await cropNav.getByRole("link",{name:label,exact:true}).waitFor();
  await cropNav.getByRole("link",{name:"Listings",exact:true}).click();
  await page.waitForURL("**/workspace/exchange/listings");
  assert.equal(await page.getByRole("button",{name:"My listings",exact:true}).getAttribute("aria-pressed"),"true");
  await cropNav.getByRole("link",{name:"Requests",exact:true}).click();
  await page.waitForURL("**/workspace/exchange/requests");
  assert.equal(await page.getByRole("button",{name:"Requests",exact:true}).getAttribute("aria-pressed"),"true");
  assert.equal(await noOverflow(page),true);
 }finally{await browser.close()}
});

test("Profile stays in the signed-in mobile workspace, saves changes and keeps account settings in the shell", {timeout:50000}, async ()=>{
 const browser=await chromium.launch();
 try{
  const page=await browser.newPage({viewport:{width:390,height:740}});
  await page.goto(base,{waitUntil:"domcontentloaded"});await setAccount(page,"farmer");
  await page.goto(base+"/workspace/health",{waitUntil:"domcontentloaded"});
  const header=page.locator(".ilms-top");
  const profile=header.getByRole("link",{name:"Your account"});
  await profile.click();
  await page.waitForURL("**/workspace/account");
  await page.getByRole("heading",{name:"Your account",exact:true}).waitFor();
  await header.waitFor();
  await page.getByRole("navigation",{name:"Quick navigation"}).waitFor();
  const name=page.getByLabel("Full name",{exact:true});
  assert.equal(await name.inputValue(),"Dara Musa");
  await name.fill("Dara Musa Updated");
  await page.getByRole("button",{name:"Save profile",exact:true}).click();
  await page.getByText("Profile saved.",{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>sessionStorage.getItem("lpres.ilms.session.v1")),"farmer");
  await page.reload({waitUntil:"domcontentloaded"});
  assert.equal(await name.inputValue(),"Dara Musa Updated");
  await page.getByRole("link",{name:"Notification preferences"}).click();
  await page.waitForURL("**/workspace/account/settings");
  await page.getByRole("heading",{name:"Notification preferences",exact:true}).waitFor();
  await header.waitFor();
  await page.getByRole("link",{name:"Account",exact:true}).click();
  await page.getByRole("link",{name:"Account security"}).click();
  await page.waitForURL("**/workspace/account/security");
  await page.getByRole("heading",{name:"Account security",exact:true}).waitFor();
  await header.waitFor();
  await page.goto(base+"/account",{waitUntil:"domcontentloaded"});
  await page.waitForURL("**/workspace/account");
  const guest=await browser.newPage();
  await guest.goto(base+"/workspace/account",{waitUntil:"domcontentloaded"});
  await guest.waitForURL("**/login");
 }finally{await browser.close()}
});

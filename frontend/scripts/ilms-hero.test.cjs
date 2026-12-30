const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {chromium}=require("playwright");

const stories=[
 ["livestock","herd.webp","Livestock management","Know your herd. At a glance.","See your animals and groups in one place."],
 ["records","records.webp","Farm records","Keep better farm records.","Log births, sales and daily farm activity."],
 ["communication","communication.webp","Farmer support","Ask for help. Stay in touch.","Message your extension officer and follow up in one place."],
 ["tracking","collar.webp","Animal tracking","Track your livestock.","See the last location reported by a supported tracker."],
 ["reporting","health.webp","Illness reporting","Spot signs of illness early.","Report symptoms you notice in your animals."],
 ["outbreak","outbreak.webp","Early Disease Alerts","Outbreak nearby? Know what to do.","See warnings about confirmed outbreaks nearby and precautions for your livestock."],
];
const photo=page=>page.waitForFunction(()=>[...document.querySelectorAll(".field-hero-frame img")].length===6&&[...document.querySelectorAll(".field-hero-frame img")].every(img=>img.complete&&img.naturalWidth>0));
const heroRegion=page=>page.getByRole("region",{name:"L-PRES product highlights"});
const home="http://127.0.0.1:3000/";
async function checkMenu(page){
 const header=page.locator(".landing-header");
 await header.waitFor();
 const marketplace=header.getByRole("link",{name:"Marketplace",exact:true});
 await marketplace.waitFor();
 assert.equal(await marketplace.getAttribute("href"),"/marketplace");
 const toggle=header.getByRole("button",{name:"Open menu",exact:true});
 if(!await toggle.isVisible())return;
 await toggle.click();
 const features=header.getByRole("link",{name:"Features",exact:true});
 await features.focus();
 await page.keyboard.press("Escape");
 await toggle.waitFor();
 assert.equal(await toggle.getAttribute("aria-expanded"),"false");
 assert.ok(await toggle.evaluate(button=>button===document.activeElement));
 assert.equal(await features.isVisible(),false);
}
async function checkDestinations(page){
 const roles=["Livestock farmers","Crop farmers","Market partners","Extension workers","L-PRES personnel"];
 const details=page.locator("#who-it-is-for details");
 assert.deepEqual(await details.evaluateAll(items=>items.map(item=>item.open)),[true,false,false,false,false]);
 const destinations=[];
 for(const [index,name] of roles.entries()){
  const item=details.nth(index),summary=item.locator(":scope > summary");
  assert.ok((await summary.textContent()).includes(name),`Expected summary for ${name}`);
  if(index)await summary.click();
  const href=index<2?"/register":"/invite";
  const link=item.locator(`a[href="${href}"]`);
  await link.waitFor();
  if(index===0||index===2)destinations.push({item,summary,link,href});
 }
 for(const category of ["feed","manure","livestock"]){
  const href=`/marketplace?category=${category}`;
  destinations.push({link:page.locator(`#marketplace a[href="${href}"]`),href});
 }
 for(const {item,summary,link,href} of destinations){
  await page.goto(home);
  if(item&&!await item.evaluate(el=>el.open))await summary.click();
  await link.click();
  await page.waitForURL(new URL(href,home).href);
 }
}
async function checkStory(page,n){
 const [id,image,label,title,message]=stories[n],hero=heroRegion(page);
 await page.waitForFunction(id=>document.querySelector(".field-hero")?.dataset.story===id,id);
 await hero.getByRole("heading",{name:title,exact:true}).waitFor();
 await hero.getByText(label,{exact:true}).waitFor();
 await hero.getByText(message,{exact:true}).waitFor();
 assert.equal(await hero.getByRole("heading",{level:1}).count(),1);
 assert.equal(await hero.getByText("SMS and push delivery planned",{exact:true}).count(),id==="outbreak"?1:0);
 assert.ok((await hero.locator('.field-hero-frame[data-active="true"] img').getAttribute("src")).endsWith("/"+image));
 assert.ok((await hero.locator(".field-hero-index").innerText()).replace(/\s/g,"").startsWith("0"+(n+1)+"/0"+stories.length));
}
async function capture(page,file,fullPage=false){
 if(!process.env.CI)return;
 fs.mkdirSync("../review-artifacts",{recursive:true});
 await page.screenshot({path:"../review-artifacts/"+file,animations:"disabled",fullPage});
}
async function selectStory(page,index){
 const hero=heroRegion(page),label=stories[index][2];
 await hero.getByRole("button",{name:`Show slide ${index+1}: ${label}`,exact:true}).click();
 await checkStory(page,index);
 await hero.getByRole("button",{name:"Play slideshow"}).waitFor();
}
test("homepage layout, story selectors, menu and destinations",{timeout:90000},async()=>{
 const b=await chromium.launch();
 try{
  for(const [width,height,name] of [[1440,900,"desktop"],[390,844,"mobile"],[768,1024,"tablet"],[320,700]]){
   const page=await b.newPage({viewport:{width,height},reducedMotion:"reduce"});
   await page.goto(home);
   const hero=heroRegion(page);
   await hero.getByRole("button",{name:"Play slideshow"}).waitFor();
   await page.evaluate(async()=>{
    const images=Array.from(document.images);
    for(const image of images)image.loading="eager";
    await Promise.all(images.map(image=>image.decode()));
    await document.fonts.ready;
   });
   await checkStory(page,0);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
   if(name)await capture(page,`ilms-home-${name}.png`,true);
   if(width===320){
    const actions=await hero.locator(".field-hero-actions a").evaluateAll(links=>links.map(a=>a.getBoundingClientRect().top));
    assert.equal(actions.length,2);
    assert.equal(actions[0],actions[1],"Keep both landing actions alongside each other");
    await capture(page,"ilms-small-livestock.png");
   }
   await checkMenu(page);
   assert.equal(await hero.getByRole("button",{name:/^Show slide /}).count(),stories.length);
   for(let index=stories.length-1;index>=0;index--){
    await selectStory(page,index);
    if(width===320&&index===5)await capture(page,"ilms-small-outbreak.png");
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width,`${stories[index][0]} at ${width}px`);
   }
   if(name==="desktop")await checkDestinations(page);
   await page.close();
  }
 }finally{await b.close()}
});
test("all six images, headlines and one-line stories match on desktop and mobile", {timeout:52000}, async()=>{
 const b=await chromium.launch();
 try{
  for(const [w,h,name] of [[1440,900,"desktop"],[390,844,"mobile"]]){
   const page=await b.newPage({viewport:{width:w,height:h},reducedMotion:"reduce"});
   await page.goto("http://127.0.0.1:3000",{waitUntil:"domcontentloaded"});
   const hero=heroRegion(page);
   const brand=page.locator("[data-ilms-brand]").first();
   await brand.getByText("L-PRES",{exact:true}).waitFor();
   assert.doesNotMatch(await brand.innerText(),/\(ILMS\)/);
   await photo(page);
   await page.evaluate(()=>document.fonts.ready);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),w);
   const bounds=await hero.boundingBox();
   assert.equal(Math.round(bounds.y),0);
   assert.equal(Math.round(bounds.height),h);
   assert.equal(await page.locator('a[href*="wikimedia.org"], a[href*="creativecommons.org"]').count(),0);
   assert.equal(await hero.getByRole("link",{name:"Create a farmer account"}).getAttribute("href"),"/register");
   await hero.getByRole("button",{name:"Play slideshow"}).waitFor();
   for(let n=0;n<stories.length;n++){
    if(n>0){await hero.getByRole("button",{name:"Next slide"}).focus();await page.keyboard.press("Enter");}
    await checkStory(page,n);
    await capture(page,"ilms-"+name+"-"+stories[n][0]+".png");
   }
   await hero.getByRole("button",{name:"Next slide"}).click();
   await checkStory(page,0);
   await hero.getByRole("button",{name:"Previous slide"}).click();
   await checkStory(page,stories.length-1);
   await hero.getByRole("link",{name:"Explore ILMS"}).click();
   await page.waitForURL("**/#features");
   const features=page.locator("#features");
   await features.getByRole("heading",{name:"Early Disease Alerts",exact:true}).waitFor();
   await features.getByText(/authorities confirm an outbreak nearby.*SMS delivery is planned/).waitFor();
   await features.getByRole("heading",{name:"Report animal illness",exact:true}).waitFor();
   await features.getByText("Send symptoms you notice in your animals for veterinary review.",{exact:true}).waitFor();
   await page.close();
  }
 }finally{await b.close()}
});
test("automatic rotation switches the story with its image and can be paused", {timeout:24000}, async()=>{
 const b=await chromium.launch();
 try{
  const page=await b.newPage({viewport:{width:1280,height:800}});
  await page.goto("http://127.0.0.1:3000",{waitUntil:"domcontentloaded"});
  await photo(page);
  await checkStory(page,1);
  await page.getByRole("button",{name:"Pause slideshow"}).click();
  await page.getByRole("button",{name:"Play slideshow"}).waitFor();
  assert.equal(await page.locator(".field-hero").getAttribute("data-story"),"records");
  await page.getByRole("button",{name:"Play slideshow"}).click();
  await checkStory(page,2);
  await selectStory(page,5);
  await page.getByRole("button",{name:"Play slideshow"}).click();
  await page.getByRole("button",{name:"Pause slideshow"}).waitFor();
  await page.locator(".landing-header__signin").focus();
  await page.keyboard.press("Tab");
  const registration=heroRegion(page).getByRole("link",{name:"Create a farmer account"});
  assert.ok(await registration.evaluate(a=>document.activeElement===a),"Keyboard entry did not reach registration");
  await page.getByRole("button",{name:"Play slideshow"}).waitFor();
 }finally{await b.close()}
});

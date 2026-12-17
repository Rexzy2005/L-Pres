const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {chromium}=require("playwright");

const width=async page=>page.evaluate(()=>document.documentElement.scrollWidth);
const photo=async page=>page.waitForFunction(()=>[...document.querySelectorAll(".field-hero-frame img")].every(img=>img.complete&&img.naturalWidth>0));
const capture=async(page,file)=>{if(!process.env.CI)return;fs.mkdirSync("../review-artifacts",{recursive:true});await page.screenshot({path:"../review-artifacts/"+file,animations:"disabled"});};
test("landing hero fills desktop and phone, uses real image assets and has no visible image credits", {timeout:35000}, async()=>{
 const b=await chromium.launch();
 try{
  for(const [w,h,name] of [[1440,900,"desktop"],[390,844,"mobile"]]){
   const page=await b.newPage({viewport:{width:w,height:h},reducedMotion:"reduce"});
   await page.goto("http://127.0.0.1:3000",{waitUntil:"domcontentloaded"});
   const hero=page.getByRole("region",{name:"Know your herd. Protect its future."});
   await hero.waitFor();const brand=page.locator("[data-ilms-brand]").first();
   await brand.getByText("L-PRES",{exact:true}).waitFor();
   await brand.getByText("Integrated Livestock Management System",{exact:true}).waitFor();
   assert.doesNotMatch(await brand.innerText(),/\(ILMS\)/);
   await photo(page);await page.evaluate(()=>document.fonts.ready);
   assert.equal(await width(page),w);
   const bounds=await hero.boundingBox();
   assert.equal(Math.round(bounds.y),0);assert.equal(Math.round(bounds.height),h);
   assert.equal(await page.locator('a[href*="wikimedia.org"], a[href*="creativecommons.org"]').count(),0);
   assert.equal(await hero.getByRole("link",{name:"Create a farmer account"}).getAttribute("href"),"/register");
   await hero.getByRole("button",{name:"Play slideshow"}).waitFor();
   await capture(page,"ilms-hero-"+name+".png");
   await hero.getByRole("button",{name:"Next slide"}).focus();
   await page.keyboard.press("Enter");
   await page.waitForFunction(()=>document.querySelector(".field-hero")?.dataset.slide==="2");
   await page.getByText("Slide 2 of 3: Herd management",{exact:true}).waitFor({state:"attached"});
   await hero.getByRole("button",{name:"Previous slide"}).click();
   await page.waitForFunction(()=>document.querySelector(".field-hero")?.dataset.slide==="1");
   await hero.getByRole("link",{name:"Explore ILMS"}).click();
   await page.waitForURL("**/#features");
   await page.close();
  }
 }finally{await b.close()}
});
test("the background advances automatically and can be paused", {timeout:22000}, async()=>{
 const b=await chromium.launch();
 try{
   const page=await b.newPage({viewport:{width:1280,height:800}});
   await page.goto("http://127.0.0.1:3000",{waitUntil:"domcontentloaded"});
   await photo(page);
   await page.waitForFunction(()=>document.querySelector(".field-hero")?.dataset.slide==="2");
   await page.getByRole("button",{name:"Pause slideshow"}).click();
   await page.getByRole("button",{name:"Play slideshow"}).waitFor();
   assert.equal(await page.locator(".field-hero").getAttribute("data-slide"),"2");
   await page.getByRole("button",{name:"Play slideshow"}).click();
   await page.waitForFunction(()=>document.querySelector(".field-hero")?.dataset.slide==="3");
 }finally{await b.close()}
});

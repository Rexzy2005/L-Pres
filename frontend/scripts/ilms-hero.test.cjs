const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {chromium}=require("playwright");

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
async function capture(page,file,fullPage=false){
 if(!process.env.CI)return;
 fs.mkdirSync("../review-artifacts",{recursive:true});
 await page.screenshot({path:"../review-artifacts/"+file,animations:"disabled",fullPage});
}

async function checkHero(page){
 const hero=page.locator(".field-hero");
 await hero.waitFor();
 assert.equal(await page.locator("h1").count(),1);
 assert.match(await hero.locator("h1").innerText(),/^\s*Your\s+herd,\s*in\s+good\s+hands\.\s*$/);
 const image=hero.locator("img");
 await image.waitFor();
 await image.evaluate(img=>img.decode());
 const src=new URL(await image.getAttribute("src"),home);
 assert.equal(src.searchParams.get("url")||src.pathname,"/images/hero/herd.webp");
 for(const [name,href] of [["Create a farmer account","/register"],["Explore ILMS","#features"]]){
  const link=hero.getByRole("link",{name,exact:true});
  await link.waitFor();
  assert.equal(await link.getAttribute("href"),href);
 }
 return hero;
}
async function checkFeatures(page){
 await page.locator(".field-hero").getByRole("link",{name:"Explore ILMS"}).click();
 await page.waitForURL("**/#features");
 const features=page.locator("#features");
 for(const name of ["Early Disease Alerts","Report animal illness"]){
  await features.getByRole("heading",{level:3,name,exact:true}).waitFor();
 }
 await features.getByText(/authorities confirm an outbreak nearby.*SMS delivery is planned/).waitFor();
 await features.getByText("Send symptoms you notice in your animals for veterinary review.",{exact:true}).waitFor();
}
async function checkMarket(page){
 await page.getByRole("heading",{name:"Marketplace",exact:true}).waitFor();
 const filters=page.getByRole("navigation",{name:"Filter listings by category",exact:true});
 for(const name of ["All items","Feed","Manure","Livestock"]){
  const link=filters.getByRole("link",{name,exact:true});
  await link.waitFor();
  const category=name==="All items"?"":"?category="+name.toLowerCase();
  assert.equal(await link.getAttribute("href"),"/marketplace"+category);
 }
 if(process.env.CI)await page.getByText("Listings are temporarily unavailable").first().waitFor();
}

test("homepage has no slider or slide controls",async()=>{
 const b=await chromium.launch();
 try{
  const page=await b.newPage();
  await page.goto(home);
  const hero=await checkHero(page);
  assert.equal(await hero.locator('button,[role="button"],[role="slider"],[aria-roledescription="slide" i],.field-hero-index').count(),0);
  assert.equal(await page.locator('[aria-roledescription="carousel" i]').count(),0);
  assert.doesNotMatch(await hero.innerText(),/\d/);
  await page.locator('.landing-header a[href="/login"]:visible').focus();
  await page.keyboard.press("Tab");
  const registration=hero.getByRole("link",{name:"Create a farmer account"});
  assert.ok(await registration.evaluate(a=>document.activeElement===a),"Keyboard entry did not reach registration");
 }finally{await b.close()}
});
test("hero stays static with normal motion",{timeout:30000},async()=>{
 const b=await chromium.launch();
 try{
  const page=await b.newPage({reducedMotion:"no-preference"});
  await page.goto(home);
  const hero=await checkHero(page);
  const snapshot=()=>hero.evaluate(el=>[el.innerText,el.querySelector("img").currentSrc]);
  const initial=await snapshot();
  for(let i=0;i<10;i++){
   await page.waitForTimeout(1000);
   assert.deepEqual(await snapshot(),initial);
  }
  await checkHero(page);
 }finally{await b.close()}
});

async function checkPublicStyles(page){
 const failures=await page.evaluate(()=>{
  const issues=[];
  const transparent=color=>color==="transparent"||/rgba\([^)]*, 0\)|\/ 0\)/.test(color);
  if(document.body.innerText.includes("\u2014"))issues.push("em dash in page text");
  for(const el of document.querySelectorAll("body, body *")){
   if(!el.checkVisibility({opacityProperty:true,visibilityProperty:true}))continue;
   const rect=el.getBoundingClientRect();
   if(!rect.width||!rect.height)continue;
   const label=el.tagName+"."+[...el.classList].join(".");
   if(el.matches(":placeholder-shown")&&el.placeholder?.includes("\u2014"))issues.push(label+" placeholder");
   for(const pseudo of ["","::before","::after"]){
    const style=getComputedStyle(el,pseudo||null);
    if(pseudo&&(["none","normal"].includes(style.content)||style.display==="none"||style.opacity==="0"))continue;
    if(style.content.includes("\u2014"))issues.push(label+pseudo+" content");
    if(el.matches(":focus-visible"))continue;
    for(const side of ["Top","Right","Bottom","Left"]){
     const key="border"+side;
     if(parseFloat(style[key+"Width"])>0&&!transparent(style[key+"Color"]))issues.push(label+pseudo+" "+key);
    }
    for(const shadow of style.boxShadow.split(/,(?![^(]*\))/)){
     if(transparent(shadow))continue;
     const [x,y,blur=0,spread=0]=(shadow.match(/-?[\d.]+px/g)||[]).map(parseFloat);
     const size=Math.max(Math.abs(x),Math.abs(y),spread);
     if(blur===0&&size>0&&size<=2&&spread>=0)issues.push(label+pseudo+" "+shadow);
    }
   }
  }
  return [...new Set(issues)];
 });
 assert.deepEqual(failures,[],page.url()+" at "+page.viewportSize().width+"px: "+failures.join(", "));
}

for(const [width,height,name] of [[1440,900,"desktop"],[390,844,"mobile"],[768,1024,"tablet"],[320,700,"small"]]){
 test("public layout, navigation and destinations: "+name,{timeout:90000},async()=>{
  const b=await chromium.launch();
  try{
   const page=await b.newPage({viewport:{width,height},reducedMotion:"reduce"});
   const review=name==="desktop"||name==="mobile";
   for(const route of ["/","/marketplace","/about","/support","/login"]){
    const response=await page.goto(new URL(route,home).href);
    assert.ok(response.ok(),route+" returned "+response.status());
    assert.equal(new URL(page.url()).pathname,route);
    if(route==="/"){
     await checkHero(page);
     const brand=page.locator("[data-ilms-brand]").first();
     await brand.getByText("L-PRES",{exact:true}).waitFor();
     assert.doesNotMatch(await brand.innerText(),/\(ILMS\)/);
     assert.equal(await page.locator('a[href*="wikimedia.org"], a[href*="creativecommons.org"]').count(),0);
    }
    if(route==="/marketplace")await checkMarket(page);
    await page.evaluate(async()=>{
     const images=Array.from(document.images);
     for(const image of images)image.loading="eager";
     await Promise.all(images.map(image=>image.decode()));
     await document.fonts.ready;
    });
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width,route);
    if(route==="/"){
     await capture(page,"ilms-home-"+name+".png",true);
     if(review)await capture(page,"ilms-hero-"+name+".png");
    }
    if(route==="/marketplace"&&review)await capture(page,"ilms-market-"+name+".png",true);
    await checkPublicStyles(page);
    if(route!=="/login"||await page.locator(".landing-header").count())await checkMenu(page);
    if(route==="/"){
     await checkFeatures(page);
     if(name==="desktop")await checkDestinations(page);
    }
   }
  }finally{await b.close()}
 });
}

const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {chromium}=require("playwright");
const {checkSiteStyles}=require("../tests/ilms-site-styles.cjs");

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

const stories=[
 ["livestock","herd.webp"],["records","records.webp"],["communication","communication.webp"],
 ["tracking","collar.webp"],["reporting","health.webp"],["outbreak","outbreak.webp"],
];
const control=(hero,name)=>hero.locator("button").and(hero.getByRole("button",{name,exact:true}));
async function checkStory(page,index){
 const [story,file]=stories[index];
 const hero=page.locator(`.field-hero[data-story="${story}"]`);
 await hero.waitFor({timeout:18000});
 const frame=hero.locator('.field-hero-frame[data-active="true"]');
 const image=frame.locator("img");
 await image.waitFor();
 const src=new URL(await image.evaluate(async img=>{await img.decode();return img.currentSrc}));
 assert.equal(src.searchParams.get("url")||src.pathname,"/images/hero/"+file);
 const bounds=await frame.boundingBox();
 assert.ok(bounds.x<=1&&bounds.x+bounds.width>=page.viewportSize().width-1,story+" frame must span viewport");
 const pressed=await hero.locator(".field-hero-picker button").evaluateAll(buttons=>buttons.map(button=>button.getAttribute("aria-pressed")));
 assert.deepEqual(pressed,stories.map((_,i)=>String(i===index)));
 const title=(await hero.locator("h1").innerText()).trim();
 assert.ok(title);
 assert.doesNotMatch(title,/\d/);
 assert.doesNotMatch(await hero.innerText(),/\d/);
 assert.equal(await hero.evaluate(el=>el.dataset.testCounter),undefined,"Slide number appeared during transition");
 return title;
}
async function checkHero(page){
 const hero=page.locator(".field-hero");
 await hero.waitFor();
 assert.equal(await hero.getAttribute("aria-roledescription"),"carousel");
 await hero.evaluate(el=>{
  function watch(){
   if(!el.isConnected)return;
   if(/\d/.test(el.innerText))el.dataset.testCounter="visible";
   else requestAnimationFrame(watch);
  }
  watch();
 });
 assert.equal(await page.locator("h1").count(),1);
 for(const name of ["Previous slide","Next slide"])await control(hero,name).waitFor();
 for(const [name,href] of [["Create a farmer account","/register"],["Explore ILMS","#features"]]){
  const link=hero.getByRole("link",{name,exact:true});
  await link.waitFor();
  assert.equal(await link.getAttribute("href"),href);
 }
 return hero;
}
async function checkSlides(page,name){
 const hero=page.locator(".field-hero");
 const titles=new Set();
 const actions=await hero.locator(".field-hero-actions a").evaluateAll(links=>links.map(link=>{
  const {top,height}=link.getBoundingClientRect();
  return {top,height};
 }));
 assert.ok(actions.every(action=>action.height>=44),"Keep both actions easy to tap");
 assert.ok(Math.abs(actions[0].top-actions[1].top)<2,"Keep both actions in one row at "+name);
 for(let index=0;index<stories.length;index++){
  if(index)await hero.locator(".field-hero-picker button").nth(index).click();
  await control(hero,"Play slideshow").waitFor();
  titles.add(await checkStory(page,index));
  await checkSiteStyles(page,stories[index][0]);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),page.viewportSize().width);
  if(name==="desktop"||name==="mobile"){
   await page.evaluate(()=>window.scrollTo({top:0,behavior:"instant"}));
   await capture(page,`ilms-slide-${stories[index][0]}-${name}.png`);
  }
 }
 assert.equal(titles.size,stories.length);
}
async function checkPhotography(page){
 for(const [category,label,file] of [["feed","Animal feed","hay.jpg"],["manure","Processed manure","soil.jpg"],["livestock","Livestock","grazing.jpg"]]){
  const link=page.locator(`#marketplace a[href="/marketplace?category=${category}"]`);
  assert.ok((await link.textContent()).includes(label));
  const photo=link.locator("img");
  await photo.waitFor();
  const src=new URL(await photo.evaluate(img=>img.currentSrc));
  assert.equal(src.searchParams.get("url")||src.pathname,"/ilms/exchange/"+file);
 }
 const decorations=await page.locator(".field-hero, .field-hero *, #marketplace *").evaluateAll(nodes=>nodes.filter(node=>{
  if(node.matches("svg"))return Math.max(node.clientWidth,node.clientHeight)>64;
  return ["::before","::after"].some(side=>{
   const style=getComputedStyle(node,side);
   if(style.content==="none"||style.display==="none")return false;
   const w=parseFloat(style.width),h=parseFloat(style.height);
   return Math.min(w,h)>0&&Math.min(w,h)<=2&&Math.max(w,h)>16;
  });
 }).map(node=>node.outerHTML.slice(0,100)));
 assert.deepEqual(decorations,[]);
}
async function checkFeatures(page){
 await page.locator(".field-hero").getByRole("link",{name:"Explore ILMS"}).click();
 await page.waitForURL("**/#features");
 const features=page.locator("#features");
 for(const name of ["Keep farm records","Report animal illness","Locate livestock","Ask for field support","Early Disease Alerts","Follow up on a case"]){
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

test("hero rotates, pauses on keyboard entry and stops after manual navigation",{timeout:60000},async()=>{
 const b=await chromium.launch();
 try{
  const page=await b.newPage({viewport:{width:1440,height:900},reducedMotion:"no-preference"});
  await page.goto(home);
  const hero=await checkHero(page);
  const play=control(hero,"Play slideshow"),pause=control(hero,"Pause slideshow");
  await pause.waitFor();
  const first=await checkStory(page,0);
  assert.notEqual(await checkStory(page,1),first);
  await pause.click();
  await play.waitFor();
  assert.equal(await hero.getAttribute("data-story"),"records");
  await play.click();
  await checkStory(page,2);
  await page.locator('.landing-header a[href="/login"]:visible').focus();
  await page.keyboard.press("Tab");
  assert.ok(await hero.evaluate(el=>el.contains(document.activeElement)&&document.activeElement.matches(":focus-visible")));
  await play.waitFor();
  await play.click();
  await pause.waitFor();
  await hero.locator(".field-hero-picker button").last().click();
  await play.waitFor();
  await checkStory(page,5);
  await play.click();
  await pause.waitFor();
  await control(hero,"Next slide").click();
  await play.waitFor();
  await checkStory(page,0);
  await control(hero,"Previous slide").press("Enter");
  await checkStory(page,5);
  const topics=hero.locator(".field-hero-picker button");
  await topics.last().press("ArrowRight");
  await checkStory(page,0);
  assert.ok(await topics.first().evaluate(el=>el===document.activeElement));
  await page.keyboard.press("ArrowLeft");
  await checkStory(page,5);
  assert.ok(await topics.last().evaluate(el=>el===document.activeElement));
 }finally{await b.close()}
});

for(const [width,height,name] of [[1440,900,"desktop"],[390,844,"mobile"],[768,1024,"tablet"],[320,700,"small"]]){
 test("public layout, navigation and destinations: "+name,{timeout:90000},async()=>{
  const b=await chromium.launch();
  try{
   const page=await b.newPage({viewport:{width,height},reducedMotion:"reduce"});
   const review=name==="desktop"||name==="mobile";
   for(const route of ["/","/marketplace","/about","/support","/login","/register","/invite"]){
    const response=await page.goto(new URL(route,home).href);
    assert.ok(response.ok(),route+" returned "+response.status());
    assert.equal(new URL(page.url()).pathname,route);
    if(route==="/"){
     const hero=await checkHero(page);
     await control(hero,"Play slideshow").waitFor();
     await checkStory(page,0);
     if(name==="desktop"){
      await page.waitForTimeout(8000);
      assert.equal(await hero.getAttribute("data-story"),"livestock","Reduced motion must prevent autoplay");
     }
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
    await checkSiteStyles(page);
    if(["/","/about","/support","/marketplace"].includes(route))await checkMenu(page);
    if(route==="/"){
     await checkPhotography(page);
     await checkSlides(page,name);
     await checkFeatures(page);
     if(name==="desktop")await checkDestinations(page);
    }
   }
  }finally{await b.close()}
 });
}

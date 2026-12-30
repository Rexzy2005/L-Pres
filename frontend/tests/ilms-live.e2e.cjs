const assert=require("node:assert/strict");
const {test}=require("node:test");
const {chromium}=require("playwright");
const {checkSiteStyles}=require("./ilms-site-styles.cjs");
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
test("farm choices retain the filter beyond 200 and reject incomplete lists",async()=>{
  const {farmPages}=await import("../src/components/ilms/live/farm-pages.ts");
  const rows=Array.from({length:201},(_,index)=>({id:String(index)}));
  const paths=[];
  const choices=await farmPages("/animals?status=active",async path=>{
    paths.push(path);
    const params=new URL(path,site).searchParams;
    const start=Number(params.get("offset"));
    return rows.slice(start,start+Number(params.get("limit")));
  });
  assert.deepEqual(choices,rows);
  assert.deepEqual(paths,["/animals?status=active&limit=200&offset=0","/animals?status=active&limit=200&offset=200"]);
  await assert.rejects(farmPages("/farms",async()=>rows.slice(0,200)),/list changed/);
  await assert.rejects(farmPages("/farms",async path=>{
    if(path.includes("offset=200")) throw new Error("unavailable");
    return rows.slice(0,200);
  }),/unavailable/);
});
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
  await visible(page.getByText("Current language: English",{exact:true}));
  assert.equal(await page.getByRole("combobox",{name:"Preferred language"}).count(),0);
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
    await farmer.goto(site+"/workspace/livestock#register");
    await visible(farmer.getByRole("heading",{name:"Register livestock",exact:true}));
    assert.equal(await farmer.getByRole("button",{name:"Register farm",exact:true}).count(),0);
    assert.equal((await api(farmer,"/farms")).body.length,1);
    await fill(farmer,"Name","Persistent CI cow");await select(farmer,"Species","Cattle");
    await fill(farmer,"Identifier (optional)","CI-EAR-TAG-FULL");await click(farmer,"Register livestock");
    await visible(farmer.getByText("Persistent CI cow",{exact:true}));
    await farmer.goto(site+"/workspace/records#add-record");
    await visible(farmer.locator('#add-record [role="combobox"]:focus'));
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
    const records=await api(farmer,`/farms/${foreignId}/records?activity=weight`);
    assert.equal(records.status,200);
    const recordId=records.body[0].id;
    const additional=await api(farmer,"/farms","POST",{name:"Another CI holding",district:"Jos South",community:"CI community"});
    assert.equal(additional.status,201);
    await newBrowser.goto(site+"/workspace/records");
    await visible(newBrowser.getByText("Choose a livestock farm to continue.",{exact:true}));
    assert.equal(await newBrowser.getByRole("button",{name:"Save farm record",exact:true}).count(),0);
    await newBrowser.goto(site+"/workspace/records#record-"+recordId);
    await visible(newBrowser.locator("#record-"+recordId).getByText("Saved through the real ILMS workspace",{exact:true}));
    await select(newBrowser,"Current farm",/Another CI holding/);
    await visible(newBrowser.getByText("No activity is recorded for these filters.",{exact:true}));
    assert.equal(await newBrowser.locator("#record-"+recordId).count(),0);
    const crop=await (await browser.newContext()).newPage();
    await register(crop,"08002347182",true);
    await crop.goto(site+"/workspace/exchange");
    await visible(crop.getByRole("heading",{name:"Resource exchange",exact:true,level:1}));
    // Only the disposable CI database gets these listings. Exercise each category,
    // the hidden handoff fields, explicit demo marks and both price treatments.
    async function publish(seller, details){
      const entry=await api(seller,"/trade/listings","POST",{
        district:"Jos South",catalogue_visible:true,...details
      });
      assert.equal(entry.status,201,JSON.stringify(entry.body));
      const published=await api(seller,"/trade/listings/"+entry.body.id+"/status","POST",{status:"active"});
      assert.equal(published.status,200,JSON.stringify(published.body));
      return entry;
    }
    const animals=await api(farmer,"/animals?farm_id="+foreignId+"&limit=200&offset=0");
    assert.equal(animals.status,200);
    assert.equal(animals.body.length,1);
    await publish(farmer,{
      title:"White Fulani cow [demo]",resource:"livestock",category:"Cattle",unit:"head",animal_id:animals.body[0].id,
      location:"Authorized livestock handoff",condition:"Available for inspection",quantity:"1",asking_price:"480000"
    });
    const manure=await publish(farmer,{
      title:"Composted manure [demo]",resource:"manure",category:"Composted manure",unit:"bags",
      location:"Authorized manure handoff",condition:"Composted and bagged",quantity:"12",asking_price:"2500"
    });
    const listing=await publish(crop,{
      title:"Groundnut haulms [demo]",resource:"feed",category:"Groundnut haulms",unit:"kg",
      location:"Authorized CI handoff",condition:"Stored dry",quantity:"35"
    });
    await farmer.goto(site+"/workspace/exchange");
    await visible(farmer.getByText("Groundnut haulms [demo]",{exact:true}));
    const guest=await (await browser.newContext({viewport:{width:390,height:844}})).newPage();
    await guest.goto(site);
    await guest.getByRole("navigation",{name:"Main navigation"}).getByRole("link",{name:"Marketplace",exact:true}).click();
    await guest.waitForURL("**/marketplace");
    await visible(guest.getByRole("link",{name:"Groundnut haulms",exact:true}));
    assert(await guest.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"mobile marketplace should not overflow");
    assert.equal(await guest.getByText("Authorized CI handoff").count(),0);
    const feedLink=guest.getByRole("link",{name:"Groundnut haulms",exact:true});
    const categories=guest.getByRole("navigation",{name:"Filter listings by category"});
    const category=name=>categories.getByRole("link",{name,exact:true});
    for(const name of ["All items","Feed","Manure","Livestock"])await visible(category(name));
    const checkView=async grid=>{
      await visible(guest.getByRole("button",{name:"Grid view",exact:true,pressed:grid}));
      await visible(guest.getByRole("button",{name:"List view",exact:true,pressed:!grid}));
      await visible(feedLink);
    };
    const categoryPhotos={
      "Groundnut haulms":"/ilms/exchange/hay.jpg",
      "Composted manure":"/ilms/exchange/soil.jpg",
      "White Fulani cow":"/ilms/exchange/grazing.jpg"
    };
    const publicScreen=async(width,height,name)=>{
      await guest.setViewportSize({width,height});
      await guest.evaluate(async()=>{
        window.scrollTo({top:0,behavior:"instant"});
        await document.fonts.ready;
        await Promise.all([...document.images].filter(img=>img.checkVisibility()).map(img=>{
          img.loading="eager";
          return img.decode();
        }));
      });
      const product=guest.locator("main .market-product");
      const detail=new URL(guest.url()).pathname!=="/marketplace";
      const items=detail?product:guest.locator("main .market-items li");
      const titles=detail||guest.url().includes("?category=feed")?["Groundnut haulms"]:Object.keys(categoryPhotos);
      assert.equal(await items.count(),titles.length);
      assert.equal(await guest.locator("main img").count(),titles.length+(detail?0:1));
      for(const title of titles){
        const item=detail?product:items.filter({has:guest.getByRole("link",{name:title,exact:true})});
        const photo=item.locator("img.category-photo, .category-photo img");
        await visible(photo);
        const src=await photo.evaluate(img=>img.currentSrc);
        assert.equal(src,site+categoryPhotos[title],"Unexpected category photo: "+src);
        assert.match(await photo.getAttribute("alt"),/\S/);
        assert(await photo.evaluate(img=>img.naturalWidth>0&&img.naturalHeight>0));
        const box=await item.boundingBox(),image=await photo.boundingBox();
        assert(image.x>=box.x-1&&image.x+image.width<=box.x+box.width+1,"Photo exceeds listing width");
        if(detail)await visible(item.locator("figcaption").and(item.getByText("Category photo, not a seller photo.",{exact:true})));
        else await visible(item.getByText("Category photo",{exact:true}));
      }
      if(!detail){
        const mast=guest.locator(".market-mast img");
        await visible(mast);
        const src=new URL(await mast.evaluate(img=>img.currentSrc));
        assert.equal(src.origin,site);
        assert.equal(src.pathname,"/images/hero/field.webp");
      }
      await checkSiteStyles(guest);
      assert(await guest.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),"Marketplace overflow at "+width+"px");
      if(name)await guest.screenshot({path:__dirname+"/../test-results/dashboard/public-"+name+".png",fullPage:true,animations:"disabled"});
    };
    await checkView(true);
    await visible(guest.getByRole("link",{name:"Composted manure",exact:true}));
    await visible(guest.getByRole("link",{name:"White Fulani cow",exact:true}));
    assert.equal(await guest.locator("main .market-demo").count(),3);
    assert.doesNotMatch(await guest.locator("main").innerText(),/Authorized .*handoff|CI-EAR-TAG-FULL|Persistent CI cow/);
    await visible(guest.getByText(/₦\s*2,500 \/ bag$/));
    await visible(guest.getByText(/₦\s*480,000 \/ head$/));
    await publicScreen(390,844,"market-mobile");
    await publicScreen(320,844);
    await publicScreen(768,1024,"market-tablet");
    await publicScreen(1440,900,"market-desktop");
    const activeColors=()=>guest.getByRole("group",{name:"Listing layout"}).getByRole("button",{pressed:true}).evaluate(async button=>{
      await Promise.all(button.getAnimations().map(animation=>animation.finished));
      const {backgroundColor,color}=getComputedStyle(button);
      return [backgroundColor,color];
    });
    const selected=await activeColors();
    await click(guest,"List view");
    await checkView(false);
    assert.deepEqual(await activeColors(),selected,"Hover must preserve the selected layout’s contrasting colors");
    await visible(guest.locator("main").getByText("35 kg available",{exact:true}));
    await visible(guest.locator("main").getByText("Ask for price",{exact:true}));
    await publicScreen(1440,900,"market-list");
    await publicScreen(390,844,"market-list-mobile");
    await click(guest,"Grid view");
    await checkView(true);
    await guest.setViewportSize({width:390,height:844});
    const filtered=site+"/marketplace?category=feed";
    await category("Feed").click();
    await guest.waitForURL(filtered);
    await visible(category("Feed").and(guest.locator('[aria-current="page"]')));
    await visible(feedLink);
    assert.equal(await guest.locator("main .market-items li").count(),1);
    await publicScreen(1440,900,"market-single");
    await guest.setViewportSize({width:390,height:844});
    await feedLink.click();
    await guest.waitForURL(site+"/marketplace/"+listing.body.id+"?category=feed");
    await visible(guest.getByRole("heading",{name:"Groundnut haulms",exact:true}));
    assert.equal(await guest.getByText("Authorized CI handoff").count(),0);
    await publicScreen(320,844);
    await publicScreen(390,844,"item-mobile");
    await guest.getByRole("link",{name:"Back to marketplace",exact:true}).click();
    await guest.waitForURL(filtered);
    await visible(feedLink);
    await guest.getByRole("button",{name:"Request Groundnut haulms",exact:true}).click();
    await guest.waitForURL("**/login?marketListing="+listing.body.id);
    const access=guest.getByRole("navigation",{name:"Account access"});
    await access.getByRole("link",{name:"Create account",exact:true}).click();
    await guest.waitForURL("**/register?marketListing="+listing.body.id);
    await visible(guest.getByRole("radio",{name:/I grow crops/}));
    await checkSiteStyles(guest);
    await access.getByRole("link",{name:"Sign in",exact:true}).click();
    await guest.waitForURL("**/login?marketListing="+listing.body.id);
    await visible(guest.getByRole("heading",{name:"Welcome back",exact:true}));
    // Login and register share field labels. Do not fill the departing form.
    const loginForm=guest.locator("form").filter({has:guest.getByRole("button",{name:"Sign in",exact:true})});
    await fill(loginForm,"Phone number","08002347181");
    await fill(loginForm,"Password",password);
    const authRequest=guest.waitForResponse(r=>r.url()===site+"/api/ilms-live"&&r.request().postDataJSON()?.path==="/auth/login");
    await click(loginForm,"Sign in");
    assert.equal((await authRequest).status(),200,"marketplace handoff must submit the actual login form");
    await guest.waitForURL("**/marketplace/"+listing.body.id+"?request=1");
    await visible(guest.getByRole("heading",{name:"Groundnut haulms",exact:true}));
    await guest.getByRole("link",{name:"Review and request",exact:true}).click();
    await guest.waitForURL("**/workspace/exchange?listing="+listing.body.id);
    await visible(guest.getByRole("button",{name:"Request exchange",exact:true}));
    const engagementBefore=await api(guest,"/trade/engagements?listing_id="+listing.body.id);
    assert.equal(engagementBefore.status,200);
    assert.equal(engagementBefore.body.items.length,0,"auth handoff must not create a request");
    const newCrop=await (await browser.newContext()).newPage();
    await newCrop.goto(site+"/marketplace?category=manure");
    await newCrop.getByRole("button",{name:"Request Composted manure",exact:true}).click();
    await newCrop.waitForURL("**/login?marketListing="+manure.body.id);
    await newCrop.getByRole("navigation",{name:"Account access"}).getByRole("link",{name:"Create account",exact:true}).click();
    await newCrop.waitForURL("**/register?marketListing="+manure.body.id);
    await visible(newCrop.getByRole("heading",{name:"Create your account",exact:true}));
    await newCrop.getByRole("radio",{name:/I grow crops/}).check();
    await fill(newCrop,"Full name","Marketplace Crop Buyer");
    await fill(newCrop,"Phone number","08002347183");
    await fill(newCrop,"Password (at least 8 characters)",password);
    await newCrop.getByRole("checkbox",{name:"I have read the privacy notice."}).check();
    await click(newCrop,"Continue");
    await newCrop.waitForURL("**/onboarding?marketListing="+manure.body.id);
    await select(newCrop,"Local government area","Jos South");
    await fill(newCrop,"Community","CI crop community");
    await click(newCrop,"Go to workspace");
    await newCrop.waitForURL("**/marketplace/"+manure.body.id+"?request=1");
    await visible(newCrop.getByRole("heading",{name:"Composted manure",exact:true}));
    await newCrop.getByRole("link",{name:"Review and request",exact:true}).click();
    await newCrop.waitForURL("**/workspace/exchange?listing="+manure.body.id);
    await visible(newCrop.getByRole("button",{name:"Request exchange",exact:true}));
    const cropEngagements=await api(newCrop,"/trade/engagements?listing_id="+manure.body.id);
    assert.equal(cropEngagements.status,200);
    assert.equal(cropEngagements.body.items.length,0,"crop registration must not create a request");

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

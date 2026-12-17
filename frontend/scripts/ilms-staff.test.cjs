const test = require("node:test");
const assert = require("node:assert/strict");
const ts = require("typescript");
const fs = require("node:fs");
const modules = {};
function load(name) {
  if (modules[name]) return modules[name].exports;
  const mod = modules[name] = {exports:{}};
  const compiled=ts.transpileModule(fs.readFileSync("src/lib/ilms/"+name+".ts","utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
  new Function("require","module","exports",compiled)(p=>p.startsWith("./")?load(p.slice(2)):require(p),mod,mod.exports);
  return mod.exports;
}
const {seed,transition}=load("domain");
const {staffTransition:act,staffView:view,assertMarketAccess,staffPermissions} = load("staff");
const person=(id,role,extra={})=>({id,role,fullName:id,onboardingComplete:true,...extra});
const admin=person("admin","lpres-admin",{domainRole:"admin",permissions:["manage-organizations","manage-accounts"]});
const farmer=person("farmer","livestock-farmer");
const crop=person("crop","crop-farmer");
const partner=person("partner","market-partner",{organization:"Plateau Produce Cooperative"});
const officer=person("value","lpres-admin",{domainRole:"value",jurisdiction:["Bassa"]});

test("registry omits animals outside the assigned LGA and is not visible to market partners",()=>{
 const s=seed();
 const supervisor=person("supervisor","lpres-admin",{domainRole:"supervisor",jurisdiction:["Bassa"]});
 assert.ok(view(s,supervisor).registry.some(a=>a.id==="cow"));
 assert.ok(!view(s,supervisor).registry.some(a=>a.owner==="neighbour"||a.name==="Bukuru sheep group"));
 assert.equal(view(s,partner).registry.length,0);
});
test("organization and representative approval separately gate market access without suspending the account",()=>{
 let s=seed();
 assert.doesNotThrow(()=>assertMarketAccess(s,partner));
 s=act(s,admin,"staff.membership",{id:"fixture-cooperative",person:"partner",active:"false"});
 assert.throws(()=>assertMarketAccess(s,partner),/suspended/i);
 assert.equal(s.users.find(u=>u.id==="partner").enabled,true);
 s=act(s,admin,"staff.membership",{id:"fixture-cooperative",person:"partner",active:"true"});
 assert.doesNotThrow(()=>assertMarketAccess(s,partner));
 s=act(s,admin,"staff.organization.status",{id:"fixture-cooperative",status:"Suspended",reason:"Pending institutional review"});
 assert.throws(()=>assertMarketAccess(s,partner),/suspended/i);
 assert.throws(()=>act(s,admin,"staff.membership",{id:"fixture-cooperative",person:"partner",active:"true"}),/approve/i);
});
test("only statewide administrators can delegate permissions they hold",()=>{
 let s=seed();
 s.users.push({id:"second-admin",role:"admin",name:"Second officer",area:"Bassa",farm:"L-PRES",enabled:true});
 const target=person("second-admin","lpres-admin",{domainRole:"admin",jurisdiction:["Bassa"]});
 assert.throws(()=>act(s,admin,"staff.permissions",{id:target.id,permission:"manage-staff-permissions",active:"true"}),/permissions you hold/i);
 s=act(s,admin,"staff.permissions",{id:target.id,permission:"manage-organizations",active:"true"});
 assert.ok(staffPermissions(s,target).includes("manage-organizations"));
 assert.throws(()=>act(s,{...admin,jurisdiction:["Bassa"]},"staff.permissions",{id:target.id,permission:"manage-organizations",active:"false"}),/statewide/i);
 s=act(s,admin,"staff.permissions",{id:target.id,permission:"manage-organizations",active:"false"});
 assert.equal(staffPermissions(s,target).length,0);
});
test("only the participants and assigned officer can follow a reported transaction",()=>{
 let s=transition(seed(),"farmer","request",{id:"feed",quantity:"2"});
 const exchange=s.exchanges[0].id;
 assert.throws(()=>act(s,partner,"staff.complaint.create",{listing:"feed",exchange,category:"Other",detail:"Not my request"}),/participant/i);
 s=act(s,farmer,"staff.complaint.create",{listing:"feed",exchange,category:"Exchange disagreement",detail:"Collection details changed"});
 const id=view(s,farmer).complaints[0].id;
 assert.equal(view(s,partner).complaints.length,0);
 assert.equal(view(s,crop).complaints.length,0);
 s=act(s,officer,"staff.complaint.review",{id,event:"request-reply",note:"Please explain the arrangement."});
 assert.equal(view(s,crop).complaints.length,1);
 s=act(s,crop,"staff.complaint.reply",{id,note:"Proposed pickup at the original point."});
 s=act(s,officer,"staff.complaint.review",{id,event:"resolved",note:"Participant confirmed updated arrangements."});
 assert.equal(view(s,farmer).complaints[0].state,"Resolved");
 assert.equal(view(s,farmer).complaints[0].replies.length,3);
});

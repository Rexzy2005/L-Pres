const test = require("node:test");
const assert = require("node:assert/strict");
const ts = require("typescript");
const fs = require("node:fs");
const cache = {};
function load(name) {
  if (cache[name]) return cache[name].exports;
  const mod = cache[name] = {exports:{}};
  const compiled=ts.transpileModule(fs.readFileSync("src/lib/ilms/"+name+".ts","utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
  new Function("require","module","exports",compiled)((p)=>p.startsWith("./")?load(p.slice(2)):require(p),mod,mod.exports);
  return mod.exports;
}
const {seed}=load("domain");
const {operationTransition:t,operationView:v}=load("operations");
test("only in-area supervisors verify practitioners and public directory omits credentials",()=>{
 let s=t(seed(),"health","ops.vetSubmit",{name:"Review Vet",practice:"Training Clinic",contact:"08000000000",credential:"REVIEW-1"});
 const id=v(s,"health").vets[0].id;
 assert.equal(v(s,"farmer").vets.length,0);
 assert.throws(()=>t(s,"health","ops.vetReview",{id,status:"Verified",note:"Reviewed"}),/cannot/i);
 s=t(s,"supervisor","ops.vetReview",{id,status:"Verified",note:"Reviewed"});
 assert.equal(v(s,"farmer").vets[0].status,"Verified");
 assert.equal(v(s,"farmer").vets[0].credential,"");
 assert.equal(v(s,"partner").vets.length,0);
});
test("extension workers can refer only assigned health reports",()=>{
 const data=seed();
 const report={animal:"cow",detail:"Test observation",affected:"1",deaths:"0",onset:"2020-01-01",severity:"Routine",attachmentMime:"application/pdf",attachmentName:"support.pdf",attachment:"data:application/pdf;base64,JVBERi0xLjcK"};
 assert.throws(()=>t(data,"farmer","ops.report",{...report,attachment:"data:application/pdf;base64,QUJDRA=="}),/file type/i);
 const s=t(data,"farmer","ops.report",report);
 const id=v(s,"farmer").health[0].id;
 assert.equal(v(s,"partner").health.length,0);
 const next=t(s,"extension","ops.health",{id,event:"Refer to animal health",reviewer:"health",note:"Review requested"});
 assert.equal(v(next,"health").health[0].stage,"Referred");
 assert.equal(v(next,"health").health[0].info.attachment.name,"support.pdf");
 assert.match(next.notifications.find(n=>n.to==="health").text,/referred/i);
});
test("field tasks and assisted registrations preserve scope and officer attribution",()=>{
 let s=t(seed(),"extension","ops.fieldTask",{farmer:"farmer",title:"Follow-up visit",due:"2099-01-01"});
 const id=v(s,"extension").tasks[0].id;
 assert.throws(()=>t(s,"farmer","ops.fieldComplete",{id,note:"Not authorized"}),/cannot/i);
 s=t(s,"extension","ops.fieldComplete",{id,note:"Visit completed"});
 assert.equal(v(s,"extension").tasks[0].outcome,"Visit completed");
 s=t(s,"extension","ops.intake",{name:"Training Farmer",farm:"Training Farm",species:"Cattle"});
 const intake=v(s,"extension").intakes[0].id;
 assert.throws(()=>t(s,"extension","ops.intakeComplete",{id:intake,farmer:"partner"}),/assigned farmer/i);
 s=t(s,"extension","ops.intakeComplete",{id:intake,farmer:"farmer"});
 assert.equal(v(s,"extension").intakes[0].stage,"Completed");
 assert.equal(s.audit[0].actor,"extension");
});

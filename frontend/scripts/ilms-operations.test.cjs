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
const {seed,population}=load("domain");
const {custodyTransition:c,custodyView:cv}=load("custody");
const {operationTransition:t,operationView:v}=load("operations");
test("custody acceptance is recipient-only, consumes code, and preserves total population and both audit records",()=>{
 let s=c(seed(),"neighbour","custody.code",{});
 const code=cv(s,"neighbour").code;
 assert.ok(code);assert.equal(cv(s,"farmer").code,undefined);
 s=c(s,"farmer","custody.offer",{animal:"cow",code});
 const id=cv(s,"neighbour").offers[0].id;
 assert.equal(cv(s,"neighbour").code,undefined);
 assert.throws(()=>c(s,"farmer","custody.accept",{id}),/receiving/i);
 const original=population(s.animals);
 s=c(s,"neighbour","custody.accept",{id});
 assert.equal(population(s.animals),original);
 assert.equal(s.animals.find(a=>a.id==="cow").state,"transferred");
 assert.equal(s.animals.find(a=>a.owner==="neighbour"&&a.tag==="IL-024").state,"active");
 assert.equal(cv(s,"partner").offers.length,0);
 assert.equal(s.records.filter(r=>r.note.includes("custody")).length,1);
});
test("supports professional review, authorized referral and scoped response",()=>{
 let s=t(seed(),"farmer","ops.report",{animal:"cow",detail:"Uneven gait",onset:"2026-12-15",severity:"Routine",affected:"1",deaths:"0"});
 const id=s.cases[0].id;
 assert.equal(v(s,"partner").health.length,0);
 assert.throws(()=>t(s,"extension","ops.health",{id,event:"Professional assessment",note:"Not authorized"}),/cannot/i);
 s=t(s,"health","ops.health",{id,event:"Start review"});
 s=t(s,"health","ops.health",{id,event:"Refer to extension",worker:"extension",note:"Arrange a follow-up."});
 s=t(s,"extension","ops.health",{id,event:"Field observation",note:"Visit recorded."});
 s=t(s,"health","ops.health",{id,event:"Close report",note:"Follow-up completed."});
 assert.equal(v(s,"farmer").health[0].stage,"Closed");
 assert.ok(v(s,"extension").health[0].info.history.some(h=>h.event==="Field observation"));
});
test("approval, publication, targeting and acknowledgment are separate",()=>{
 let s=t(seed(),"health","ops.draft",{kind:"advisory",area:"Bassa",species:"Cattle",title:"Follow-up notice",detail:"Observe and report",source:"Fictional veterinary bulletin",severity:"Watch",guidance:"Contact your assigned officer."});
 const id=s.notices[0].id;
 assert.equal(v(s,"farmer").notices.length,0);
 assert.throws(()=>t(s,"supervisor","ops.notice",{id,event:"Publish"}),/approve/i);
 s=t(s,"supervisor","ops.notice",{id,event:"Approve"});
 s=t(s,"supervisor","ops.notice",{id,event:"Publish"});
 assert.equal(v(s,"neighbour").notices.length,0);
 assert.equal(v(s,"farmer").notices[0].acknowledged,false);
 s=t(s,"farmer","ops.notice",{id,event:"Acknowledge"});
 assert.equal(v(s,"supervisor").notices[0].acknowledgedCount,1);
 assert.equal(s.notifications[0].read,false);
});

test("only exchange participants can access contextual messages; sent and read are distinct",()=>{
 const {transition}=load("domain");
 const {communicate:m,conversationView:threads}=load("communications");
 let s=transition(seed(),"farmer","request",{id:"feed",quantity:"2"});
 const ref=s.exchanges[0].id;
 assert.throws(()=>m(s,"partner","trade.message",{id:ref,detail:"Not a participant"}),/not available/i);
 s=m(s,"farmer","trade.message",{id:ref,detail:"Can you confirm availability?"});
 const thread=threads(s,"crop").find(x=>x.id==="exchange:"+ref);
 assert.equal(thread.unread,1);
 assert.equal(threads(s,"partner").length,0);
 s=m(s,"crop","conversation.read",{context:thread.id});
 assert.equal(threads(s,"crop").find(x=>x.id===thread.id).unread,0);
 assert.equal(s.notifications[0].read,false);
});

test("group transfer moves only the approved unidentified quantity",()=>{
 let s=c(seed(),"neighbour","custody.code",{});
 const code=cv(s,"neighbour").code;
 assert.throws(()=>c(s,"farmer","custody.offer",{animal:"goats",code,quantity:"13"}),/quantity/i);
 s=c(s,"farmer","custody.offer",{animal:"goats",code,quantity:"3"});
 const transfer=cv(s,"neighbour").offers[0];
 s=c(s,"neighbour","custody.accept",{id:transfer.id});
 assert.equal(s.animals.find(a=>a.id==="goats").untagged,9);
 assert.equal(s.animals.find(a=>a.owner==="neighbour"&&a.species==="Goats").untagged,3);
 assert.equal(population(s.animals),population(seed().animals));
});

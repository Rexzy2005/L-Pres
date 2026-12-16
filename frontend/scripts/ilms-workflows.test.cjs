const test=require("node:test");
const assert=require("node:assert/strict");
const ts=require("typescript");
const fs=require("node:fs");
const m={exports:{}};
new Function("module","exports",ts.transpileModule(fs.readFileSync("src/lib/ilms/domain.ts","utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText)(m,m.exports);
const {seed,transition:t,view:v,population}=m.exports;
test("identifying grouped livestock preserves headcount; invalid writes preserve input",()=>{
 const s=seed();const a=t(s,"farmer","animal",{mode:"Identify in group",group:"goats",name:"Teg",tag:"DEMO-G1"});
 assert.equal(population(a.animals),population(s.animals));
 assert.equal(a.animals.find(x=>x.id==="goats").untagged,11);
 assert.throws(()=>t(a,"farmer","record",{kind:"Mortality",animal:"goats",quantity:"12"}),/not enough/i);
 assert.equal(a.animals.find(x=>x.id==="goats").untagged,11);
 const b=t(a,"farmer","record",{kind:"Birth",animal:"goats",quantity:"2"});
 assert.equal(population(b.animals),population(a.animals)+2);
});
test("feed and finance share one event; rejected consumption does not change stock",()=>{
 const a=t(seed(),"farmer","record",{kind:"Feed purchase",quantity:"10",amount:"2500"});
 const b=t(a,"farmer","record",{kind:"Feeding",animal:"cow",quantity:"5"});
 assert.equal(b.feed.farmer,45);
 assert.equal(b.records.find(x=>x.amount===2500).quantity,10);
 assert.throws(()=>t(b,"farmer","record",{kind:"Feeding",animal:"cow",quantity:"46"}),/not enough/i);
});
test("health report reaches officer and a supervisor-published advisory is targeted",()=>{
 let s=t(seed(),"farmer","report",{animal:"cow",detail:"Reduced appetite on morning visit"});
 const c=s.cases[0].id;
 assert.equal(v(s,"health").cases.length,1);
 assert.equal(v(s,"partner").cases.length,0);
 assert.throws(()=>t(s,"extension","case",{id:c,stage:"Closed"}),/officer/i);
 s=t(s,"health","case",{id:c,stage:"In review"});
 s=t(s,"health","case",{id:c,stage:"Closed",note:"Demo review completed"});
 s=t(s,"health","notice",{area:"Bassa",species:"Cattle",title:"Demo notice",detail:"Contact your assigned officer",source:"Fixture bulletin"});
 assert.equal(v(s,"farmer").notices.length,0);
 assert.throws(()=>t(s,"health","publish",{id:s.notices[0].id}),/cannot/i);
 s=t(s,"supervisor","publish",{id:s.notices[0].id});
 assert.equal(v(s,"farmer").notices.length,1);
 assert.equal(v(s,"neighbour").notices.length,0);
});
test("exchange owners control handoffs and completing two actions cannot consume twice",()=>{
 let s=t(seed(),"farmer","request",{id:"feed",quantity:"6"});const e=s.exchanges[0].id;
 assert.equal(v(s,"crop").exchanges[0].id,e);
 assert.throws(()=>t(s,"farmer","exchange",{id:e,state:"Accepted"}),/owner/i);
 s=t(s,"crop","exchange",{id:e,state:"Accepted"});
 s=t(s,"crop","exchange",{id:e,state:"Completed"});
 assert.equal(s.listings.find(x=>x.id==="feed").quantity,34);
 assert.throws(()=>t(s,"crop","exchange",{id:e,state:"Completed"}),/accept/i);
});
test("partner interest is separate from a sale",()=>{
 let s=t(seed(),"farmer","listing",{resource:"Livestock",animal:"cow",title:"Available cattle"});
 let n=population(s.animals);let l=s.listings[0].id;
 s=t(s,"partner","request",{id:l,quantity:"1"});
 assert.equal(v(s,"farmer").exchanges.length,1);
 assert.equal(population(s.animals),n);
});
test("GPS signals persist; boundary events deduplicate and another role cannot read fixes",()=>{
 let s=t(seed(),"farmer","ping",{id:"gps",scenario:"Outside"});
 s=t(s,"farmer","ping",{id:"gps",scenario:"Outside"});
 assert.equal(s.devices[0].points.length,3);
 assert.equal(s.incidents.length,1);
 assert.equal(v(s,"partner").devices.length,0);
 s=t(s,"farmer","recover",{id:s.incidents[0].id});
 assert.equal(s.incidents[0].state,"Recovered");
});
test("extension visit and linked messages cross workspaces",()=>{
 let s=t(seed(),"farmer","support",{detail:"Request demo visit"});
 s=t(s,"extension","visit",{id:s.support[0].id,state:"Scheduled",note:"Demo follow-up arranged."});
 s=t(s,"extension","message",{to:"farmer",detail:"Your visit was scheduled"});
 assert.equal(v(s,"farmer").support[0].state,"Scheduled");
 assert.equal(v(s,"farmer").messages.length,1);
 assert.throws(()=>t(s,"partner","message",{to:"farmer",detail:"Unlinked contact"}),/require/i);
});

test("same-species group transfers preserve population and rejects mixed groups",()=>{
 let s=t(seed(),"farmer","animal",{mode:"Group",name:"South goat group",species:"Goats",quantity:"2"});
 const target=s.animals.find(a=>a.name==="South goat group").id,n=population(s.animals);
 s=t(s,"farmer","transfer",{source:"goats",target,quantity:"3"});
 assert.equal(population(s.animals),n);
 assert.equal(s.animals.find(a=>a.id===target).untagged,5);
 assert.throws(()=>t(s,"farmer","transfer",{source:"goats",target:"cow",quantity:"1"}),/two groups/i);
});
test("security permission is separate from supervision and partner access",()=>{
 const s=seed();
 assert.equal(v(s,"security").devices[0].id,"gps");
 assert.equal(v(s,"supervisor").devices.length,0);
 assert.equal(v(s,"neighbour").devices.length,0);
 assert.throws(()=>t(s,"partner","ping",{id:"gps",scenario:"Outside"}),/cannot/i);
});

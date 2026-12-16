const test = require("node:test");
const assert = require("node:assert/strict");
const ts = require("typescript");
const fs = require("node:fs");
const m = {exports:{}};
new Function("module","exports",ts.transpileModule(fs.readFileSync("src/components/ilms/tracking/tracking-domain.ts","utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText)(m,m.exports);
const { initialTracking, locationHistory, applyTracking, scopeTracking, isReportedMissing } = m.exports;
const at = "2026-12-16T09:30:00.000Z";
const profiles = [
  {id:"farmer",role:"farmer",enabled:true},
  {id:"neighbour",role:"farmer",enabled:true},
  {id:"security",role:"security",enabled:true},
  {id:"unassigned",role:"security",enabled:true},
  {id:"partner",role:"partner",enabled:true},
  {id:"extension",role:"extension",enabled:true},
];
const animals = [
  {id:"cow",owner:"farmer",name:"Karu",tag:"001",untagged:0,state:"active"},
  {id:"goat",owner:"farmer",name:"Yelwa",tag:"002",untagged:0,state:"active"},
  {id:"sheep",owner:"farmer",name:"Jol sheep",tag:"",untagged:10,state:"active"},
  {id:"second",owner:"neighbour",name:"Dara",tag:"004",untagged:0,state:"active"},
];
function fresh() {
  return { ...initialTracking(at), users:profiles.map(x=>({...x})), animals:animals.map(x=>({...x})), incidents:[],
     listings:[{animal:"sheep",resource:"Livestock",available:true}], assignments:{farmer:"extension"} };
}
function act(state,actor,action,input) {
  let count=0;
  const notifications=[];
  applyTracking(state,{actor,action,input,now:()=>at,id:()=>action+"-"+ ++count,notify:(id,text)=>notifications.push([id,text])});
  return notifications;
}
test("location selection rejects malformed fixes, retains the latest valid fix, and deduplicates retries",()=>{
  const [{points}]=fresh().devices;
  const latest=locationHistory([...points,...points,{at:"2026-12-17T00:00:00.000Z",latitude:100,longitude:8},{at:"bad",latitude:9,longitude:8}]);
  assert.equal(latest.length,4); assert.equal(latest[0].at,at);
});
test("private location needs ownership or an explicit scope that grants precision",()=>{
  const s=fresh();
  assert.equal(scopeTracking(s,"farmer").devices.length,1);
  assert.equal(scopeTracking(s,"security").devices.length,1);
  ["unassigned","neighbour","partner","extension"].forEach(actor=>assert.deepEqual(scopeTracking(s,actor).devices,[]));
  s.trackingScopes.security.canSeePrecise=false;
  assert.deepEqual(scopeTracking(s,"security").devices,[]);
});
test("activation is account-bound and requires an individually tagged animal",()=>{
  const s=fresh();
  assert.throws(()=>act(s,"neighbour","pair",{animal:"second",activation:"IL-2184"}),/unavailable/i);
  assert.throws(()=>act(s,"farmer","pair",{animal:"goat",activation:"IL-TK-2184"}),/unavailable/i);
  assert.throws(()=>act(s,"farmer","pair",{animal:"sheep",activation:"IL-2184"}),/individually/i);
  act(s,"farmer","pair",{animal:"goat",activation:"IL-2184"});
  assert.equal(s.devices[1].points.length,0);
  assert.throws(()=>act(s,"farmer","pair",{animal:"goat",activation:"IL-2184"}),/already/i);
});
test("a reassignment retains past fixes only with their original animal",()=>{
  const s=fresh();
  act(s,"farmer","reassign-tracker",{animal:"goat",id:"gps"});
  assert.equal(s.devices[0].detachedAt,at);assert.equal(s.devices[0].animal,"cow");assert.equal(s.devices[0].points.length,4);
  assert.equal(s.devices[1].animal,"goat");assert.deepEqual(s.devices[1].points,[]);assert.equal(s.devices[1].connection,"unknown");
});
test("missing livestock reports suspend new availability, preserve inventory, and reach assigned roles",()=>{
  const s=fresh();
  assert.throws(()=>act(s,"farmer","missing",{animal:"sheep",quantity:"20",details:"Last seen at morning count."}),/whole number/i);
  const input={animal:"sheep",quantity:"2",details:"Last seen at morning count."};
  const events=act(s,"farmer","missing",input);
  assert.equal(s.animals[2].untagged,10);assert.equal(s.listings[0].available,false);
  assert.equal(isReportedMissing(s,"sheep"),true);assert.equal(s.incidents[0].quantity,2);
  assert.deepEqual(events.map(x=>x[0]),["security","extension"]);
  assert.throws(()=>act(s,"farmer","missing",input),/already/i);
  assert.equal(scopeTracking(s,"extension").incidents.length,1);
  assert.throws(()=>act(s,"unassigned","recover",{id:s.incidents[0].id}),/not available/i);
  act(s,"security","recover",{id:s.incidents[0].id});
  assert.equal(isReportedMissing(s,"sheep"),false);assert.equal(s.listings[0].available,false);
});

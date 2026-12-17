const test = require("node:test");
const assert = require("node:assert/strict");
const ts = require("typescript");
const fs = require("node:fs");
const m = {exports:{}};
new Function("module","exports",ts.transpileModule(fs.readFileSync("src/components/ilms/tracking/tracking-domain.ts","utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText)(m,m.exports);
const { initialTracking, locationHistory, applyTracking, scopeTracking, isReportedMissing, supportedTrackingEvents, isInsideBoundary } = m.exports;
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

test("mock boundaries validate coordinates, calculate distance and honor device capability and access",()=>{
  const s=fresh(), input={id:"gps",name:"North paddock",latitude:"9.8272",longitude:"8.9021",metres:"150",enabled:"true"};
  assert.throws(()=>act(s,"security","boundary-save",input),/active trackers/i);
  assert.throws(()=>act(s,"farmer","boundary-save",{...input,latitude:""}),/coordinates/i);
  act(s,"farmer","boundary-save",input);
  const [b]=scopeTracking(s,"farmer").trackingBoundaries;
  assert.equal(isInsideBoundary({latitude:9.8272,longitude:8.9021},b),true);
  assert.equal(isInsideBoundary({latitude:9.9,longitude:8.9021},b),false);
  assert.deepEqual(scopeTracking(s,"extension").trackingBoundaries,[]);
  assert.deepEqual(scopeTracking(s,"unassigned").trackingBoundaries,[]);
  s.trackingScopes.security.canSeePrecise=false;
  assert.deepEqual(scopeTracking(s,"security").trackingBoundaries,[]);
  act(s,"farmer","boundary-remove",{id:"gps"});
  assert.deepEqual(s.trackingBoundaries,[]);
});
test("supported device events do not reinterpret gate detections as boundary exits",()=>{
 const d=fresh().devices[0];
 d.events=[{id:"exit",kind:"gate-exit",at},{id:"zone",kind:"boundary-exit",at},{id:"battery",kind:"battery-low",at},{id:"offline",kind:"offline",at}];
 assert.deepEqual(supportedTrackingEvents(d).map(e=>e.id),["zone","offline"]);
 d.capabilities={coordinates:false,siteEvents:true,battery:false};
 assert.deepEqual(supportedTrackingEvents(d).map(e=>e.id),["exit"]);
});
test("assigned staff can post scoped incident updates; closing without recovery does not mark an animal recovered",()=>{
 const s=fresh();
 assert.throws(()=>act(s,"farmer","missing",{animal:"cow",details:"Not in the paddock.",observedAt:"2027-01-01T09:00:00Z"}),/future/i);
 act(s,"farmer","missing",{animal:"cow",details:"Not in the paddock.",observedAt:"2026-12-16T08:00:00+01:00"});
 const id=s.incidents[0].id;
 assert.equal(s.incidents[0].observedAt,"2026-12-16T07:00:00.000Z");
 assert.throws(()=>act(s,"partner","incident-update",{id,note:"Link"}),/not available/i);
 act(s,"extension","incident-update",{id,note:"Visited the collection point."});
 assert.throws(()=>act(s,"extension","recover",{id,outcome:"recovered"}),/not available/i);
 act(s,"security","recover",{id,outcome:"not-recovered",note:"Referred to the designated security contact."});
 assert.equal(s.incidents[0].state,"Closed");
 assert.equal(isReportedMissing(s,"cow"),true);
 assert.deepEqual(s.incidents[0].timeline.map(x=>x.kind),["reported","update","resolved"]);
 assert.equal(s.animals[0].state,"active");
 assert.throws(()=>act(s,"extension","incident-reopen",{id,note:"More information"}),/not available/i);
 act(s,"farmer","incident-reopen",{id,note:"The animal was seen near the holding area."});
 assert.equal(s.incidents[0].state,"Open");
 act(s,"farmer","recover",{id,outcome:"recovered"});
 assert.equal(isReportedMissing(s,"cow"),false);
 assert.deepEqual(s.incidents[0].timeline.slice(-2).map(x=>x.kind),["reopened","resolved"]);
});

const { test } = require("node:test");
const assert = require("node:assert/strict");
const ts = require("typescript");
const fs = require("node:fs");
require.extensions[".ts"] = (module,filename) => {
  const source = fs.readFileSync(filename,"utf8");
  module._compile(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,filename);
};
const { seed, transition } = require("../src/lib/ilms/domain.ts");
const { exchangeTransition: act, tradeView, reconcileTrade, initializeTrade } = require("../src/lib/ilms/exchange-domain.ts");
const initial = () => initializeTrade(seed());

test("a feed exchange preserves quantity on request, releases cancellation and records a completed exchange once", () => {
  let s=initial();const before=s.listings.find(l=>l.id==="feed").quantity;
  s=act(s,"farmer","trade.request",{id:"feed",quantity:"10"});
  const id=s.exchanges[0].id;
  s=act(s,"crop","trade.requestStatus",{id,state:"Accepted"});
  assert.equal(tradeView(s,"neighbour").listings.find(l=>l.id==="feed").reserved,10);
  s=act(s,"farmer","trade.requestStatus",{id,state:"Cancelled"});
  assert.equal(tradeView(s,"neighbour").listings.find(l=>l.id==="feed").reserved,0);
  s=act(s,"farmer","trade.request",{id:"feed",quantity:"10",terms:"Collection on Tuesday"});
  const q=s.exchanges[0].id;
  s=act(s,"crop","trade.requestStatus",{id:q,state:"Accepted"});
  s=act(s,"crop","trade.requestStatus",{id:q,state:"Completed",quantity:"8"});
  assert.equal(s.listings.find(l=>l.id==="feed").quantity,before-8);
  const stock=s.feed.farmer;
  s=act(s,"farmer","trade.record",{id:q,amount:"800"});
  assert.equal(s.feed.farmer,stock+8);
  assert.throws(()=>act(s,"farmer","trade.record",{id:q,amount:"800"}),/twice/);
});

test("institutional market is scoped and a confirmed partial sale conserves both inventory and available quantity", () => {
  let s=initial();
  assert.equal(tradeView(s,"crop").listings.some(l=>l.resource==="Livestock"),false);
  assert.equal(tradeView(s,"partner").animals.length,0);
  const before=s.animals.find(x=>x.id==="goats").untagged;
  assert.throws(()=>act(s,"crop","trade.request",{id:"market-goats",quantity:"1"}),/different participant/);
  s=act(s,"partner","trade.request",{id:"market-goats",quantity:"2"});
  const id=s.exchanges[0].id;
  s=act(s,"farmer","trade.requestStatus",{id,state:"Accepted"});
  assert.equal(s.animals.find(x=>x.id==="goats").untagged,before);
  s=act(s,"farmer","trade.requestStatus",{id,state:"Completed",quantity:"2",amount:"128000",paid:"64000"});
  assert.equal(s.animals.find(x=>x.id==="goats").untagged,before-2);
  assert.equal(s.listings.find(l=>l.id==="market-goats").quantity,2);
  assert.equal(s.records[0].amount,64000);
  assert.match(s.records[0].note,/outstanding ₦64000/);
});

test("historical exchange requests remain scoped after a listing is exhausted", () => {
  let s=initial();
  const qty=String(s.listings.find(x=>x.id==="feed").quantity);
  s=act(s,"farmer","trade.request",{id:"feed",quantity:qty});
  const id=s.exchanges[0].id;
  s=act(s,"crop","trade.requestStatus",{id,state:"Accepted"});
  s=act(s,"crop","trade.requestStatus",{id,state:"Completed",quantity:qty});
  assert.equal(tradeView(s,"farmer").listings.find(l=>l.id==="feed").available,false);
  assert.equal(tradeView(s,"neighbour").listings.some(l=>l.id==="feed"),false);
});

test("off-platform sales reconcile advertised quantities and release invalid reservations", () => {
  let s=initial();
  s=act(s,"partner","trade.request",{id:"market-goats",quantity:"4"});
  s=act(s,"farmer","trade.requestStatus",{id:s.exchanges[0].id,state:"Accepted"});
  const before=s.animals.find(x=>x.id==="goats").untagged;
  s=reconcileTrade(transition(s,"farmer","record",{animal:"goats",kind:"Sale",quantity:String(before-1)}));
  assert.equal(s.listings.find(x=>x.id==="market-goats").quantity,1);
  assert.equal(s.exchanges[0].state,"Cancelled");
});

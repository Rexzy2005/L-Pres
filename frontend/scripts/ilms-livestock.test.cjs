const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const ts = require("typescript");

const original = require.extensions[".ts"];
require.extensions[".ts"] = (module, path) => {
  const source = fs.readFileSync(path, "utf8");
  module._compile(ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  }}).outputText, path);
};
const { seed, view, population } = require("../src/lib/ilms/domain.ts");
const {
  accountTotals, livestockTransition, localToday, scopedLivestockDetail,
} = require("../src/lib/ilms/livestock.ts");
if (original) require.extensions[".ts"] = original;
else delete require.extensions[".ts"];

function run(s, action, input, actor="farmer"){
  return livestockTransition(s, actor, "livestock:"+action, input);
}
const farmView = (s, actor="farmer") => {
  const data=view(s,actor);
  return {...data,livestockDetail:scopedLivestockDetail(s,data)};
};

test("Group identification conserves population while new arrivals increase it once",()=>{
  const start=seed();
  const count=population(farmView(start).animals);
  const identified=run(start,"register",{mode:"Individual",group:"goats",name:"Noma",token:"one"});
  assert.equal(population(farmView(identified).animals), count);
  assert.equal(identified.animals.find(a=>a.id==="goats").untagged,11);
  const arrival=run(identified,"register",{mode:"Individual",group:"goats",groupPurpose:"new",name:"Tuma",token:"two"});
  assert.equal(population(farmView(arrival).animals),count+1);
  assert.equal(arrival.animals.find(a=>a.id==="goats").untagged,11);
  assert.equal(run(arrival,"register",{mode:"Individual",group:"goats",groupPurpose:"new",name:"Tuma",token:"two"}),arrival);
});

test("A completed sale changes inventory and tracks cash and outstanding totals in exact minor units",()=>{
  const start=seed();
  const input={activity:"Livestock sale",effective:localToday(), animal:"cow",quantity:"1",total:"100.01",payment:"partial",paid:"30.03"};
  assert.throws(()=>run(start,"record",input),/sale is complete/);
  const after=run(start,"record",{...input,completed:"yes"});
  const own=farmView(after);
  assert.equal(after.animals.find(a=>a.id==="cow").state,"sold");
  assert.equal(population(own.animals),12);
  assert.deepEqual(accountTotals(own.records,own.livestockDetail),{income:3003,expense:0,receivable:6998,payable:0});
  assert.deepEqual(farmView(after,"neighbour").livestockDetail.records,{});
});

test("Feed stays in its own unit and rejects negative stock without effects",()=>{
  const start=seed();
  const s=run(start,"record",{activity:"Feed purchase",effective:localToday(),stock:"new",stockName:"Soy mash",unit:"bags",quantity:"3",total:"8000",payment:"open"});
  const product=s.livestockDetail.stocks[0];
  assert.equal(product.unit,"bags");
  assert.equal(product.quantity,3);
  assert.equal(s.feed.farmer,start.feed.farmer);
  const base={activity:"Feeding",effective:localToday(),animal:"goats",stock:product.id};
  assert.throws(()=>run(s,"record",{...base,quantity:"4"}),/Not enough stock/);
  const after=run(s,"record",{...base,quantity:"2"});
  assert.equal(after.livestockDetail.stocks[0].quantity,1);
  assert.equal(accountTotals(farmView(after).records,farmView(after).livestockDetail).payable,800000);
});

test("Ordinary users cannot mutate another owner's stock or records",()=>{
  const s=seed();
  assert.throws(()=>run(s,"record",{activity:"Mortality",effective:localToday(),animal:"cow"},"crop"),/farm owner/);
  assert.throws(()=>run(s,"record",{activity:"Death",effective:localToday(),animal:"cow",quantity:"1"},"neighbour"),/eligible animal/);
});

test("Past activity dates and auditable note amendments remain separate from recorded time",()=>{
  const s=run(seed(),"record",{activity:"Weight",effective:"2026-01-01",animal:"cow",quantity:"106.025",note:"Before feeding"});
  const id=s.records[0].id;
  const after=run(s,"correct-note",{id,note:"After feeding",reason:"Corrected field note"});
  assert.equal(after.records[0].note,"Before feeding");
  assert.equal(after.livestockDetail.records[id].effective,"2026-01-01");
  assert.equal(after.livestockDetail.records[id].corrections[0].note,"After feeding");
});

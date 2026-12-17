const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const ts=require("typescript");
const old=require.extensions[".ts"];
require.extensions[".ts"]=(module,path)=>{
 const text=fs.readFileSync(path,"utf8");
 module._compile(ts.transpileModule(text,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,path);
};
const { seed,view }=require("../src/lib/ilms/domain.ts");
const { scopedLivestockDetail,livestockTransition,localToday }=require("../src/lib/ilms/livestock.ts");
const { buildReport,reportCsv,reportError,reportTransition,scopeReportEvidence,safeCsv }=require("../src/lib/ilms/reports.ts");
if(old)require.extensions[".ts"]=old;else delete require.extensions[".ts"];

const ownScope=owner=>owner==="farmer";
const query={type:"activity",area:"",from:"",to:"",evidence:""};
function snapshot(s,actor="farmer",scope=ownScope){
 const v=view(s,actor);
 v.animals=v.animals.filter(a=>scope(a.owner));
 v.records=v.records.filter(r=>scope(r.owner));
 return {...v,livestockDetail:scopedLivestockDetail(s,v),reportEvidence:scopeReportEvidence(s,v)};
}

test("profile verification does not verify a specific record; scope and reviewer checks apply",()=>{
 const start=seed();
 start.operations={verified:{farmer:"FARM-REF"}};
 const original=buildReport(snapshot(start),query);
 assert.equal(original.stats.find(x=>x.label==="Verified records").value,0);
 assert.throws(()=>reportTransition(start,"farmer","report.verify",{id:"entry",reference:"Field evidence"},ownScope),/authorized/i);
 assert.throws(()=>reportTransition(start,"supervisor","report.verify",{id:"entry",reference:"Field evidence"},()=>false),/outside/i);
 const reviewed=reportTransition(start,"supervisor","report.verify",{id:"entry",reference:"Visit 14"},ownScope);
 const report=buildReport(snapshot(reviewed),{...query,evidence:"verified"});
 assert.equal(report.stats.find(x=>x.label==="Verified records").value,1);
 assert.match(reportCsv(report,query),/Institutionally verified,|Institutionally verified"/);
 assert.match(reportCsv(report,query),/Visit 14/);
 assert.match(reviewed.audit[0].event,/Verified specific farm record/);
 const edited=livestockTransition(reviewed,"farmer","livestock:correct-note",{id:"entry",note:"Corrected observation",reason:"Review again"});
 assert.equal(buildReport(snapshot(edited),{...query,evidence:"verified"}).rows.length,0);
});

test("population deduplicates group tags and calls out a current snapshot with dated movements",()=>{
 let s=seed();
 s=livestockTransition(s,"farmer","livestock:register",{mode:"Individual",group:"goats",name:"Noma"});
 const report=buildReport(snapshot(s),{...query,type:"population",from:"2020-01-01",to:"2020-01-31"});
 assert.equal(report.stats.find(x=>x.label==="Current active head").value,13);
 assert.equal(report.rows.length,0);
 assert.match(report.note,/not a historical balance/);
 assert.ok(!report.summaryRows.some(row=>row[0]==="Sheep"));
});

test("financial report preserves actual payment amounts and does not invent legacy settlement",()=>{
 const s=livestockTransition(seed(),"farmer","livestock:record",{activity:"Livestock sale",animal:"cow",effective:localToday(),
  completed:"yes",quantity:"1",total:"100.01",payment:"partial",paid:"30.03"});
 const report=buildReport(snapshot(s),{...query,type:"finance"});
 assert.deepEqual(report.summaryRows.find(r=>r[0]==="Received"),["Received",30.03]);
 assert.deepEqual(report.summaryRows.find(r=>r[0]==="Outstanding to receive"),["Outstanding to receive",69.98]);
 assert.deepEqual(report.summaryRows.find(r=>r[0]==="Transaction value with unknown settlement"),["Transaction value with unknown settlement",12500]);
});

test("institution export is auditable and summary cannot leak notes, reviewer references, subject or other areas",()=>{
 const s=reportTransition(seed(),"supervisor","report.verify",{id:"entry",reference:"Private evidence"},ownScope);
 const scoped=snapshot(s,"supervisor");
 const selected={...query,type:"feed",area:"Bassa"};
 const exported=reportCsv(buildReport(scoped,selected,true),selected);
 assert.ok(!/Private evidence|Karu|replenishment|Bukuru/.test(exported));
 assert.match(exported,/Institutionally verified records/);
 assert.throws(()=>reportTransition(s,"supervisor","report.export",{...selected,area:"Jos South"},ownScope),/outside/i);
 const next=reportTransition(s,"supervisor","report.export",selected,ownScope);
 assert.match(next.audit[0].event,/Exported aggregate report.*Feeding and inventory.*Bassa/);
});

test("rejects impossible dates and makes dangerous spreadsheet cells inert",()=>{
 assert.match(reportError({...query,from:"2026-02-30"}),/valid dates/i);
 assert.match(reportError({...query,from:"2026-12-20",to:"2026-12-16"}),/end date/i);
 assert.equal(safeCsv([['  =1+1','Escaped "quote"',-1]]),"\"'  =1+1\",\"Escaped \"\"quote\"\"\",\"-1\"");
});

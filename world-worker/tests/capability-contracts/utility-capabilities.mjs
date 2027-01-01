import {importTypeScript} from "../import-typescript.mjs";
import assert from "node:assert/strict";
import {test} from "node:test";
const {utilityOffers,utilityBlocker,utilityAvailability,utilityPlannerOperations,utilityResetAt,utilityRequirementAvailability,deferredUtility,retainDeferredUtilities,rememberDeferredUtility,projectDeferredUtilities,utilitySaveGuidance,matchesUtilityReceipt,pinUtilityReceipt,bindUtilityRequirements}=await importTypeScript(new URL("../../src/decision/utility-capabilities.ts",import.meta.url));
const rows=[{id:"draft",tested:0,registered:0,revision:2},{id:"tested",tested:1,registered:0,revision:3},{id:"active",tested:1,registered:1,revision:4}];
const ids=rows.map(r=>r.id);
const fixtures=[
 {name:"Terminal draft, tested and registered revisions",targets:rows,scope:ids,state:{rows,remaining:20,atTerminal:true},expected:{test:ids,register:["tested"],unregister:["active"],run:["active"]}},
 {name:"Away from Terminal",targets:rows,scope:ids,state:{rows,remaining:4,atTerminal:false},expected:{test:[],register:[],unregister:[],run:["active"]}},
 {name:"Exhausted allowance",targets:rows,scope:ids,state:{rows,remaining:0,atTerminal:true},expected:{test:[],register:["tested"],unregister:["active"],run:[]}},
];
const req=(contains,revision)=>({action:"CREATED_TOOL_OK",contains,...(revision===undefined?{}:{revision})});
const receipt=(content,action="CREATED_TOOL_OK",kind="tool")=>({content,action,kind});
const save=receipt("Saved utility draft draft (revision 2). Test this revision before registering.");
const testResult=receipt('Test result draft (revision 2) (untrusted data): {"ok":true}');
const register=receipt("Registered draft (revision 2).");
const run=receipt('Utility result draft (revision 2) (untrusted data): {"ok":true}');
const requirements=[req("draft"),req("test:draft"),req("register:draft"),req("run:draft"),req("test:other")];
export default {
 preflight:{actions:["test","register","unregister","run"],fixtures,offers:f=>utilityOffers(f.state),blocker:(op,target,state)=>utilityBlocker(op,target.id,state)},
 evidence:{match:matchesUtilityReceipt,cases:[
  {name:"saved",requirement:req("draft"),receipt:save,expected:true},
  {name:"passed exact test",requirement:req("test:draft",2),receipt:testResult,expected:true},
  {name:"registered exact revision",requirement:req("register:draft",2),receipt:register,expected:true},
  {name:"ran exact revision",requirement:req("run:draft",2),receipt:run,expected:true},
  {name:"dry-run is not execution",requirement:req("test:draft",2),receipt:receipt("Test requested for draft (revision 2). Code execution is disabled; nothing ran or passed.","CREATED_TOOL_TEST_REQUESTED"),expected:false},
  {name:"wrong revision",requirement:req("test:draft",3),receipt:testResult,expected:false},
  {name:"wrong ID",requirement:req("test:other",2),receipt:testResult,expected:false},
  {name:"not revision bound",requirement:req("test:draft"),receipt:testResult,expected:false},
  {name:"test is not registration",requirement:req("register:draft",2),receipt:testResult,expected:false},
  {name:"failed result",requirement:req("test:draft",2),receipt:{...testResult,action:"CREATED_TOOL_FAILED"},expected:false},
  {name:"thought cannot manufacture receipt",requirement:req("test:draft",2),receipt:{...testResult,kind:"thought"},expected:false},
  {name:"legacy execution has no revision",requirement:req("run:draft",2),receipt:receipt("Utility result draft (untrusted data): 1"),expected:false},
 ]},
 binding:{bind:pinUtilityReceipt,cases:[
  {name:"save binds only same identity",requirements,index:0,receipt:save,expected:[req("draft"),req("test:draft",2),req("register:draft",2),req("run:draft",2),req("test:other")]},
  {name:"unrelated save cannot bind",requirements,index:0,receipt:receipt("Saved utility draft other (revision 3)."),expected:requirements},
 ]},
 extra(){
  test("structured availability, planner targets and live offers agree across rollover and dry-run",()=>{
   const resetAt=utilityResetAt(new Date("2027-01-01T23:59:59Z"));
   const exhausted={rows,atTerminal:true,remaining:0,resetAt};
   const temporary={status:"temporarily_unavailable",reason:"Daily utility execution limit reached",resetAt:"2027-01-02T00:00:00.000Z"};
   assert.deepEqual(utilityAvailability("test","draft",exhausted),temporary);
   assert.deepEqual(utilityAvailability("run","active",exhausted),temporary);
   assert.deepEqual(utilityPlannerOperations("draft",exhausted),["save"]);
   assert.deepEqual(utilityPlannerOperations("tested",exhausted),["save","register"]);
   assert.deepEqual(utilityPlannerOperations("active",exhausted),["save","unregister"]);
   assert.equal(utilityAvailability("register","draft",exhausted).status,"blocked");
   assert.equal(utilityAvailability("test","draft",{...exhausted,remaining:20}).status,"available");
   assert.equal(utilityAvailability("test","draft",{...exhausted,remaining:20,mode:"draft_only"}).status,"blocked");
   assert.equal(utilityAvailability("test","draft",{...exhausted,remaining:20,mode:"disabled"}).status,"blocked");
   assert.deepEqual(utilityPlannerOperations("draft",{...exhausted,mode:"draft_only"}),["save","review"]);
   const card={mode:"execution",remaining:0,resetAt,existing:rows.map(r=>({id:r.id,revision:r.revision,stage:r.registered?"registered":r.tested?"tested":"draft_saved"}))};
   const requirement=req("test:draft",2);
   assert.deepEqual(utilityRequirementAvailability(requirement,card),temporary);
   assert.match(utilitySaveGuidance("Saved utility draft draft (revision 2).",exhausted),/2027-01-02T00:00:00/);
   const deferred=deferredUtility("Test draft",requirement,card,7);
   assert.deepEqual(deferred,{goal:"Test draft",id:"draft",revision:2,operation:"test",afterId:7,resetAt});
   assert.equal(deferredUtility("Unknown revision",req("test:draft"),card,7),undefined);
   assert.deepEqual(rememberDeferredUtility([deferred],deferred),[deferred]);
   const rollover={...card,remaining:20};
   assert.equal(projectDeferredUtilities([deferred],rollover)[0].availability.status,"available");
   assert.deepEqual(retainDeferredUtilities([deferred],card,[{...testResult,id:7}]),[deferred]);
   assert.deepEqual(retainDeferredUtilities([deferred],card,[{...testResult,id:8}]),[]);
   const edited={...card,existing:card.existing.map(r=>r.id==="draft"?{...r,revision:3}:r)};
   assert.deepEqual(retainDeferredUtilities([deferred],edited,[]),[]);
   assert.equal(utilityRequirementAvailability(requirement,edited).status,"blocked");
  });
  test("utility plan binds existing revision, defers new revision, rejects absent utility",()=>{
   const existing=[{id:"draft",revision:2,stage:"draft_saved"}];
   assert.deepEqual(bindUtilityRequirements([req("test:draft")],existing,true),[req("test:draft",2)]);
   assert.deepEqual(bindUtilityRequirements([req("draft"),req("test:draft")],existing,true),[req("draft"),req("test:draft")]);
   assert.throws(()=>bindUtilityRequirements([req("test:missing")],existing,true),/revision unavailable/);
   assert.throws(()=>bindUtilityRequirements([req("test:draft")],existing,false),/utility ID or operation/);
  });
  test("full registry allows updates but no additional utility",()=>{
    const full=[...rows,{id:"four",registered:0,tested:0},{id:"five",registered:0,tested:0}];
    const o={rows:full,atTerminal:true,remaining:20};
    assert.equal(utilityOffers(o).newId,false);
    assert.equal(utilityBlocker("save","draft",o),null);
    assert.match(utilityBlocker("save","six",o),/limit/);
  });
 }
};

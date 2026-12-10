import test from "node:test";
import assert from "node:assert/strict";
import {dynamicAppraise,validateAppraisal,completeScores} from "../src/affect/dynamic-appraisal.ts";
import {replayAffect} from "../src/affect/replay.ts";
const first={id:"e1",action:"inspect",outcome:"Found unfamiliar controls",intention:"Understand controls",expectation:"No controls",status:"observed",at:1000};
const second={...first,id:"e2",at:2000,outcome:"Same controls, no new information",expectation:"Same controls"};
function appraisal(e,novelty){return {scores:{novelty,agency:.6,surprise:.1,friction:0},evidence:Object.fromEntries(["novelty","agency","surprise","friction"].map(k=>[k,[e.id]])),explanation:Object.fromEntries(["novelty","agency","surprise","friction"].map(k=>[k,"Observed outcome compared with intention and expectation"]))}}
test("same action can have different dynamic scores with causal context",async()=>{
 const provider={model:"mock",complete:async(_,input)=>{const x=JSON.parse(input);return appraisal(x.current,x.history.length?.05:.9)}};
 const a=await dynamicAppraise({current:first,history:[]},provider);
 const b=await dynamicAppraise({current:second,history:[first]},provider);
 assert.equal(a.scores.novelty,.9);assert.equal(b.scores.novelty,.05);
});
test("unknown surprise is not zero and invalid citations are rejected",()=>{
 const current={...first,expectation:undefined},ctx={current,history:[]};
 assert.throws(()=>validateAppraisal(appraisal(current,.5),ctx),/expectation/);
 const a=appraisal(current,.5);a.scores.surprise=null;a.evidence.surprise=[];
 assert.equal(completeScores(validateAppraisal(a,ctx)),undefined);
 a.evidence.agency=["invented"];assert.throws(()=>validateAppraisal(a,ctx),/evidence/);
});
test("pending and infrastructure failures do not call provider; future evidence rejected",async()=>{
 const provider={model:"mock",complete:async()=>{throw Error("unexpected call")}};
 for(const status of ["pending","infrastructure_error"])assert.equal(await dynamicAppraise({current:{...first,status},history:[]},provider),null);
 await assert.rejects(dynamicAppraise({current:first,history:[second]},provider),/precede/);
});
test("paired replay holds affect dynamics constant and records model provenance",async()=>{
 const baseline={action:"inspect",failed:false,novelty:"none",pending:false,newPlace:false,oracleAnswered:false,effect:{kind:"inspection",target:"terminal",comparison:"unchanged"}};
 const rows=await replayAffect([{...first,baseline},{...second,baseline}],{model:"mock",complete:async(_,input)=>{const x=JSON.parse(input);return appraisal(x.current,x.history.length?.05:.9)}});
 assert.equal(rows.length,2);assert.equal(rows[0].model,"mock");assert.equal(rows[0].applied,true);assert.notDeepEqual(rows[0].control,rows[0].dynamic);
});

test("partial appraisal keeps known agency when surprise is unknown",async()=>{
 const {initialAffect,updateAffect,updatePartialAffect}=await import("../src/affect/engine.ts");
 const before=initialAffect(0);
 const known={agency:.9,novelty:.6,friction:0,surprise:0};
 assert.deepEqual(updatePartialAffect(before,1000,known),updateAffect(before,1000,known));
 const partial=updatePartialAffect(before,1000,{...known,surprise:null});
 assert.ok(partial.affect.pleasure>before.affect.pleasure);
 assert.ok(partial.affect.dominance>before.affect.dominance);
 assert.deepEqual(updatePartialAffect(before,1000,{agency:null,novelty:null,friction:null,surprise:null}),updateAffect(before,1000));
});

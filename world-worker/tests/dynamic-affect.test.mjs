import test from "node:test";
import assert from "node:assert/strict";
import {dynamicAppraise,validateAppraisal,completeScores} from "../src/affect/dynamic-appraisal.ts";
import {replayAffect} from "../src/affect/replay.ts";
const first={id:"e1",action:"inspect",outcome:"Found unfamiliar controls",intention:"Understand controls",expectation:"No controls",status:"observed",at:1000};
const second={...first,id:"e2",at:2000,outcome:"Same controls, no new information",expectation:"Same controls"};
function appraisal(e,novelty){return {scores:{novelty,agency:.6,surprise:.1,friction:0,progress:.5,achievement:0},evidence:Object.fromEntries(["novelty","agency","surprise","friction","progress","achievement"].map(k=>[k,[e.id]])),explanation:Object.fromEntries(["novelty","agency","surprise","friction","progress","achievement"].map(k=>[k,"Observed outcome compared with intention and expectation"]))}}
test("same action can have different dynamic scores with causal context",async()=>{
 const provider={model:"mock",complete:async(_,input)=>{const x=JSON.parse(input);return appraisal(x.current,x.history.length?.05:.9)}};
 const a=await dynamicAppraise({current:first,history:[]},provider);
 const b=await dynamicAppraise({current:second,history:[first]},provider);
 assert.equal(a.scores.novelty,.9);assert.equal(b.scores.novelty,.05);
});
test("unknown surprise is not zero and invalid citations are rejected",()=>{
 const current={...first,expectation:undefined},ctx={current,history:[]};
 assert.equal(validateAppraisal(appraisal(current,.5),ctx).rejections.surprise,"Missing prior expectation");
 const a=appraisal(current,.5);a.scores.surprise=null;a.evidence.surprise=[];
 assert.equal(completeScores(validateAppraisal(a,ctx)),undefined);
 a.evidence.agency=["invented"];const validated=validateAppraisal(a,ctx);assert.equal(validated.scores.agency,null);assert.equal(validated.rejections.agency,"Invalid evidence");assert.equal(validated.scores.novelty,.5);
});
test("pending and infrastructure failures do not call provider; future evidence rejected",async()=>{
 const provider={model:"mock",complete:async()=>{throw Error("unexpected call")}};
 for(const status of ["pending","infrastructure_error"])assert.equal(await dynamicAppraise({current:{...first,status},history:[]},provider),null);
 await assert.rejects(dynamicAppraise({current:first,history:[second]},provider),/precede/);
});
test("paired replay preserves legacy control and records model provenance",async()=>{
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

test("productive familiar activity is not monotonous and completion is reinforcing",async()=>{
 const {initialAffect,updateExperientialAffect}=await import("../src/affect/engine.ts");
 const start=initialAffect(0);
 const base={agency:.8,novelty:0,friction:0,surprise:null,progress:0,achievement:0};
 const repetitive=updateExperientialAffect(start,1000,base);
 const productive=updateExperientialAffect(start,1000,{...base,progress:.3});
 const finished=updateExperientialAffect(start,1000,{...base,progress:1,achievement:1});
 assert.equal(repetitive.momentum.monotonyStreak,1);
 assert.equal(productive.momentum.monotonyStreak,0);
 assert.ok(productive.affect.pleasure>repetitive.affect.pleasure);
 assert.ok(finished.affect.pleasure>productive.affect.pleasure);
 assert.ok(productive.affect.arousal>=start.affect.arousal);
});
test("unknown progress does not create an unproductive repetition penalty",async()=>{
 const {initialAffect,updateExperientialAffect}=await import("../src/affect/engine.ts");
 const r=updateExperientialAffect(initialAffect(0),1000,{agency:null,novelty:0,friction:null,surprise:null,progress:null,achievement:null});
 assert.equal(r.momentum.monotonyStreak,0);
 assert.equal(r.affect.pleasure,0);
});

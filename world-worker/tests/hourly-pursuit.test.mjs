import test from "node:test";
import assert from "node:assert/strict";
import {hourlyController,planningContext,validatePlan,HOUR_MS} from "../scripts/hourly-pursuit.mjs";
const raw={at:"2026-12-20T06:00:00Z",history:[{id:1,kind:"visitor",content:"private"},{id:2,kind:"tool",action:"PICK_OK",created_at:"2026-12-20T05:50:00Z",content:"picked"}],projects:[],memories:[],tools:["inspect"],menu:{tools:["inspect"]}};
const answer={candidates:[{type:"interest",pursuit:"Explore",evidence:"Garden exists"}],selected:{type:"interest",goal:"Inspect an object",why:"Learn about the garden",successCriteria:["An inspection succeeds"],firstStep:"Travel to an object"}};
test("hourly context uses factual outcome counts and excludes visitor messages",()=>{
 const ctx=planningContext(raw);assert.equal(ctx.recentOutcomeCounts.PICK_OK,1);assert.equal(ctx.recentEvidence.length,1);assert.ok(!JSON.stringify(ctx).includes("private"));
});
test("invalid or passive plans are rejected",()=>{
 assert.throws(()=>validatePlan({...answer,selected:{...answer.selected,goal:"Rest for an hour"}}));
 assert.throws(()=>validatePlan({...answer,selected:{...answer.selected,successCriteria:[]}}));
});
test("one selection per hour, renew at boundary with previous pursuit",async()=>{
 let calls=0;
 const controller=hourlyController({choose:async request=>{calls++;assert.equal(request.reasoning.effort,"high");if(calls===2)assert.equal(JSON.parse(request.input[1].content).previousPursuit.goal,answer.selected.goal);return answer;}});
 const t=Date.parse(raw.at);
 assert.equal((await controller(raw,new Date(t))).rotated,true);
 assert.equal((await controller(raw,new Date(t+HOUR_MS-1))).rotated,false);
 assert.equal((await controller(raw,new Date(t+HOUR_MS))).rotated,true);
 assert.equal(calls,2);
});

import assert from "node:assert/strict";
import {test} from "node:test";
import {importTypeScript} from "./import-typescript.mjs";

const {reflectionSpent,immediateFullnessMenu}=await importTypeScript(new URL("../src/decision/reflection-follow-through.ts",import.meta.url));
const event=(id,kind,action,content=action)=>({id,kind,action,content,created_at:"2026-12-12T06:00:00Z"});
const think=event(3,"thought","THINK");
test("elapsed time, rest, unchanged inspection and failed thought do not reset reflection",()=>{
 assert.ok(reflectionSpent([event(7,"system","ERROR"),event(6,"tool","RESTED"),event(5,"tool","INSPECT_OK"),event(4,"thought","OBSERVE"),think]));
 assert.ok(reflectionSpent([event(4,"tool","WRITE_ERROR"),think,event(2,"tool","WRITE_ERROR")]));
 assert.equal(reflectionSpent([event(4,"tool","WRITE_ERROR","A new blocker"),think]),false);
 assert.equal(reflectionSpent([event(4,"tool","TRAVEL_OK","TRAVEL OK: arrived at (2,2) after 3 steps"),think]),false);
 assert.equal(reflectionSpent([event(4,"tool","PICK_OK"),think]),false);
});
test("food shortlist uses only observed harm and preserves discard options",()=>{
 const menu={tools:["eat_item","discard_fruit","discard_wildflower","pick_fruit","travel_to_object","rest"],heldFruit:["blue"],edibleItems:["blue"],pickTreeIds:["one"],travelObjectIds:["two","three"]};
 const trees=[{id:"one",seen_fruit:"blue",last_seen_stock:2,last_inspected_at:"yes"},{id:"two",seen_fruit:"amber",last_seen_stock:1,last_inspected_at:"yes"},{id:"three",seen_fruit:"red",last_seen_stock:3,last_inspected_at:null}];
 const evidence=[event(1,"tool","EAT_OK","Ate blue fruit. Fullness 50% → 30% (-20 percentage points).")];
 const constrained=immediateFullnessMenu(menu,trees,true,evidence);
 assert.deepEqual(constrained.tools,["discard_fruit","discard_wildflower","travel_to_object"]);
 assert.deepEqual(constrained.travelObjectIds,["two"]);
 assert.deepEqual(constrained.discardFruitChoices,["blue"]);
 assert.equal(immediateFullnessMenu(menu,[],true,evidence),null);
 assert.ok(immediateFullnessMenu(menu,trees,false,[]).tools.includes("eat_item"));
});

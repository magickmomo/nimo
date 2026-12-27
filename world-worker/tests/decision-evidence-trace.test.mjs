import {test} from "node:test";
import assert from "node:assert/strict";
import {importTypeScript} from "./import-typescript.mjs";
const {evidenceForDecision}=await importTypeScript(new URL("../src/memory/decision-evidence-trace.ts",import.meta.url));
const ctx={availability:{},food:{trees:[{id:"tree_002",seen_fruit:"blue"}]},observedActionHistory:["eat_item(blue): fullness unchanged (n=79)","buy_item(trowel): coins -5 (n=1)"]};
const request={input:"Instructions\n\n"+JSON.stringify(ctx)};
const chose=(name,props)=>({toolCall:{name,...props}});
test("separates delivered neutral evidence from missing evidence without judging internal reasoning",()=>{
 assert.deepEqual(evidenceForDecision(request,chose("eat_item",{item:"blue"})),{status:"delivered",action:"eat_item",target:"blue",evidenceAction:"eat_item",measurements:["fullness unchanged (n=79)"]});
 assert.equal(evidenceForDecision(request,chose("eat_item",{item:"amber"})).status,"not_delivered");
 assert.equal(evidenceForDecision({input:"invalid"},chose("eat_item",{item:"blue"})).status,"context_unreadable");
});
test("maps source choices to their known effects and supports non-food actions",()=>{
 assert.deepEqual(evidenceForDecision(request,chose("pick_fruit",{treeId:"tree_002"})).measurements,["fullness unchanged (n=79)"]);
 assert.deepEqual(evidenceForDecision(request,chose("buy_item",{itemId:"trowel"})).measurements,["coins -5 (n=1)"]);
 assert.equal(evidenceForDecision({input:[{role:"user",content:JSON.stringify(ctx)}]},chose("eat_fruit",{fruit:"blue"})).status,"delivered");
});

test("missing source identity is unresolved, not a claim that evidence was absent",()=>{
 assert.equal(evidenceForDecision(request,chose("pick_fruit",{treeId:"unknown"})).status,"target_unresolved");
 const more={...ctx,garden:{plots:[{id:"plot_001",crop:"carrot"}]},availability:{sale:{item:"wildflower"}},observedActionHistory:["harvest_crop(carrot) (last at plot_001): items +1 (n=3)","sell_item(wildflower): coins +1 (n=2)"]};
 const req={input:JSON.stringify(more)};
 assert.equal(evidenceForDecision(req,chose("harvest_crop",{plotId:"plot_001"})).status,"delivered");
 assert.equal(evidenceForDecision(req,chose("confirm_sale",{quantity:1})).status,"delivered");
});

test("visual actor requests preserve evidence delivery tracking",()=>{
 const payload={input:[{role:"user",content:[{type:"input_text",text:JSON.stringify(ctx)},{type:"input_text",text:"Canvas grid"},{type:"input_image",image_url:"data:image/png;base64,synthetic"}]}]};
 assert.equal(evidenceForDecision(payload,chose("eat_item",{item:"blue"})).status,"delivered");
});

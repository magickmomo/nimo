import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import ts from "typescript";

const source=readFileSync(new URL("../src/action-menu.ts",import.meta.url),"utf8");
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {buildActionMenu,decisionResponseFormat}=await import("data:text/javascript;base64,"+Buffer.from(js).toString("base64"));
const policy={mode:"seek_novelty",blockedInspectIds:["rock_002"],blockedNoteIds:["rock_002"]};
const directions=[
 {direction:"north",canInspect:true,objectId:"rock_002"},
 {direction:"east",canInspect:true,objectId:"tree_003"},
 {direction:"south",canInspect:false,objectId:null},
 {direction:"west",canInspect:false,objectId:null},
];
const objects=[{id:"rock_002"},{id:"tree_003"}];

test("only eligible tools and object targets reach the model",()=>{
 const menu=buildActionMenu(policy,directions,["rock_002","tree_003"],objects);
 assert.deepEqual(menu.inspectDirections,["east"]);
 assert.deepEqual(menu.noteObjectIds,["tree_003"]);
 assert.deepEqual(menu.tools,["write_document","travel_to","expand_world","read_document","search_memory","inspect","remember_object"]);
 const schema=decisionResponseFormat(menu).json_schema.schema;
 const variants=schema.properties.toolCall.anyOf;
 assert.deepEqual(variants.find(v=>v.properties?.name?.enum?.[0]==="inspect").properties.direction.enum,["east"]);
 assert.deepEqual(variants.find(v=>v.properties?.name?.enum?.[0]==="remember_object").properties.objectId.enum,["tree_003"]);
 assert.equal(JSON.stringify(schema).includes("rock_002"),false);
 const expansion=variants.find(v=>v.properties?.name?.enum?.[0]==="expand_world");
 assert.deepEqual(expansion.properties.changeType.enum,["add","modify"]);
 assert.deepEqual(expansion.required,["name","changeType","title","target","description","reason"]);
});

test("unavailable tool names disappear entirely when no target qualifies",()=>{
 const menu=buildActionMenu(policy,[directions[0]],["rock_002"],objects);
 assert.deepEqual(menu.tools,["write_document","travel_to","expand_world","read_document","search_memory"]);
 const schema=decisionResponseFormat(menu).json_schema.schema;
 const toolNames=schema.properties.toolCall.anyOf.flatMap(v=>v.properties?.name?.enum??[]);
 assert.deepEqual(toolNames,["read_document","search_memory","expand_world","write_document","travel_to"]);
});

test("visitor turn exposes no executable tools",()=>{
 const menu=buildActionMenu(policy,directions,["rock_002","tree_003"],objects,true);
 assert.deepEqual(menu.tools,[]);
 const schema=decisionResponseFormat(menu,true).json_schema.schema;
 assert.deepEqual(schema.properties.action.enum,["REPLY"]);
 assert.deepEqual(schema.properties.toolCall.anyOf,[{type:"null"}]);
});

test("normal mode offers adjacent inspections and seen object notes",()=>{
 const normal={mode:"normal",blockedInspectIds:[],blockedNoteIds:[]};
 const menu=buildActionMenu(normal,directions,["rock_002"],objects);
 assert.deepEqual(menu.inspectDirections,["north","east"]);
 assert.deepEqual(menu.noteObjectIds,["rock_002"]);
});

test("object travel excludes all beside targets but preserves real movement and inspection",()=>{
 const normal={mode:"normal",blockedInspectIds:["rock_002"],blockedNoteIds:[]};
 const menuFor=ids=>buildActionMenu(normal,directions,[],objects,false,undefined,undefined,
  undefined,undefined,undefined,undefined,undefined,undefined,undefined,false,ids);
 const schemaFor=menu=>decisionResponseFormat(menu).json_schema.schema.properties.toolCall.anyOf;
 const remote=menuFor(["rock_002","tree_003","store_001"]);
 assert.deepEqual(remote.travelObjectIds,["store_001"]);
 assert.deepEqual(remote.inspectDirections,["east"]);
 assert.deepEqual(schemaFor(remote).find(v=>v.properties?.name?.enum?.[0]==="travel_to_object").properties.objectId.enum,["store_001"]);
 const alreadyThere=menuFor(["rock_002","tree_003"]);
 assert.equal(alreadyThere.tools.includes("travel_to_object"),false);
 assert.equal(alreadyThere.tools.includes("travel_to"),true);
 assert.equal(schemaFor(alreadyThere).some(v=>v.properties?.name?.enum?.includes("travel_to_object")),false);
});

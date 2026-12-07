import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { importTypeScript } from "./import-typescript.mjs";

test("the allotment migration preserves legacy turnips, seed packets and watering can state",()=>{
 const read=path=>readFileSync(new URL(path,import.meta.url),"utf8");
 const db=new DatabaseSync(":memory:");
 db.exec(read("../migrations/011_allotment_economy.sql"));
 db.exec(`INSERT INTO garden_inventory(kind,water_units) VALUES('watering_can',2),('seed_packet',0),('crop',0);
           UPDATE garden_plots SET planted_at=123,watered_at=456 WHERE id='plot_001';`);
 const inventory=()=>db.prepare("SELECT * FROM garden_inventory ORDER BY id").all();
 const plots=()=>db.prepare("SELECT * FROM garden_plots ORDER BY id").all();
 const before=[inventory(),plots()];
 db.exec(read("../migrations/041_allotment_seed_varieties.sql"));
 assert.deepEqual([inventory(),plots()],before);
 db.exec("INSERT INTO garden_inventory(kind) VALUES('carrot_seeds'),('tomato'); UPDATE garden_plots SET crop='carrot' WHERE id='plot_002'");
 assert.throws(()=>db.exec("INSERT INTO garden_inventory(kind) VALUES('nonexistent_seeds')"),/CHECK/);
 assert.throws(()=>db.exec("UPDATE garden_plots SET crop='nonexistent'"),/CHECK/);
 assert.deepEqual(inventory().map(r=>r.kind),["watering_can","seed_packet","crop","carrot_seeds","tomato"]);
});

test("planting only offers the packets Nimo is carrying",async()=>{
 const {buildActionMenu,decisionResponseFormat}=await importTypeScript(new URL("../src/action-menu.ts",import.meta.url));
 const menu=buildActionMenu({blockedInspectIds:[],blockedNoteIds:[]},[],[],[],false,undefined,undefined,
  {adjacent:false,inspected:true,itemIds:["carrot_seeds","tomato_seeds"]},
  {plotIds:["plot_001"],tools:["plant_seed"],seedIds:["carrot_seeds","seed_packet"],saleItems:[]});
 const schema=JSON.stringify(decisionResponseFormat(menu));
 assert.match(schema,/"seed":\{"type":"string","enum":\["carrot_seeds","seed_packet"\]\}/);
 assert.doesNotMatch(schema,/tomato_seeds/);
});

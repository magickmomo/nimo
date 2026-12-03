import {test} from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";
import {isolatedWorld} from "../scripts/isolated-world.mjs";
const {outputFiles}=await build({entryPoints:[new URL("../src/food.ts",import.meta.url).pathname],bundle:true,write:false,format:"esm",platform:"node"});
const {eatFruit}=await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].text).toString("base64"));
test("fruit consumption credits fullness even when D1 counts revision-trigger writes",async()=>{
 const {sqlite,DB}=isolatedWorld();
 sqlite.exec("CREATE TABLE IF NOT EXISTS fruit_test_audit(id INTEGER); CREATE TRIGGER fruit_test_delete AFTER DELETE ON world_food_inventory BEGIN INSERT INTO fruit_test_audit VALUES(OLD.id); END;");
 sqlite.exec("INSERT INTO world_food_inventory(fruit) VALUES('amber'),('blue')");
 const wrapped={...DB,prepare(sql){const stmt=DB.prepare(sql);return {...stmt,bind(...args){const bound=stmt.bind(...args);return {...bound,async run(){const r=await bound.run();if(sql.startsWith("DELETE FROM world_food_inventory"))r.meta.changes*=2;return r;}}}}}};
 const result=await eatFruit(wrapped,"amber",1,1/60);
 assert.equal(result.hunger,.65);
 assert.equal(sqlite.prepare("SELECT count(*) n FROM fruit_test_audit").get().n,1);
 assert.equal(sqlite.prepare("SELECT fruit FROM world_food_inventory").get().fruit,"blue");
 await assert.rejects(eatFruit(wrapped,"amber",1,1/60),/Fruit not in inventory/);
});

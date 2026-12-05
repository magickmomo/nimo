import assert from "node:assert/strict";
import { test } from "node:test";
import { importTypeScript } from "./import-typescript.mjs";

const sight=await importTypeScript(new URL("../src/sight-sql.ts",import.meta.url));

test("81 visible tiles create one valid statement with no SQL bindings",()=>{
  const sql=sight.sightInsertSql({x:4,y:4});
  assert.match(sql,/^INSERT OR IGNORE INTO world_seen\(x,y\) VALUES /);
  assert.equal((sql.match(/\(/g)||[]).length-1,81);
  assert.ok(!sql.includes("?"));
  assert.ok(sql.endsWith("(8,8)"));
});

test("edge vision emits only 25 safe coordinates",()=>{
  const sql=sight.sightInsertSql({x:0,y:0});
  const values=sql.split(" VALUES ")[1].split("),(").map(s=>s.replace(/[()]/g,""));
  assert.equal(values.length,25);
  for(const value of values){
    const [x,y]=value.split(",").map(Number);
    assert.ok(Number.isInteger(x)&&x>=0&&x<=4);
    assert.ok(Number.isInteger(y)&&y>=0&&y<=4);
  }
});

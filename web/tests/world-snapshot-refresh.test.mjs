import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import ts from "typescript";

const source=readFileSync(new URL("../lib/world-snapshot-refresh.ts",import.meta.url),"utf8");
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext}}).outputText;
const {snapshotRefreshKey:key,shouldRefreshFullSnapshot:refresh}=await import("data:text/javascript;base64,"+Buffer.from(compiled).toString("base64"));
const last=60_000;
const idle={world:{state:{tickCount:40},next_tick:"2026-12-05T00:00:00Z"},position:{x:4,y:0},journey:{status:"idle",stepIndex:0,startedAt:null}};

test("an unchanged world does not fetch a full map each minute",()=>{
  const same=key({...idle,world:{...idle.world,next_tick:"later"}});
  assert.equal(same,key(idle));
  for(let i=1;i<10;i++) assert.equal(refresh(last+i*60_000,last,key(idle),same),false);
  assert.equal(refresh(last+600_000,last,key(idle),same),true);
});

test("new decisions, physical movement, journey progress and recovery refresh after throttling",()=>{
  const changes=[
    {...idle,world:{state:{tickCount:41}}},
    {...idle,position:{x:4,y:1}},
    {...idle,journey:{status:"travelling",stepIndex:1,startedAt:"start"}},
    {...idle,offline:true},
  ];
  for(const change of changes){
    assert.notEqual(key(change),key(idle));
    assert.equal(refresh(last+59_999,last,key(idle),key(change)),false);
    assert.equal(refresh(last+60_000,last,key(idle),key(change)),true);
  }
});

test("a failed live refresh does not trigger repeated full calls",()=>{
  assert.equal(refresh(last+60_000,last,key(idle),null),false);
  assert.equal(refresh(last+600_000,last,key(idle),null),true);
  assert.equal(refresh(last+60_000,last,null,key(idle)),true);
});

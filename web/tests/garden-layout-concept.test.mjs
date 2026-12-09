import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import ts from "typescript";

const source=readFileSync(new URL("../app/garden-layout/layout-concept.ts",import.meta.url),"utf8");
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext}}).outputText;
const {CONCEPT_ZONES,CONCEPT_PLOTS,CONCEPT_POSITION,PATH_TILES,onConceptPath}=
  await import("data:text/javascript;base64,"+Buffer.from(compiled).toString("base64"));

test("garden concept zones stay inside the grid and do not overlap",()=>{
  const tiles=new Set();
  for(const zone of CONCEPT_ZONES){
    for(let x=zone.x;x<zone.x+zone.width;x++)for(let y=zone.y;y<zone.y+zone.depth;y++){
      assert.ok(x>=0&&x<16&&y>=0&&y<16);
      assert.equal(tiles.has(`${x}:${y}`),false);
      tiles.add(`${x}:${y}`);
      if(zone.name!=="Entrance arch")assert.equal(PATH_TILES.has(`${x}:${y}`),false);
    }
  }
  assert.equal(CONCEPT_PLOTS.length,8);
});

test("gravel paths connect the entrance to all seven destinations",()=>{
  const arms=[["north","south",0,-1],["south","north",0,1],["east","west",1,0],["west","east",-1,0]];
  const seen=new Set(),queue=["8:15"];
  while(queue.length){
    const id=queue.shift();if(seen.has(id))continue;
    seen.add(id);
    const p=PATH_TILES.get(id);assert.ok(p,id);
    for(const [arm,reverse,dx,dy] of arms)if(p[arm]){
      const adjacent=`${p.x+dx}:${p.y+dy}`;
      assert.equal(PATH_TILES.get(adjacent)?.[reverse],true);
      queue.push(adjacent);
    }
  }
  assert.equal(seen.size,PATH_TILES.size);
  ["8:8","2:8","3:10","11:12","14:8","7:4","13:4"].forEach(pin=>assert.ok(seen.has(pin),pin));
  assert.ok(onConceptPath(CONCEPT_POSITION.x,CONCEPT_POSITION.y));
  assert.equal(onConceptPath(8.47,10),false,"allow grass alongside the gravel");
});

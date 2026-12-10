import assert from "node:assert/strict";
import {test} from "node:test";
import {build} from "esbuild";
import {isolatedWorld} from "../scripts/isolated-world.mjs";

const {outputFiles}=await build({
  entryPoints:[new URL("../src/journal/garden-highlight.ts",import.meta.url).pathname],
  bundle:true,write:false,format:"esm",platform:"node",
});
const {readGardenMilestone}=await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].text).toString("base64"));

test("retain a verified milestone after routine actions with a single partial-index lookup",async()=>{
  const {DB,sqlite}=isolatedWorld();
  const add=sqlite.prepare("INSERT INTO events(created_at,kind,action,content) VALUES(?,?,?,?)");
  add.run("2026-12-08T10:00:00.000Z","tool","HARVEST_CROP_OK","HARVEST_CROP OK: Harvested one turnip from plot_001");
  for(let i=0;i<180;i++) add.run("2026-12-08T11:00:00.000Z","tool","TRAVEL_OK","arrived");
  add.run("2026-12-08T11:10:00.000Z","tool","SKETCH_FINISHED","Abandoned sketch #9");
  add.run("2026-12-08T11:20:00.000Z","request","HARVEST_CROP_OK","private");
  const now=Date.parse("2026-12-08T12:00:00Z");
  let plan;
  const observed={prepare(sql){
    return {bind(...args){plan=sqlite.prepare("EXPLAIN QUERY PLAN "+sql).all(...args);return DB.prepare(sql).bind(...args);}};
  }};
  assert.deepEqual({...await readGardenMilestone(observed,now)},{
    kind:"tool",action:"HARVEST_CROP_OK",created_at:"2026-12-08T10:00:00.000Z",content:"turnip",
  });
  assert.match(plan.map(p=>p.detail).join(" "),/SEARCH events USING INDEX events_garden_highlight_gallery/);
  assert.doesNotMatch(plan.map(p=>p.detail).join(" "),/SCAN|TEMP B-TREE/);
  add.run("2026-12-08T11:30:00.000Z","tool","SKETCH_FINISHED","Finished drawing #10");
  assert.equal((await readGardenMilestone(DB,now)).content,"finished");
  add.run("2026-12-08T11:40:00.000Z","tool","GALLERY_ARTWORK_HUNG","Hung finished drawing #10 on the gallery wall.");
  add.run("2026-12-08T11:45:00.000Z","tool","GALLERY_ARTWORK_HUNG","Hung finished drawing #9 on the gallery wall.");
  add.run("2026-12-08T11:46:00.000Z","tool","WRITE_ERROR","Gallery action failed");
  add.run("2026-12-08T11:47:00.000Z","tool","CODE_DRAFT_CREATED","private draft");
  add.run("2026-12-08T11:48:00.000Z","request","GALLERY_ARTWORK_HUNG","private request");
  assert.deepEqual({...await readGardenMilestone(DB,now)},{
    kind:"tool", action:"GALLERY_ARTWORK_HUNG", created_at:"2026-12-08T11:45:00.000Z", content:"",
  });
  assert.equal(await readGardenMilestone(DB,now+8*86400000),null);
});

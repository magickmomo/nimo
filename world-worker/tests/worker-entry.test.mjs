import assert from "node:assert/strict";
import {test} from "node:test";
import {isolatedWorld,loadWorldWorker} from "../scripts/isolated-world.mjs";

test("Worker entry keeps the public mailbox separate from authenticated turn routes",async()=>{
  const {default:worker,tick}=await loadWorldWorker();
  const {DB,sqlite}=isolatedWorld();
  try{
    sqlite.exec("UPDATE world_control SET autonomous_enabled=0 WHERE id=1");
    const env={DB,WORLD_INTERNAL_SECRET:"local-entry-fixture"};
    const request=(path,options)=>new Request("https://worker.test"+path,options);
    const context={waitUntil(){assert.fail("No background tasks expected on these routes");}};
    const mailbox=await worker.fetch(request("/agent/v1"),env,context);
    assert.equal(mailbox.status,200);
    assert.equal((await mailbox.json()).protocol,"nimo-agent-mailbox-v1");
    assert.equal(mailbox.headers.get("Cache-Control"),"no-store");

    const blocked=await worker.fetch(request("/tick",{method:"POST"}),env,context);
    assert.equal(blocked.status,401);
    assert.deepEqual(await blocked.json(),{error:"Unauthorized"});

    const allowed=await worker.fetch(request("/tick",{
      method:"POST",headers:{Authorization:"Bearer local-entry-fixture"}
    }),env,context);
    assert.equal(allowed.status,200);
    assert.deepEqual(await allowed.json(),{status:"sleeping"});
    assert.deepEqual(await tick(env,true),{status:"sleeping"});
    assert.equal(sqlite.prepare("SELECT count(*) AS n FROM action_trace").get().n,0);
  } finally {
    sqlite.close();
  }
});

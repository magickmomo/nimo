import {test} from "node:test";
import assert from "node:assert/strict";
import {isolatedWorld} from "../scripts/isolated-world.mjs";
import {importTypeScript} from "./import-typescript.mjs";
const {websiteInteraction,openWebsiteInteraction,advanceWebsiteInteraction,closeWebsiteInteraction,nextWebsiteChoices,websiteStepTool,assertWebsiteStep}=await importTypeScript(new URL("../src/website-interaction.ts",import.meta.url));
const {websitePlannerCard,recordWebsiteMilestone}=await importTypeScript(new URL("../src/website-lifecycle.ts",import.meta.url));
const rev=n=>String(n).padStart(40,"0"),slug="garden-test",now=new Date("2026-12-24T12:00:00Z");
function fixture(t){
 const {DB,sqlite}=isolatedWorld();t.after(()=>sqlite.close());
 const env={DB,TERMINAL_ENABLED:"true",WEBSITE_PROJECTS_ENABLED:"true",WEBSITE_PUBLISH_ENABLED:"true",WEBSITE_LIFECYCLE_ENABLED:"true",ARCHIVES:{get:async()=>null},WORKSHOP_WRITER:{}};
 return {env,sqlite};
}
test("draft funnel cannot publish another revision or bypass explicit selected files",async t=>{
 const {env}=fixture(t);
 await recordWebsiteMilestone(env,"save_draft",slug,{status:"saved",slug,revision:rev(1),hasIndex:true},now);
 await openWebsiteInteraction(env,slug,rev(1),["index.html","README.md","app.js"],now);
 const session=await websiteInteraction(env);
 assert.deepEqual(session.choices,["review","publish","exit"]);
 assert.throws(()=>websiteStepTool(session,{choice:"edit",file:"index.html",content:"bad"}),/offered/);
 assert.throws(()=>websiteStepTool(session,{choice:"publish",files:["README.md"]}),/index.html/);
 assert.throws(()=>websiteStepTool(session,{choice:"publish",files:["index.html","unknown.js"]}),/Select release/);
 const release=websiteStepTool(session,{choice:"publish",files:["index.html","app.js"]});
 assert.equal(release.slug,slug);assert.equal(release.revision,rev(1));
 assert.doesNotThrow(()=>assertWebsiteStep(session,release,true));
 assert.throws(()=>assertWebsiteStep(session,{...release,slug:"other"},true),/Wrong website/);
 assert.throws(()=>assertWebsiteStep(session,{...release,revision:rev(2)},true),/Wrong website/);
 assert.throws(()=>assertWebsiteStep(undefined,release,true),/Open the existing/);
 env.WEBSITE_PUBLISH_ENABLED="false";assert.deepEqual((await websiteInteraction(env)).choices,["review","exit"]);
 env.WEBSITE_LIFECYCLE_ENABLED="false";assert.equal(await websiteInteraction(env),undefined);
});
test("failure preserves workspace and forces refresh or exit; stale revision cannot publish",async t=>{
 const {env}=fixture(t);
 await recordWebsiteMilestone(env,"save_draft",slug,{status:"saved",slug,revision:rev(1),hasIndex:true},now);
 await openWebsiteInteraction(env,slug,rev(1),["index.html"],now);
 const session=await websiteInteraction(env),publish=websiteStepTool(session,{choice:"publish",files:["index.html"]});
 await advanceWebsiteInteraction(env,publish,{status:"failed",reason:"stale_revision"},"private",now,false);
 let current=await websiteInteraction(env);
 assert.deepEqual(current.choices,["refresh","exit"]);
 assert.throws(()=>assertWebsiteStep(current,publish,true),/offered/);
 const refresh=websiteStepTool(current,{choice:"refresh"});assert.equal(refresh.operation,"inspect");
 const inspected={status:"ok",slug,revision:rev(2),hasIndex:true,files:[{name:"index.html",bytes:20}],nextOffset:null};
 await recordWebsiteMilestone(env,"inspect",slug,inspected,now);
 await advanceWebsiteInteraction(env,refresh,inspected,"private",now,true);
 current=await websiteInteraction(env);assert.equal(current.revision,rev(2));
 assert.deepEqual(current.choices,["review","publish","exit"]);
 assert.throws(()=>assertWebsiteStep(current,publish,true),/Wrong website/);
 await closeWebsiteInteraction(env);
 assert.equal(await websiteInteraction(env),undefined);
 assert.equal((await websitePlannerCard(env)).existing[0].revision,rev(2));
});
test("review issue opens editing without offering publish; exit is always a choice",()=>{
 const c=nextWebsiteChoices("draft_saved",["index.html"],true,true,true,false,null);
 assert.ok(c.includes("edit"));assert.ok(!c.includes("publish"));assert.ok(c.includes("exit"));
 const stage=nextWebsiteChoices("reviewed",["index.html"],true,true,false,false,null);
 assert.ok(stage.includes("edit"));assert.ok(stage.includes("publish"));assert.ok(!stage.includes("review"));
});

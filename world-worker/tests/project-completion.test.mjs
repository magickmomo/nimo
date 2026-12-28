import assert from "node:assert/strict";
import {test} from "node:test";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {
 candidateEvidenceIds,submitProjectCompletion,cancelProjectReview,pendingProjectReview,
 recentProjectReviewFeedback,projectStateRefs,validateProjectVerdict,commitProjectVerdict
} from "../src/project-completion.ts";

// Small D1-compatible SQLite fixture. The exact production migration is applied;
// the surrounding tables have only the columns used by this feature.
function fixture(t){
 const sqlite=new DatabaseSync(":memory:");t.after(()=>sqlite.close());
 sqlite.exec(`CREATE TABLE nimo_projects(id INTEGER PRIMARY KEY,title TEXT,objective TEXT,status TEXT,next_step TEXT,progress_note TEXT,created_at TEXT,updated_at TEXT,completed_at TEXT);
 CREATE TABLE events(id INTEGER PRIMARY KEY,kind TEXT,action TEXT,content TEXT,created_at TEXT);
 CREATE TABLE website_receipt_identity(event_id INTEGER PRIMARY KEY,slug TEXT,revision TEXT);
 CREATE TABLE world(id INTEGER PRIMARY KEY,next_tick TEXT);
 INSERT INTO world VALUES(1,'lease');
 INSERT INTO nimo_projects VALUES(1,'Garden tool','Create a useful observation tool','active','Test the tool','Working','2026-12-20','2026-12-21',NULL);`);
 sqlite.exec(readFileSync(new URL("../migrations/108_project_completion_reviews.sql",import.meta.url),"utf8"));
 const prepare=(query,args=[])=>({bind:(...values)=>prepare(query,values),
  first:async()=>sqlite.prepare(query).get(...args)??null,
  all:async()=>({results:sqlite.prepare(query).all(...args)}),
  run:async()=>({meta:{changes:Number(sqlite.prepare(query).run(...args).changes)}})});
 const db={prepare,batch:async statements=>{
  sqlite.exec("BEGIN");try{const results=[];for(const statement of statements)results.push(await statement.run());sqlite.exec("COMMIT");return results;}
  catch(error){sqlite.exec("ROLLBACK");throw error;}
 }};
 const event=(id,action,content,kind="tool")=>{
  sqlite.prepare("INSERT INTO events VALUES(?,?,?,?,?)").run(id,kind,action,content,"2026-12-22");
  return {id,action,content,kind,created_at:"2026-12-22"};
 };
 return {db,sqlite,event,project:()=>sqlite.prepare("SELECT * FROM nimo_projects").get(),
  reviews:()=>sqlite.prepare("SELECT * FROM project_completion_reviews ORDER BY id").all()};
}
const now=new Date("2026-12-28T21:00:00Z");
const verdict=(r,status,refs,reason="Evidence assessment")=>({submissionId:r.id,status,refs,reason});
test("submitting completion holds project open and queues exactly one review",async t=>{
 const f=fixture(t);
 const e=f.event(1,"WEBSITE_RELEASE_COMMITTED","Website milestone release proof.");
 const claim="Finished event:1";
 assert.equal((await submitProjectCompletion(f.db,1,claim,[e])).action,"PROJECT_COMPLETION_REQUESTED");
 assert.equal(f.project().status,"active");assert.equal(f.project().completed_at,null);
 assert.equal((await submitProjectCompletion(f.db,1,claim,[e])).action,"PROJECT_UNCHANGED");
 assert.equal(f.reviews().length,1);
 const review=await pendingProjectReview(f.db);
 assert.equal(review.objective,f.project().objective);assert.equal(review.claim,claim);
 assert.deepEqual(review.events.map(e=>e.ref),["event:1"]);
});
test("only actual eligible receipts are available; fabricated, private and self-reported proof excluded",async t=>{
 const f=fixture(t);
 const bad=[f.event(1,"PROJECT_UPDATED","claimed complete"),f.event(2,"WEBSITE_RELEASE_COMMITTED","private","visitor"),
  f.event(3,"SKETCH_FINISHED","Abandoned drawing #4"),f.event(4,"ERROR","failure","system")];
 const good=f.event(5,"INSPECT_OK","Observed a crop");
 await submitProjectCompletion(f.db,1,"event:1 event:2 event:3 event:4 event:999",[...bad,good]);
 const r=await pendingProjectReview(f.db);
 assert.deepEqual(r.events.map(e=>e.ref),["event:5"]);
 assert.equal(validateProjectVerdict(verdict(r,"completed",["event:999"]),r,[]),null);
 assert.equal(validateProjectVerdict(verdict(r,"completed",[]),r,[]),null);
 assert.equal(validateProjectVerdict(verdict(r,"completed",["event:5","event:5"]),r,[]),null);
 assert.equal(validateProjectVerdict({...verdict(r,"completed",["event:5"]),submissionId:r.id+1},r,[]),null);
 assert.equal(validateProjectVerdict(verdict(r,"completed",["state:coins"]),r,[]),null);
 assert.ok(validateProjectVerdict(verdict(r,"completed",["state:coins"]),r,projectStateRefs({garden:{coins:25}})));
 assert.equal(f.project().status,"active");
 assert.equal(candidateEvidenceIds("event:999",Array.from({length:20},(_,i)=>({...good,id:i+20}))).length,8);
});
test("negative evaluation preserves objective, prior next step, unfinished slot and privately records feedback",async t=>{
 const f=fixture(t);const e=f.event(1,"WEBSITE_RELEASE_COMMITTED","Release committed");
 await submitProjectCompletion(f.db,1,"Published",[e]);
 const r=await pendingProjectReview(f.db),v=validateProjectVerdict(verdict(r,"needs_evidence",["event:1"],"Publication is not a functional test."),r,[]);
 assert.equal(await commitProjectVerdict(f.db,r,v,"lease",now),true);
 assert.equal(f.project().status,"active");assert.equal(f.project().objective,r.objective);assert.equal(f.project().next_step,"Test the tool");
 assert.equal(f.project().completed_at,null);assert.equal(await pendingProjectReview(f.db),null);
 assert.equal((await recentProjectReviewFeedback(f.db))[0].reason,"Publication is not a functional test.");
 assert.doesNotMatch(f.project().progress_note,/Publication/);
 assert.equal(f.sqlite.prepare("SELECT count(*) n FROM events WHERE action='PROJECT_COMPLETION_VERIFIED'").get().n,0);
 // Retry later with new evidence, not by overwriting the evaluated submission.
 const next=f.event(3,"WEBSITE_INTERACTED","Private browser observation");
 await submitProjectCompletion(f.db,1,"Retested event:3",[next,e]);
 assert.equal(f.reviews().length,2);
});
test("stale lease, unchanged retry and cancelled/edited submission cannot complete a project",async t=>{
 const f=fixture(t);const e=f.event(1,"INSPECT_OK","Observed outcome");
 await submitProjectCompletion(f.db,1,"Done",[e]);
 const r=await pendingProjectReview(f.db),v=validateProjectVerdict(verdict(r,"completed",["event:1"]),r,[]);
 assert.equal(await commitProjectVerdict(f.db,r,v,"stale lease",now),false);
 f.sqlite.exec("UPDATE nimo_projects SET next_step='Changed direction'");
 assert.equal(await commitProjectVerdict(f.db,r,v,"lease",now),false);
 await cancelProjectReview(f.db,1).run();
 assert.equal(await commitProjectVerdict(f.db,r,v,"lease",now),false);
 assert.equal(f.project().status,"active");
 assert.equal(f.sqlite.prepare("SELECT count(*) n FROM events WHERE action='PROJECT_COMPLETION_VERIFIED'").get().n,0);
});
test("positive outcome is atomic, idempotent and retains release-specific private observations",async t=>{
 const f=fixture(t);const e=f.event(1,"WEBSITE_INTERACTED","Website browser WEBSITE_INTERACTED release proof abc.");
 f.sqlite.prepare("INSERT INTO project_browser_evidence VALUES(1,?,?,?)").run("observations","a".repeat(40),JSON.stringify({text:"Saved test record",errors:[],storageChanged:true}));
 await submitProjectCompletion(f.db,1,"Saved and reopened event:1",[e]);
 const r=await pendingProjectReview(f.db);
 assert.equal(r.events[0].website.slug,"observations");assert.equal(r.events[0].browser.text,"Saved test record");
 const v=validateProjectVerdict(verdict(r,"completed",["event:1"],"Demonstrated the observation workflow."),r,[]);
 assert.equal(await commitProjectVerdict(f.db,r,v,"lease",now),true);
 assert.equal(await commitProjectVerdict(f.db,r,v,"lease",now),false);
 assert.equal(f.project().status,"completed");assert.equal(f.project().completed_at,now.toISOString());assert.equal(f.project().next_step,"");
 assert.equal(f.sqlite.prepare("SELECT count(*) n FROM events WHERE action='PROJECT_COMPLETION_VERIFIED'").get().n,1);
 assert.equal(JSON.parse(f.reviews()[0].resolution_json).events[0].browser.text,"Saved test record");
 assert.doesNotMatch(f.sqlite.prepare("SELECT content FROM events WHERE action='PROJECT_COMPLETION_VERIFIED'").get().content,/Saved test record/);
});
test("an unsupported premise is a revision recommendation, not completion or automatic abandonment",async t=>{
 const f=fixture(t);const e=f.event(1,"INSPECT_OK","No pollinator observed");
 await submitProjectCompletion(f.db,1,"No pollinators found",[e]);
 const r=await pendingProjectReview(f.db),v=validateProjectVerdict(verdict(r,"revise",["event:1"],"Insufficient observations to establish absence."),r,[]);
 assert.equal(await commitProjectVerdict(f.db,r,v,"lease",now),true);
 assert.equal(f.project().status,"active");assert.equal(f.reviews()[0].status,"revise");
});

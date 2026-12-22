import test from "node:test";
import assert from "node:assert/strict";
import {withoutDocumentEvents,withoutDocumentRetrieval} from "../src/workspace/document-policy.ts";

test("mixed historical retrieval keeps a journal entry mentioning a filename, not legacy note contents",()=>{
 const journal={source:"journal",id:2,text:JSON.stringify({content:"I added robots.txt to the Crop Timer website"})};
 const legacy={source:"document",id:"old.txt",text:"Archived note sentinel"};
 const oldReceipt={source:"episodic",id:3,text:JSON.stringify({kind:"tool",action:"WRITE_OK",content:"old.txt"})};
 const failedPick={source:"episodic",id:4,text:JSON.stringify({kind:"tool",action:"WRITE_ERROR",content:"WRITE FAILED: Inventory full"})};
 const original={query:"Crop Timer",hits:[legacy,journal,oldReceipt,failedPick]};
 const filtered=JSON.parse(withoutDocumentRetrieval(JSON.stringify(original)));
 assert.deepEqual(filtered,{query:"Crop Timer",hits:[journal,failedPick]});
 assert.equal(withoutDocumentRetrieval(JSON.stringify({path:"old.txt",revision:3,content:"Archived note sentinel"})),undefined);
 const events=[
  {kind:"thought",action:"WRITE_JOURNAL",content:"I added robots.txt to the Crop Timer website"},
  {kind:"tool",action:"WRITE_OK",content:"old.txt revision 3"},
  {kind:"thought",action:"ACT",content:"Revise old.txt"},
  {kind:"tool",action:"RETRIEVAL_OK",content:JSON.stringify(original)}
 ];
 const result=withoutDocumentEvents(events);
 assert.deepEqual(result,[events[0],{...events[3],content:JSON.stringify(filtered)}]);
});

test("disabling old notes preserves unrelated failures using the legacy shared WRITE_ERROR code",()=>{
 const failedNote={kind:"tool",action:"WRITE_ERROR",content:"WRITE FAILED: Document must contain 1-2000 characters"};
 const failedPick={kind:"tool",action:"WRITE_ERROR",content:"WRITE FAILED: Inventory full"};
 assert.deepEqual(withoutDocumentEvents([failedNote,failedPick]),[failedPick]);
});

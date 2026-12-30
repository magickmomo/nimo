import {test} from "node:test";
import assert from "node:assert/strict";
import {matchesWebsiteReceipt,pinWebsiteReceipt,validWebsiteRequirement,bindBrowserTargets,websiteProofReference} from "../../src/decision/website-proof-contract.ts";

const slug="field-log",other="different-log",release="a".repeat(40),old="b".repeat(40);
const proof=await websiteProofReference(slug,release);
const priorProof=await websiteProofReference(slug,old);
const open={action:"WEBSITE_OPENED",contains:"website:"+slug};
const publish={action:"WEBSITE_RELEASE_COMMITTED",contains:"website:"+slug};
const id={slug,revision:release,firstDraft:false};
const receipt={action:open.action,content:"Website browser WEBSITE_OPENED release proof "+proof+".",websiteReceipt:id};
const published={action:publish.action,content:"Website milestone WEBSITE_RELEASE_COMMITTED proof "+proof+".",websiteReceipt:id};
const pinned={...open,websiteRevision:release};
const sibling={...open,contains:"website:"+other};
const requirements=[publish,open,sibling];
const evidence=(name,requirement,receipt,expected,context=true)=>({name,requirement,receipt,expected,context});

export default {
  evidence:{match:matchesWebsiteReceipt,cases:[
    evidence("exact release observed",pinned,receipt,true),
    evidence("wrong slug",pinned,{...receipt,websiteReceipt:{...id,slug:other}},false),
    evidence("wrong revision",pinned,{...receipt,websiteReceipt:{...id,revision:old}},false),
    evidence("unbound stable browser target",open,receipt,false),
    evidence("missing private identity",pinned,{...receipt,websiteReceipt:undefined},false),
    evidence("failure is not success",pinned,{...receipt,action:"WEBSITE_OPEN_FAILED",content:"Could not open website."},false),
    evidence("legacy opaque proof is preserved",{...open,contains:proof},receipt,true,false),
    evidence("legacy proof for different release",{...open,contains:priorProof},receipt,false,false)
  ]},
  binding:{bind:pinWebsiteReceipt,cases:[
    {name:"publish binds only its later matching slug",requirements,index:0,receipt:published,expected:[publish,pinned,sibling]},
    {name:"a failed publication does not bind",requirements,index:0,receipt:{...published,action:"WEBSITE_RELEASE_FAILED"},expected:requirements},
    {name:"invalid release identity does not bind",requirements,index:0,receipt:{...published,websiteReceipt:{...id,revision:"invalid"}},expected:requirements}
  ]},
  extra(){
  test("website: planner permits deferred release, but never unbound browser evidence",()=>{
    assert.equal(validWebsiteRequirement([open],0,true),false);
    assert.equal(validWebsiteRequirement(requirements,1,true),true);
    assert.equal(validWebsiteRequirement(requirements,2,true),false);
    assert.deepEqual(bindBrowserTargets([open],{existing:[{id:slug,releaseProof:proof}]}),[{...open,contains:proof}]);
    assert.deepEqual(bindBrowserTargets(requirements,{existing:[{id:slug,releaseProof:priorProof}]}),requirements);
  });
  }
};

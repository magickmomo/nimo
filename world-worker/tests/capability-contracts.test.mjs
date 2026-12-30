import {test} from "node:test";
import assert from "node:assert/strict";
import {readdirSync} from "node:fs";
import {preflightConformance,evidenceConformance,bindingConformance} from "./capability-contracts/conformance.mjs";

const sourceDir=new URL("../src/decision/",import.meta.url);
const adaptersDir=new URL("./capability-contracts/",import.meta.url);
// A new named contract must ship a conformance adapter. The convention and
// review checklist also apply to capability logic outside this folder; this
// mechanical check cannot detect arbitrary semantic duplication.
const domains=readdirSync(sourceDir).filter(name=>/-(?:capabilities|proof-contract)\.ts$/.test(name)).map(name=>name.slice(0,-3)).sort();
const adapters=readdirSync(adaptersDir).filter(name=>name.endsWith(".mjs")&&name!=="conformance.mjs").map(name=>name.slice(0,-4)).sort();

test("each named capability contract has exactly one conformance adapter",()=>{
  assert.ok(domains.length>=2,"The farming and website references must be preserved");
  assert.deepEqual(adapters,domains);
});
for(const domain of domains){
  if(!adapters.includes(domain))continue; // the registration test fails explicitly
  const {default:spec}=await import(new URL(domain+".mjs",adaptersDir));
  test(domain+": registers at least one reusable facet",()=>{
    assert.ok(spec&&(spec.preflight||spec.evidence||spec.binding),"Missing conformance facet");
  });
  if(spec?.preflight)preflightConformance(domain,spec.preflight);
  if(spec?.evidence)evidenceConformance(domain,spec.evidence);
  if(spec?.binding)bindingConformance(domain,spec.binding);
  spec?.extra?.();
}

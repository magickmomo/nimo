// Offline: pass local owner-export page(s) or individual archive JSON files.
// Never fetch production or include personal memory statements in output.
import {readFileSync} from "node:fs";
import {evidenceForDecision} from "../src/memory/decision-evidence-trace.ts";
if(process.argv.length<3)throw Error("Usage: node scripts/audit-decision-evidence.mjs export.json [export2.json...]");
const rows=new Map();
for(const file of process.argv.slice(2)){
 const payload=JSON.parse(readFileSync(file,"utf8"));
 for(const row of Array.isArray(payload.records)?payload.records:[payload]){
   if(row.outcome?.status!=="selected")continue;
   const result=evidenceForDecision(row.request,row.outcome.decision);
   rows.set(row.traceId,{traceId:row.traceId,at:row.capturedAt,...result});
 }
}
const summary={};
for(const row of rows.values())summary[row.status]=(summary[row.status]??0)+1;
console.log(JSON.stringify({summary,decisions:[...rows.values()]},null,2));

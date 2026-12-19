import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {replay,allowance} from "./production-replay.mjs";

try {
  const [snapshot,at,flag]=process.argv.slice(2);
  const sql=readFileSync(snapshot,"utf8");
  const offline=flag==="--offline";
  assert.ok(flag===undefined||offline);
  const pence=8; // Keeps the combined experiment under the original 10p cap.
  const budget=allowance(pence);
  const matrix=[];
  for(const arm of ["control","no-goal"]){
    const result=await replay({sql,capturedAt:at,arm,decisions:offline?2:24,
      resumeCopy:true,...(offline?{respond:(payload)=>{
        const ctx=JSON.parse(payload.input.at(-1).content);
        if(arm==="no-goal")assert.ok(!Object.hasOwn(ctx,"currentIntention")&&!Object.hasOwn(ctx,"goalLimit"));
        return {now:{action:"remember",text:"Offline replay probe",intentDisposition:"keep"},next:[],doneWhen:null};
      }}:{paidCapPence:pence,sharedAllowance:budget})});
    matrix.push(result);
    if(offline)assert.equal(result.stop,"complete");
    if(result.stop==="cap"||result.stop==="unsettled"||result.stop==="unsupported_request")break;
  }
  if(matrix.length===2){
    assert.equal(matrix[0].snapshot,matrix[1].snapshot);
    assert.equal(matrix[0].capturedAt,matrix[1].capturedAt);
  }
  process.stdout.write(JSON.stringify({mode:offline?"scripted":"model",capturedAt:at,reconstructed:false,capPence:pence,
    totalMicroGBP:budget.total,matrix},null,2)+"\n");
}catch{
  console.error("Isolated snapshot replay could not finish. No raw snapshot, prompt, or API output was logged.");
  process.exitCode=1;
}

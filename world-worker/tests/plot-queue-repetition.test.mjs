import {test} from "node:test";
import assert from "node:assert/strict";
import {importTypeScript} from "./import-typescript.mjs";
const {trimRepeatedPlotSteps}=await importTypeScript(new URL("../src/decision/action-sequence.ts",import.meta.url));
const water=plotId=>({name:"water_plot",plotId});
const plant=plotId=>({name:"plant_seed",plotId});
const harvest=plotId=>({name:"harvest_crop",plotId});
test("a repeated plot operation stops the dependent tail",()=>{
 assert.deepEqual(trimRepeatedPlotSteps(water("plot_001"),[water("plot_001"),harvest("plot_001")]),[]);
 assert.deepEqual(trimRepeatedPlotSteps(plant("plot_001"),[water("plot_001"),water("plot_001")]),[water("plot_001")]);
 assert.deepEqual(trimRepeatedPlotSteps(water("plot_001"),[water("plot_002")]),[water("plot_002")]);
});
test("repeated consumable actions remain possible",()=>{
 const eat={name:"eat_fruit",fruit:"amber"};
 assert.deepEqual(trimRepeatedPlotSteps(eat,[eat,eat]),[eat,eat]);
});

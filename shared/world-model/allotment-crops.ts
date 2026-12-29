import {itemDefinition} from "./item-registry.ts";

/** Each packet plants one crop in an existing allotment plot. */
export const ALLOTMENT_CROPS={
  turnip:{seed:"seed_packet",produce:"crop",minutes:10,color:"#bd80b6"},
  carrot:{seed:"carrot_seeds",produce:"carrot",minutes:20,color:"#df8c46"},
  tomato:{seed:"tomato_seeds",produce:"tomato",minutes:30,color:"#cb615c"},
} as const;

export type AllotmentCrop=keyof typeof ALLOTMENT_CROPS;
type CropDefinition=(typeof ALLOTMENT_CROPS)[AllotmentCrop];
export type AllotmentSeed=CropDefinition["seed"];
export type AllotmentProduce=CropDefinition["produce"];

export const isAllotmentCrop=(id:string):id is AllotmentCrop=>
  Object.prototype.hasOwnProperty.call(ALLOTMENT_CROPS,id);
export const ALLOTMENT_SEEDS=Object.values(ALLOTMENT_CROPS).map(crop=>crop.seed);
export const isAllotmentSeed=(id:string):id is AllotmentSeed=>ALLOTMENT_SEEDS.some(seed=>id===seed);
export const allotmentGrowthMs=(crop:AllotmentCrop)=>ALLOTMENT_CROPS[crop].minutes*60_000;
export const allotmentLabel=(crop:AllotmentCrop)=>itemDefinition(ALLOTMENT_CROPS[crop].produce).label;
export const allotmentCropForSeed=(seed:AllotmentSeed):AllotmentCrop=>
  (Object.keys(ALLOTMENT_CROPS) as AllotmentCrop[]).find(crop=>ALLOTMENT_CROPS[crop].seed===seed)!;

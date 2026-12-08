import {ALLOTMENT_CROPS} from "./allotment-crops";
import {itemDefinition} from "./item-registry";

export const VENDING_ITEMS=[
  ...Object.values(ALLOTMENT_CROPS).map(({seed:id,produce,minutes})=>({
    id,label:itemDefinition(id).label,price:itemDefinition(id).buyPrice,available:true as const,
    description:`${itemDefinition(produce).label}: ${minutes} min after watering; sells for ${itemDefinition(produce).saleValue} coins.`,
  })),
  {id:"sketchpad",label:itemDefinition("sketchpad").label,price:itemDefinition("sketchpad").buyPrice,available:true,description:"A reusable sketchbook. After buying it, you can draw with pencil strokes."},
  {id:"mining_helmet",label:itemDefinition("mining_helmet").label,price:itemDefinition("mining_helmet").buyPrice,available:true,description:"A wearable helmet with a lamp. Worn on purchase; no bag slot."},
  {id:"mystery_box",label:itemDefinition("mystery_box").label,price:itemDefinition("mystery_box").buyPrice,available:false,description:"Coming soon. Contents are not yet defined; coins cannot be spent on it."},
] as const;

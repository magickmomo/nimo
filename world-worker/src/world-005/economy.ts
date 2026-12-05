import {cropMs,fruitMs,type Crop,type Save} from "./state";

export const prices = {seed:2,mystery:3,shovel:15,dibber:10,can:10,sapling:8};
export const landPrice=22;
export const salePrice = {turnip:3,"blue-strawberry":5,fruit:1};
export function requireThat(condition:unknown,message:string): asserts condition {
  if(!condition) throw new Error(message);
}
export function purchase(state:Save,item:string,random:()=>number) {
  requireThat(Object.hasOwn(prices,item),"Unknown shop item");
  const kind=item as keyof typeof prices;
  const price=prices[kind];
  requireThat(state.coins>=price,"Not enough coins");
  if(kind==="seed"||kind==="mystery") {
    requireThat(state.seedPackets.length<9,"Seed inventory is full");
    const crop:Crop=kind==="mystery"&&random()<0.23?"blue-strawberry":"turnip";
    state.seedPackets.push(crop);
  } else if(kind==="sapling") {
    requireThat(state.saplings<3,"Sapling inventory is full");
    state.saplings++;
  } else {
    requireThat(!state.tools[kind],"Tool already owned");
    state.tools[kind]=true;
  }
  state.coins-=price;
  return `Bought ${item} for ${price} coins`;
}
export const growthTime = (crop:Crop) => crop==="turnip" ? cropMs : cropMs*2;
export function pickFruit(state:Save,now:number) {
  requireThat(now>=state.fruitAvailableAt,"Fruit is still regrowing");
  requireThat(state.produce.fruit<9,"Fruit inventory is full");
  state.produce.fruit++;
  state.fruitAvailableAt=now+fruitMs;
  return "Picked fruit";
}

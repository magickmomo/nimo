import type {Point} from "../../../shared/world-model/map-layout";
import {distance,distanceToObject,expansion,objects,owned,same,start} from "./layout";
import {observe,positioned} from "./observation";
import {garden} from "./gardening";
import {cap,currentFullness,type Save,type Turn} from "./state";
import {landPrice,pickFruit,prices,purchase,requireThat,salePrice} from "./economy";

export type Choice = {name:string; target?:Point; item?:string};
export type BrainPort = (input:ReturnType<typeof observe>)=>Promise<Choice>;
export type Command = {id:string; observationVersion:number; choice:Choice};
type Result = {state:Save; trace:Turn; replayed:boolean};

export function parseCommand(value:unknown):Command {
  requireThat(value&&typeof value==="object","Expected a turn object");
  const {id,observationVersion,choice}=value as Partial<Command>;
  requireThat(typeof id==="string" && /^[a-zA-Z0-9_-]{1,64}$/.test(id),"Invalid turn ID");
  requireThat(typeof observationVersion==="number" && Number.isSafeInteger(observationVersion)&&observationVersion>=0,"Invalid observation version");
  requireThat(choice&&typeof choice.name==="string"&&/^[a-z]{1,25}$/.test(choice.name),"Invalid action");
  requireThat(choice.item===undefined||typeof choice.item==="string"&&/^[a-z-]{1,25}$/.test(choice.item),"Invalid item");
  requireThat(choice.target===undefined||choice.target&&[choice.target.x,choice.target.y].every(Number.isSafeInteger),"Invalid target");
  return {id,observationVersion,choice:{name:choice.name,item:choice.item,target:choice.target&&{x:choice.target.x,y:choice.target.y}}};
}

export function runTurn(saved:Save,command:Command,now:number,random:()=>number):Result {
  const {id,observationVersion,choice}=command;
  const selected=JSON.stringify(choice);
  const previous=saved.turns.find(t=>t.id===id);
  if(previous) {
    requireThat(previous.selected===selected&&previous.observationVersion===observationVersion,"Turn ID is already in use");
    return {state:saved,trace:previous,replayed:true};
  }
  requireThat(saved.turns.length<cap,"Manual experiment limit reached");
  requireThat(observationVersion===saved.version,"Stale observation; request a fresh version");
  const next=structuredClone(saved);
  next.fullness=currentFullness(saved,now);
  next.fullnessAt=now;
  const observation=observe(saved,now);
  const trace:Turn={
    id,observationVersion,appliedVersion:observationVersion+1,
    input:{position:observation.position,offeredActions:observation.actions},
    selected,outcomeSubject:choice.item??(choice.target?`${choice.target.x},${choice.target.y}`:choice.name),at:now,applied:false,outcome:"",route:[],
    delta:{coins:0,water:0,expanded:false},
  };
  let state=next;
  try {
    trace.outcome=execute(next,choice,now,random,trace.route);
    trace.applied=true;
    trace.delta={coins:next.coins-saved.coins,water:next.water-saved.water,expanded:next.expanded&&!saved.expanded};
  } catch(e) {
    state=structuredClone(saved);
    trace.route=[];
    trace.outcome=e instanceof Error?e.message:"World rejected the action";
  }
  state.version++;
  state.turns.push(trace);
  return {state,trace,replayed:false};
}

function execute(state:Save,{name,target,item}:Choice,now:number,random:()=>number,route:Point[]) {
  const here=state.position;
  const near=(id:string)=>requireThat(objects.some(o=>o.id===id&&distanceToObject(here,o)===1),`Stand beside ${id} first`);
  if(name==="walk"){
    requireThat(target&&owned(target,state.expanded),"Target is outside owned land");
    const path=positioned(state).shortestPath(here,target);
    requireThat(path&&path.length>1,"No new reachable destination");
    route.push(...path);
    state.position=target;
    state.energy=Math.max(0,state.energy-(path.length-1));
    return "Walked to destination";
  }
  if(name==="wait") return "Waited";
  if(name==="inspect"){
    const object=objects.find(o=>o.id===item&&distanceToObject(here,o)===1);
    requireThat(object,"Stand beside the object first");
    if(object.id==="shop") return `Shop prices: ${JSON.stringify(prices)}; produce sale: ${JSON.stringify(salePrice)}. Adjacent land: ${landPrice} coins.`;
    if(object.id==="fruit-tree") return now>=state.fruitAvailableAt?"Fruit is ready to pick":"The fruit is still regrowing";
    return `Inspected ${object.id}`;
  }
  if(name==="rest"){near("bench");state.energy=Math.min(100,state.energy+20);return "Rested on bench";}
  if(name==="pick"){near("fruit-tree");return pickFruit(state,now);}
  if(name==="eat"){
    const food=item??"fruit";
    requireThat(Object.hasOwn(state.produce,food),"Unknown food");
    const product=food as keyof typeof state.produce;
    requireThat(state.produce[product]>0,`No ${food} to eat`);
    state.produce[product]--;state.fullness=Math.min(100,state.fullness+(product==="turnip"?20:25));return `Ate ${food}`;
  }
  if(name==="refill"){near("well");requireThat(state.tools.can&&state.water<2,"No can or can is already full");state.water=2;return "Refilled can";}
  if(name==="buy"){near("shop");return purchase(state,item??"",random);}
  if(name==="recover"){
    near("shop");
    requireThat(!state.seedPackets.length&&state.coins<2&&!Object.values(state.tiles).some(t=>t.plant&&t.plant.crop!=="sapling"),"Seed recovery is only for insolvency");
    state.seedPackets.push("turnip");return "Recovered a starter seed";
  }
  if(name==="sell"||name==="store"||name==="take"){
    near(name==="sell"?"shop":"chest");
    requireThat(item&&Object.hasOwn(salePrice,item),"Unknown produce");
    const product=item as keyof typeof salePrice;
    const from=name==="take"?state.storedProduce:state.produce;
    const to=name==="take"?state.produce:state.storedProduce;
    requireThat(from[product]>0,"No produce to transfer");
    requireThat(name==="sell"||to[product]<(name==="take"?9:27),"Destination storage is full");
    from[product]--;
    if(name==="sell"){state.coins+=salePrice[product];return `Sold ${product} for ${salePrice[product]} coins`;}
    to[product]++;return `${name==="take"?"Took":"Stored"} ${product}`;
  }
  if(name==="unlock"){
    requireThat(target&&same(target,expansion)&&owned(here,false)&&distance(here,expansion)===1,"Stand beside the expansion square first");
    requireThat(!state.expanded&&state.coins>=landPrice,"Land already owned or not enough coins");
    state.coins-=landPrice;state.expanded=true;return "Unlocked new land";
  }
  if(["prepare","sapling","plant","water","harvest","collect","remove"].includes(name)){
    requireThat(target&&!same(target,here)&&!same(target,start),"Choose a neighbouring garden tile");
    return garden(state,name,target,now);
  }
  throw new Error("Action is not available in World 005");
}

/** Adapter boundary for future capped runs. The brain chooses; it never executes
 * or writes the save. A caller must still commit through runTurn atomically.
 * No production brain or model provider is wired to this preview yet.
 */
export async function prepareBrainTurn(save:Save,id:string,now:number,brain:BrainPort) {
  return parseCommand({
    id,observationVersion:save.version,choice:await brain(structuredClone(observe(save,now))),
  });
}

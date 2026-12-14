// The compiler uses only observed targets and the same world rules as execution.
export async function travelPreconditions(world, DB, db, time){
  const position=db.prepare("SELECT x,y FROM world_position").get();
  const state=JSON.parse(db.prepare("SELECT state FROM world WHERE id=1").get().state);
  const perception=world.modelPerception(position,world.WORLD_SIZE);
  const [bag,vending,sketchbook]=await Promise.all([
    world.gardenSnapshot(DB,time),world.vendingSnapshot(DB),world.sketchbookSnapshot(DB,true),
  ]);
  const oracle=db.prepare("SELECT status FROM oracle_queries").all();
  const trees=db.prepare("SELECT id,stock,last_seen_stock FROM world_food_trees").all();
  const visible=new Set(perception.visibleObjects.map(o=>o.id));
  const seenTree=id=>visible.has(id)&&trees.some(t=>t.id===id&&(t.last_seen_stock??0)>0);
  const readyTree=id=>trees.some(t=>t.id===id&&t.stock>0);
  const resource=blocker=>blocker?world.describeResourceBlocker(blocker):null;
  const rules={
    ask_oracle:{
      targets:["oracle_001"],near:world.adjacentToOracle,
      blocker:()=>oracle.some(q=>["pending","researching"].includes(q.status))?"Oracle is busy."
        :oracle.length>=world.ORACLE_FREE_DAILY?"Oracle questions for this run are used.":null,
    },
    write_code_draft:{
      targets:["terminal_001"],near:world.isByTerminal,
      blocker:()=>state.lastTerminalAttemptDay===new Date(time).toISOString().slice(0,10)?"Terminal already used today.":null,
    },
    pick_fruit:{
      targets:trees.map(t=>t.id).filter(seenTree),near:(p,id)=>perception.directions.some(d=>d.objectId===id&&d.canInspect),
      field:"treeId",blocker:id=>!readyTree(id)?"Fruit is unavailable.":bag.inventoryUsed>=bag.capacity?"Bag full. Free one slot.":null,
    },
    harvest_crop:{
      targets:bag.plots.filter(p=>visible.has(p.id)||perception.visibleTiles.some(t=>t.x===p.x+1&&t.y===p.y+1)).map(p=>p.id),
      field:"plotId",near:(p,id)=>world.adjacent(p,bag.plots.find(plot=>plot.id===id)),
      blocker:id=>{
        const plot=bag.plots.find(p=>p.id===id);
        return plot.ready?resource(world.harvestResourceBlocker(plot.crop??"turnip",bag)):"Crop is not ready.";
      },
      point:id=>bag.plots.find(p=>p.id===id),
    },
    buy_item:{
      targets:vending.items.filter(i=>i.available&&(i.id!=="sketchpad"||!sketchbook.owned)).map(i=>i.id),
      field:"itemId",object:vending.machineId,near:world.isAdjacentToVending,
      blocker:id=>resource(world.purchaseResourceBlocker(id,vending.coins,bag)),
    },
  };
  function route(rule,id,targets){
    if(rule.point){
      const plot=rule.point(id);
      const paths=[[0,-1],[-1,0],[1,0],[0,1]].map(([dx,dy])=>({x:plot.x+dx,y:plot.y+dy}))
        .filter(world.isWalkable).map(p=>world.shortestPath(position,p)).filter(Boolean)
        .sort((a,b)=>a.length-b.length);
      const end=paths[0]?.at(-1);
      return end?{action:"travel_to",x:end.x+1,y:end.y+1}:null;
    }
    const objectId=rule.object??id;
    if(!targets.includes(objectId))return null;
    try{world.objectTravelDestination(position,objectId,perception);}
    catch{return null;}
    return {action:"travel_to_object",objectId};
  }
  function eligibility(action,id){
    const rule=rules[action];
    if(!rule?.targets.includes(id))return null;
    return {rule,blocker:rule.blocker(id),near:rule.near(position,id)};
  }
  function inspect(action,id,targets){
    const access=eligibility(action,id);
    if(!access)return null;
    return {...access,move:!access.blocker&&!access.near?route(access.rule,id,targets):null};
  }
  return {
    availability(targets){
      const reachable=[],blocked=[];
      if(!vending.inspected&&targets.includes(vending.machineId))blocked.push("buy_item needs a vending inspection.");
      for(const [action,rule] of Object.entries(rules))for(const id of rule.targets){
        const access=inspect(action,id,targets);
        const label=rule.field?`${action}(${id})`:action;
        if(access.move)reachable.push(label);
        if(access.blocker)blocked.push(`${label} ${access.blocker}`);
      }
      return {reachable,blocked};
    },
    compile(now,targets){
      const rule=rules[now?.action];
      if(!rule)return;
      const id=rule.field?now[rule.field]:rule.targets[0];
      const access=inspect(now.action,id,targets);
      if(!access?.move)return;
      const {action,goal,intentDisposition,...args}=now;
      try{
        const {toolCall:tool}=world.validateDecision({
          action:"ACT",toolCall:{name:action,...args},goal,intentDisposition,monologue:action,activity:action,
        },false);
        return {move:{...access.move,goal,intentDisposition:intentDisposition==="complete"?"keep":intentDisposition},
          tool,destination:rule.object??id,complete:intentDisposition==="complete"};
      }catch{return;}
    },
    canContinue(tool){
      const rule=rules[tool?.name];
      const id=rule?.field?tool[rule.field]:rule?.targets[0];
      const access=eligibility(tool?.name,id);
      return !!access?.near&&!access.blocker;
    },
  };
}

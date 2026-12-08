"use client";

import {useEffect,useState} from "react";

type Step = {name:string;objectId?:string;treeId?:string;fruit?:string;itemId?:string;plotId?:string;seed?:string;item?:string;kind?:string;quantity?:number};
type Queue = {enabled:boolean;remaining:Step[];lastPlan:{at:string;steps:Step[]}|null};

const labels:Record<string,string>={
  travel_to_object:"Go to",pick_fruit:"Pick fruit from",eat_fruit:"Eat",
  buy_item:"Buy",plant_seed:"Plant",water_plot:"Water",harvest_crop:"Harvest",
  sell_item:"Offer to sell",confirm_sale:"Sell quantity",discard_fruit:"Discard",
  discard_wildflower:"Discard",take_can:"Take watering can",fill_can:"Refill watering can",
};
function stepText(step:Step,names:Record<string,string>){
  const target=step.objectId??step.treeId??step.plotId??step.fruit??step.itemId??step.item??step.kind??step.quantity;
  const display=target===undefined?"":(names[String(target)]??String(target).replaceAll("_"," "));
  const title=labels[step.name]??step.name.replaceAll("_"," ");
  return step.name==="plant_seed"&&step.seed
    ? `${title} ${step.seed.replaceAll("_"," ")} in ${display}`
    : [title,display].filter(Boolean).join(" ");
}
export default function ActionQueuePanel({active,names}:{active:boolean;names:Record<string,string>}){
  const [queue,setQueue]=useState<Queue|null>(null);
  useEffect(()=>{
    if(!active){setQueue(null);return;}
    const controller=new AbortController();
    let timer:number|undefined;
    const load=async()=>{
      try{
        if(document.visibilityState==="visible"){
          const response=await fetch("/api/world/action-queue",{cache:"no-store",signal:controller.signal});
          if(!response.ok)throw Error();
          const data=await response.json() as Queue;
          if(!controller.signal.aborted)setQueue(data);
        }
      }catch{
        if(!controller.signal.aborted)setQueue(null);
      }finally{
        if(!controller.signal.aborted)timer=window.setTimeout(()=>void load(),5000);
      }
    };
    void load();
    return ()=>{controller.abort();window.clearTimeout(timer);};
  },[active]);
  if(!active)return null;
  return <section aria-label="Action queue" className="world-budget-summary">
    <h3>Action queue</h3>
    {!queue?<p className="meta">Queue unavailable or still loading.</p>:!queue.enabled
      ?<p className="meta">Action plans are turned off in this world.</p>
      :<>
        {queue.remaining.length?<ol aria-label="Queued actions">{queue.remaining.map((step,i)=><li key={i}>{stepText(step,names)}</li>)}</ol>
          :<p className="meta">No actions queued right now.</p>}
        {queue.lastPlan&&<p className="meta">Last proposed plan: {queue.lastPlan.steps.map(step=>stepText(step,names)).join(" → ")}. Proposed steps may not all have run.</p>}
      </>}
  </section>;
}

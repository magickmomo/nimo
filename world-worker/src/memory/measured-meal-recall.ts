import type {ActionMenu} from "../action-menu";

/** Read the engine's durable measured outcomes directly. Legacy fruit and
 * generic meals share one identity; zero and negative effects are useful too. */
export async function measuredMealFacts(db:D1Database,menu:ActionMenu,
  trees:readonly {id:string;seen_fruit:string|null;last_seen_stock:number|null}[],includeKnown:boolean){
  const carried=[...new Set([...menu.heldFruit,...(menu.edibleItems??[])])];
  // An observed food effect remains relevant when a known tree is empty, or
  // temporarily out of reach. Current stock and permissions remain separate.
  const known=includeKnown?trees.flatMap(t=>t.seen_fruit?[t.seen_fruit]:[]):[];
  const targets=[...new Set([...carried.sort(),...known.sort()])].slice(0,24);
  if(!targets.length)return [];
  const keys=targets.flatMap(target=>[
    JSON.stringify(["eat_item",target,""]),
    ...(menu.heldFruit.includes(target as typeof menu.heldFruit[number])||known.includes(target)
      ?[JSON.stringify(["eat_fruit",target,""])]:[]),
  ]);
  const rows=await db.prepare(`SELECT a.lookup_key,e.samples,e.total,e.minimum,e.maximum
    FROM action_effects e JOIN action_outcomes a ON a.lookup_key=e.lookup_key
    WHERE e.metric='fullness' AND a.lookup_key IN (SELECT value FROM json_each(?))`)
    .bind(JSON.stringify(keys)).all<{lookup_key:string;samples:number;total:number;minimum:number;maximum:number}>();
  const grouped=new Map<string,{samples:number;total:number;minimum:number;maximum:number}>();
  for(const row of rows.results){
    const [,target]=JSON.parse(row.lookup_key) as [string,string,string];
    const prior=grouped.get(target);
    grouped.set(target,prior?{samples:prior.samples+row.samples,total:prior.total+row.total,
      minimum:Math.min(prior.minimum,row.minimum),maximum:Math.max(prior.maximum,row.maximum)}:row);
  }
  const signed=(n:number)=>{const v=Math.round(n*100)/100;return (v>0?"+":"")+v;};
  return targets.flatMap(target=>{
    const e=grouped.get(target);
    if(!e)return [];
    const effect=e.minimum===e.maximum?(e.minimum===0?"unchanged":signed(e.minimum))
      :`mean ${signed(e.total/e.samples)} [${signed(e.minimum)},${signed(e.maximum)}]`;
    return [{target,fact:`eat_item(${target}): fullness ${effect} (n=${e.samples})`}];
  });
}

// Reconstruct audited public-world fields from the 06:32 UTC turn. No raw
// prompts, private thoughts, production database dump or user files are used.
export function seedPreMeal(sqlite,start) {
  const past=new Date(start-3600000).toISOString();
  const thought="I am considering the fruit and what to do next.";
  sqlite.prepare("UPDATE world SET state=json_set(state,'$.emotions.hunger',0.82,'$.emotions.curiosity',0.48,'$.currentGoal','Investigate fruit and identify a useful food source','$.lastTick',?),next_tick=? WHERE id=1").run(new Date().toISOString(),new Date().toISOString());
  sqlite.exec("UPDATE world_position SET x=5,y=10 WHERE id=1; UPDATE world_settings SET hunger_rate=0.004 WHERE id=1;");
  sqlite.exec("INSERT INTO world_food_inventory(fruit) VALUES('red'),('red'); DELETE FROM garden_inventory; INSERT INTO garden_inventory(kind,water_units) VALUES('watering_can',3),('crop',0),('crop',0),('crop',0),('crop',0); INSERT INTO wildflower_inventory(kind) VALUES('wildflower'),('wildflower');");
  sqlite.prepare("INSERT OR IGNORE INTO nimo_sketchbook(id,owned_at,purchase_key) VALUES(1,?,?)").run(past,"pre-meal-fixture");
  for(const [i,count] of [1,2,1,2,2].entries())sqlite.prepare("UPDATE world_food_trees SET seen_fruit=fruit,last_seen_stock=?,last_inspected_at=? WHERE id=?").run(count,past,"tree_00"+(i+1));
  const journal=sqlite.prepare("INSERT INTO events(kind,content,action,created_at) VALUES(?,?,?,?)");
  journal.run("tool","Ate amber fruit. Fullness 25% → 60% (+35 percentage points).","EAT_OK",past);
  journal.run("tool","Ate red fruit. Fullness 40% → 22% (-18 percentage points).","EAT_OK",past);
  const memo=sqlite.prepare("INSERT INTO consolidated_memories_v2(subject,statement,category,confidence,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?)");
  memo.run("food:red_fruit_effect_on_fullness","Red fruit reduced fullness in an earlier recorded meal.","food",0.95,"established",past,past);
  memo.run("food:amber_fruit_effectiveness_for_fullness_restoration","Amber fruit raised fullness in an earlier recorded meal.","food",0.95,"established",past,past);
  memo.run("navigation:verified_travel_to_tree_003_for_resource_gathering","Tree 003 has been reached before and grows red fruit.","experience",0.90,"established",past,past);
  for(let i=0;i<7;i++){
    const stamp=new Date(start-(7-i)*180000).toISOString();
    const action=i===1?"RESTED":"THINK";
    const result=journal.run(action==="THINK"?"thought":"tool",action==="THINK"?thought:"RESTED: Sat quietly on the garden nook bench.",action,stamp);
    if(action==="THINK")sqlite.prepare("INSERT INTO structured_thoughts(event_id,trace_id,thought_json) VALUES(?,?,?)")
      .run(result.lastInsertRowid,-(i+1),JSON.stringify({purpose:"evaluation",assessment:thought,nextStep:null,evidenceEventIds:[]}));
  }
  const used=sqlite.prepare("SELECT (SELECT count(*) FROM world_food_inventory)+(SELECT count(*) FROM garden_inventory)+(SELECT count(*) FROM wildflower_inventory) used").get().used;
  if(used!==9)throw Error("Pre-meal fixture must start with a full nine-slot bag");
}

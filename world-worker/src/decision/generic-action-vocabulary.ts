// Shared model-facing vocabulary for actor, planner and owner settings.
// Executor action IDs remain unchanged in persisted records.
type Alias={action:string; selector?:{key:"kind"|"operation";value:string}; field?:string; fixedTarget?:string};
const alias=(action:string,field?:string,kind?:string):Alias=>({action,field,...(kind?{selector:{key:"kind",value:kind}}:{})});
const operation=(action:string,value:string,field?:string):Alias=>({action,field,selector:{key:"operation",value}});
export const aliases:Record<string,Alias>={
  travel_to:alias("travel",undefined,"tile"),
  travel_to_object:alias("travel","objectId","object"),
  inspect:alias("inspect","direction","direction"),
  inspect_artwork:alias("inspect","sketchId","artwork"),
  inspect_discovery_marker:alias("inspect",undefined,"marker"),
  remember_object:alias("note","objectId"),
  drop_item:alias("drop","itemId"),
  pick_up_item:alias("collect","itemId","ground_item"),
  pick_fruit:alias("collect","treeId","fruit"),
  pick_flowers:alias("collect","patchId","flowers"),
  take_can:{...alias("collect",undefined,"equipment"),fixedTarget:"watering_can"},
  fill_can:{...alias("fill"),fixedTarget:"watering_can"},
  edit_wildflower_patch:alias("edit_world","patchId","wildflower_patch"),
  plant_seed:alias("plant","plotId","plot"),
  plant_wildflower_seed:alias("plant","direction","wildflower"),
  discard_fruit:alias("discard","fruit","fruit"),
  discard_wildflower:alias("discard","kind","garden_item"),
  eat_item:alias("eat","item"),
  buy_item:alias("buy","itemId"),
  sell_item:operation("sell","quote","item"),
  confirm_sale:operation("sell","confirm"),
  cancel_sale:operation("sell","cancel"),
  water_plot:alias("water","plotId"),
  harvest_crop:alias("harvest","plotId"),
  create_project:operation("project","create"),
  update_project:operation("project","update","projectId"),
  start_sketch:operation("sketch","start"),
  draw_strokes:operation("sketch","draw","sketchId"),
  draw_program:operation("sketch","program","sketchId"),
  finish_sketch:operation("sketch","finish","sketchId"),
  set_sketch_paper:operation("sketch","paper","sketchId"),
  review_sketch:operation("sketch","review","sketchId"),
  undo_sketch_stroke:operation("sketch","undo","sketchId"),
  hang_artwork:alias("display","sketchId","artwork"),
  ask_oracle:{...alias("ask"),fixedTarget:"oracle"},
  expand_world:alias("propose_world_change"),
};
export function genericActionName(name:string){return aliases[name]?.action??name;}
export function genericActionNames(names:readonly string[]){return [...new Set(names.map(genericActionName))];}

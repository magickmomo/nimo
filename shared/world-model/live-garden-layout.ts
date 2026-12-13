import type {GardenLayout,Point,WorldObject} from "./map-layout";

// Edit this board to move fixed landmarks. Put the token on its new tile and
// restore the old tile to "..". Keep token IDs stable for existing saves.
// Coordinates shown here and in the garden are one-based; the engine is not.
export const GARDEN_TILE_ROWS=[
  // 01 02 03 04 05 06 07 08 09 10 11 12 13 14 15 16
    ".. .. .. .. .. .. .. .. .. .. .. .. .. .. .. ..", // 01
    ".. T1 .. .. T5 .. T2 .. .. .. .. .. .. .. .. ..", // 02
    ".. .. .. R1 .. .. .. .. .. .. .. .. .. .. .. ..", // 03
    ".. .. .. .. .. .. .. VM .. .. .. .. .. .. .. ..", // 04
    ".. .. .. .. ST .. .. .. .. .. .. SH .. .. .. ..", // 05
    ".. .. S1 .. .. .. R2 .. .. .. .. .. .. .. .. ..", // 06
    ".. .. .. .. .. .. .. T3 .. .. .. .. .. .. .. ..", // 07
    ".. T4 .. .. .. S2 .. .. .. .. WE .. .. .. .. ..", // 08
    ".. .. .. .. .. .. .. .. .. .. .. .. .. .. .. ..", // 09
    ".. .. .. .. .. GA .. .. .. .. .. .. .. .. .. ..", // 10
    ".. .. .. .. .. .. .. .. .. .. P1 P2 .. .. .. ..", // 11
    ".. .. .. .. .. .. .. PC .. .. P3 P4 .. .. .. ..", // 12
    ".. .. .. .. .. BN .. .. .. .. .. .. .. .. .. ..", // 13
    ".. OR .. .. .. .. .. .. .. .. .. .. .. .. .. ..", // 14
    ".. .. .. .. .. .. .. .. .. .. .. .. .. .. .. ..", // 15
    ".. .. .. .. .. .. .. .. .. .. .. .. .. .. .. ..", // 16
] as const;

// ST = default starting tile; .. = no fixed landmark anchored here.
// P1–P4 are the allotments' base positions. Saved plot rows are authoritative
// in an existing world, so moving a plot also needs a matching saved-state update.
export const GARDEN_LANDMARKS={
  T1:{id:"tree_001",kind:"tree"},
  T2:{id:"tree_002",kind:"tree"},
  T3:{id:"tree_003",kind:"tree"},
  T4:{id:"tree_004",kind:"tree"},
  T5:{id:"tree_005",kind:"tree"},
  R1:{id:"rock_001",kind:"rock"},
  R2:{id:"rock_002",kind:"rock"},
  S1:{id:"shrub_001",kind:"shrub"},
  S2:{id:"shrub_002",kind:"shrub"},
  VM:{id:"vending_001",kind:"machine"},
  SH:{id:"store_001",kind:"store"},
  WE:{id:"well_001",kind:"well"},
  P1:{id:"plot_001",kind:"plot"},
  P2:{id:"plot_002",kind:"plot"},
  P3:{id:"plot_003",kind:"plot"},
  P4:{id:"plot_004",kind:"plot"},
  BN:{id:"garden_nook_001",kind:"garden_nook"},
  GA:{id:"gallery_wall_001",kind:"gallery_wall"},
  PC:{id:"terminal_001",kind:"terminal"},
  OR:{id:"oracle_001",kind:"oracle"},
} as const satisfies Record<string,Omit<WorldObject,keyof Point>>;

export const GARDEN_FOOTPRINTS = {
  garden_nook_001: {width:1,height:2,offsetY:-1}, // anchor + one tile north
  oracle_001: {width:2,height:2}, // anchor + tiles to the east and south
  // Shop has a 3D overhang, but still only one collision tile.
} as const satisfies NonNullable<GardenLayout["footprints"]>;

const SIZE=16; // The existing world and its persisted coordinates are 16×16.
type Legend=Record<string,Omit<WorldObject,keyof Point>>;
export function decodeGardenTiles<L extends Legend>(rows:readonly string[],legend:L,size:number){
  if(rows.length!==size)throw new Error(`Expected ${size} garden rows, got ${rows.length}`);
  const positions=new Map<string,Point>();
  rows.forEach((row,y)=>{
    const tokens=row.trim().split(/\s+/);
    if(tokens.length!==size)throw new Error(`Garden row ${y+1} needs ${size} tiles, got ${tokens.length}`);
    tokens.forEach((token,x)=>{
      if(token==="..")return;
      if(token!=="ST"&&!Object.hasOwn(legend,token))
        throw new Error(`Unknown garden token ${token} at (${x+1}, ${y+1})`);
      if(positions.has(token))throw new Error(`Duplicate garden token ${token} at (${x+1}, ${y+1})`);
      positions.set(token,{x,y});
    });
  });
  const place=(token:string)=>{
    const point=positions.get(token);
    if(!point)throw new Error(`Missing garden token ${token}`);
    return point;
  };
  // Landmark IDs retain their existing order for menu, perception and tests.
  const landmarks=Object.fromEntries(Object.entries(legend).map(([token,object])=>
    [token,{...object,...place(token)}])) as {[K in keyof L]:L[K]&Point};
  return {landmarks,startPosition:place("ST")};
}

const parsed=decodeGardenTiles(GARDEN_TILE_ROWS,GARDEN_LANDMARKS,SIZE);
export const LIVE_GARDEN_LANDMARKS=parsed.landmarks;
export const LIVE_GARDEN_LAYOUT = {
  size: SIZE,
  startPosition: parsed.startPosition,
  perceptionRadius: 4,
  objects: Object.values(LIVE_GARDEN_LANDMARKS),
  footprints: GARDEN_FOOTPRINTS,
  oracle: {objectId:LIVE_GARDEN_LANDMARKS.OR.id,interactionRadius:2},
} satisfies GardenLayout;

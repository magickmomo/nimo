import type {Point,WorldObject} from "../../../shared/world-model/map-layout";

type Zone={name:string;x:number;y:number;width:number;depth:number};
export const CONCEPT_ZONES:readonly Zone[]=[
  {name:"Shop",x:1,y:5,width:3,depth:3},
  {name:"Well",x:8,y:6,width:2,depth:2},
  {name:"Oracle",x:12,y:1,width:3,depth:3},
  {name:"Orchard",x:5,y:0,width:6,depth:4},
  {name:"Vending machine",x:14,y:7,width:1,depth:1},
  {name:"Allotments",x:1,y:11,width:4,depth:3},
  {name:"Bench and gallery",x:12,y:11,width:3,depth:3},
  {name:"Entrance arch",x:7,y:15,width:2,depth:1},
];
export const CONCEPT_POSITION={x:8,y:10};
export const CONCEPT_SHOP_CENTER={x:2,z:6};
export const CONCEPT_SHOP_SCALE=2.92/4.92;
export const PATH_HALF_WIDTH=.32;
export const CONCEPT_PLOTS=Array.from({length:8},(_,i)=>({
  id:`plot_00${i+1}`,kind:"plot" as const,x:1+i%4,y:11+Math.floor(i/4),
}));
export const CONCEPT_OBJECTS:readonly WorldObject[]=[
  {id:"store_001",kind:"store",x:1,y:5},
  {id:"well_001",kind:"well",x:8.5,y:6.5},
  {id:"oracle_001",kind:"oracle",x:12.5,y:1.5},
  {id:"vending_001",kind:"machine",x:14,y:7},
  {id:"garden_nook_001",kind:"garden_nook",x:12,y:13},
  {id:"gallery_wall_001",kind:"gallery_wall",x:12,y:11},
  {id:"tree_001",kind:"tree",x:5,y:1},{id:"tree_002",kind:"tree",x:7,y:1},
  {id:"tree_003",kind:"tree",x:9,y:1},{id:"tree_004",kind:"tree",x:6,y:3},
  {id:"tree_005",kind:"tree",x:9,y:3},
  {id:"rock_001",kind:"rock",x:15,y:3},{id:"rock_002",kind:"rock",x:11,y:2},
  {id:"shrub_001",kind:"shrub",x:0,y:8},{id:"shrub_002",kind:"shrub",x:14,y:13},
  ...CONCEPT_PLOTS,
];
export const CONCEPT_ARCH={id:"entrance_arch",kind:"entrance_arch" as const,x:8,y:15};
export const CONCEPT_FLOWERS=[
  {id:"preview_flowers_1",x:0,y:6,blooms:3},{id:"preview_flowers_2",x:4,y:13,blooms:3},
  {id:"preview_flowers_3",x:11,y:0,blooms:2},{id:"preview_flowers_4",x:14,y:11,blooms:3},
  {id:"preview_flowers_5",x:9,y:15,blooms:2},{id:"preview_flowers_6",x:6,y:14,blooms:3},
  {id:"preview_flowers_7",x:0,y:2,blooms:2},{id:"preview_flowers_8",x:15,y:6,blooms:2},
];
export const PATH_RUNS:readonly (readonly Point[])[]=[
  [{x:8,y:15},{x:8,y:8}], // entrance → well
  [{x:8,y:9},{x:2,y:9},{x:2,y:8}], // shop
  [{x:3,y:9},{x:3,y:10}], // allotments
  [{x:8,y:12},{x:11,y:12}], // gallery and bench
  [{x:8,y:9},{x:14,y:9},{x:14,y:8}], // vending
  [{x:6,y:9},{x:6,y:5},{x:7,y:5},{x:7,y:4}], // orchard
  [{x:11,y:9},{x:11,y:5},{x:13,y:5},{x:13,y:4}], // oracle
];
const key=(x:number,y:number)=>`${x}:${y}`;
type Arms={north?:true;east?:true;south?:true;west?:true};
function pathTiles(){
  const tiles=new Map<string,Point&Arms>();
  function get(x:number,y:number){
    const id=key(x,y),tile=tiles.get(id)??{x,y};
    tiles.set(id,tile);return tile;
  }
  for(const run of PATH_RUNS){
    for(let i=1;i<run.length;i++){
      const a=run[i-1],b=run[i],dx=Math.sign(b.x-a.x),dy=Math.sign(b.y-a.y);
      const toward=dx>0?"east":dx<0?"west":dy>0?"south":"north";
      const back=dx>0?"west":dx<0?"east":dy>0?"north":"south";
      for(let x=a.x,y=a.y;x!==b.x||y!==b.y;x+=dx,y+=dy){
        get(x,y)[toward]=true;get(x+dx,y+dy)[back]=true;
      }
    }
  }
  return tiles;
}
export const PATH_TILES=pathTiles();

// Both the painted gravel and the grass mask use the same cardinal road connections.
export function onConceptPath(x:number,y:number){
  const ix=Math.round(x),iy=Math.round(y),tile=PATH_TILES.get(key(ix,iy));
  if(!tile)return false;
  const dx=x-ix,dy=y-iy,w=PATH_HALF_WIDTH;
  return dx*dx+dy*dy<=w*w || (Math.abs(dx)<=w&&(dy<0?tile.north:tile.south)===true) ||
    (Math.abs(dy)<=w&&(dx<0?tile.west:tile.east)===true);
}
export function onConceptProp(x:number,y:number){
  if(Math.abs(x-2)<1.5&&Math.abs(y-6)<1.5)return true;
  if(Math.abs(x-8.5)<.85&&Math.abs(y-6.5)<.85)return true;
  if(Math.abs(x-13)<1&&Math.abs(y-2)<1)return true;
  if(Math.abs(x-12)<.50&&Math.abs(y-12.5)<1.01)return true;
  return CONCEPT_OBJECTS.some(o=>Math.abs(x-o.x)<.45&&Math.abs(y-o.y)<.45);
}

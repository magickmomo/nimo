import type {AllotmentCrop} from "../../../shared/world-model/allotment-crops";
import {allotmentLabel} from "../../../shared/world-model/allotment-crops";
import {inBounds,objectAt,WORLD_SIZE,type Point,type WorldObject} from "../../../shared/world-model/world-map";
import {gardenTreeFruit} from "./three-garden-placement";
import {SHOP_ID,shopDisplayCenter,SHOP_DISPLAY_DEPTH,SHOP_DISPLAY_WIDTH} from "./three-shop-placement";

const names={
  tree:["Tree","T"],rock:["Rock","R"],shrub:["Shrub","S"],machine:["Vending machine","V"],
  well:["Well","W"],store:["Shop","$"],plot:["Allotment","P"],oracle:["Oracle","O"],
  garden_nook:["Nook bench","B"],gallery_wall:["Gallery wall","A"],terminal:["Terminal","C"],
} as const;

export type MinimapSource={
  objects:readonly WorldObject[];
  plots:readonly {id:string;stage:string;crop?:AllotmentCrop}[];
  fruitTrees:readonly {id:string;seen_fruit:string|null}[];
  flowers:readonly (Point&{blooms:number})[];
  marker?:Point|null;
  nimo?:Point|null;
  shopModel:boolean;
};
type Feature={label:string;symbol:string;kind:WorldObject["kind"]|"flower"|"marker"|"shop-cover"|"nimo"};
export function gardenMinimapTiles(data:MinimapSource){
  const livingObjects=new Map(data.objects.map(o=>[o.id,o]));
  const byTile=new Map(data.objects.map(o=>[`${o.x},${o.y}`,o]));
  const plotState=new Map(data.plots.map(p=>[p.id,p]));
  const fruitState=new Map(data.fruitTrees.map(t=>[t.id,t.seen_fruit]));
  const flowerState=new Map(data.flowers.map(f=>[`${f.x},${f.y}`,f]));
  const shop=livingObjects.get(SHOP_ID);
  const shopCentre=shop&&data.shopModel?shopDisplayCenter(shop.x,shop.y):null;
  const at=(point:Point|null|undefined,x:number,y:number)=>!!point&&Math.round(point.x)===x&&Math.round(point.y)===y;
  return Array.from({length:WORLD_SIZE*WORLD_SIZE},(_,i)=>{
    const x=i%WORLD_SIZE,y=Math.floor(i/WORLD_SIZE);
    const features:Feature[]=[];
    const occupying=objectAt({x,y});
    // Dynamic plot anchors take precedence over the old static plot layout.
    const anchored=byTile.get(`${x},${y}`);
    const objects=[anchored,
      occupying&&occupying.id!==anchored?.id&&occupying.kind!=="plot"?livingObjects.get(occupying.id):undefined];
    for(const object of objects){
      if(!object)continue;
      const [name,symbol]=names[object.kind];
      const crop=plotState.get(object.id);
      const fruit=object.kind==="tree"?gardenTreeFruit(object.id,fruitState.get(object.id)):undefined;
      const label=crop?(crop.stage==="empty"?"Empty allotment":`${allotmentLabel(crop.crop??"turnip")} allotment · ${crop.stage}`):
        fruit?`${name} · ${fruit} fruit variety`:name;
      features.push({label,symbol,kind:object.kind});
    }
    if(anchored?.id!==SHOP_ID&&shopCentre&&Math.abs(x-shopCentre.x)<SHOP_DISPLAY_WIDTH/2&&Math.abs(y-shopCentre.z)<SHOP_DISPLAY_DEPTH/2)
      features.push({label:"Shop model footprint (visual only)",symbol:"·",kind:"shop-cover"});
    const flower=flowerState.get(`${x},${y}`);
    if(flower)features.push({label:`Wildflower patch · ${flower.blooms} ${flower.blooms===1?"bloom":"blooms"}`,symbol:"✿",kind:"flower"});
    if(at(data.marker,x,y))features.push({label:"Discovery marker",symbol:"◆",kind:"marker"});
    if(at(data.nimo,x,y))features.push({label:"Nimo",symbol:"●",kind:"nimo"});
    return {x,y,features};
  });
}

export function minimapKeyTarget(point:Point,key:string):Point|null{
  const next=key==="ArrowLeft"?{...point,x:point.x-1}:key==="ArrowRight"?{...point,x:point.x+1}:
    key==="ArrowUp"?{...point,y:point.y-1}:key==="ArrowDown"?{...point,y:point.y+1}:null;
  return next&&(inBounds(next)?next:point);
}

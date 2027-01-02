/** The seed and eventual sapling share the parent species. Durations use
 * simulation timestamps; no polling or inspection is required for growth. */
export const TREE_SPECIES={
 amber:{seed:"amber_tree_seed",label:"Amber tree",saplingMs:300_000,color:"#e3ac45"},
 blue:{seed:"blue_tree_seed",label:"Blue tree",saplingMs:300_000,color:"#6a9fd6"},
 red:{seed:"red_tree_seed",label:"Red tree",saplingMs:300_000,color:"#d66561"}
} as const;
export type TreeSpecies=keyof typeof TREE_SPECIES;
export type TreeSeed=(typeof TREE_SPECIES)[TreeSpecies]["seed"];
export const treeSpeciesForSeed=(seed:string)=> (Object.keys(TREE_SPECIES) as TreeSpecies[]).find(s=>TREE_SPECIES[s].seed===seed);
export const HARVEST_YIELDS={
 fruit:{chance:0.1},
 wildflower:{chance:0.2,seed:"flower_seed"}
} as const;
export const harvestSeedRoll=(chance:number,value:number)=>{
 if(!Number.isFinite(value)||value<0||value>=1)throw Error("Invalid seed roll");
 return value<chance;
};

export type PlantContents={soil:boolean;species:TreeSpecies|null;seedId:string|null;plantedAt:number|null;wateredAt:number|null};
export type PlantStage="empty"|"soil"|"dry"|"growing"|"sapling";
export type PlantContainer=PlantContents&{id:string;position:{x:number;y:number}|null;stage:PlantStage;readyAt:number|null};
export function plantStage(p:PlantContents,now:number):PlantStage{
 if(!p.soil)return "empty";
 if(!p.species)return "soil";
 if(p.wateredAt===null)return "dry";
 return now>=p.wateredAt+TREE_SPECIES[p.species].saplingMs?"sapling":"growing";
}
export function plantContainer(p:PlantContents&{id:string;position:PlantContainer["position"]},now:number):PlantContainer{
 return {...p,stage:plantStage(p,now),readyAt:p.species&&p.wateredAt!==null?p.wateredAt+TREE_SPECIES[p.species].saplingMs:null};
}

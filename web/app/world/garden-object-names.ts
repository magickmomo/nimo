// Stable presentation names, independent of Nimo's changing object notes.
// Keep saved object IDs and all actor/Worker memory unchanged.
const names:Record<string,string>={
  tree:"Fruit Tree",rock:"Rock",shrub:"Shrub",machine:"Vending Machine",
  well:"Well",store:"General Store",plot:"Allotment",oracle:"Oracle",
  garden_nook:"Garden Nook",gallery_wall:"Gallery Wall",terminal:"Terminal",
  discovery_marker:"Discovery Marker",wildflowers:"Wildflower Patch",nimo:"Nimo",
};
const numbered=new Set(["tree","rock","shrub","plot"]);

export function gardenObjectName({id,kind}:{id:string;kind:string}):string{
  const base=names[kind]??"Garden Object";
  const number=numbered.has(kind)?id.match(/_(\d+)$/)?.[1]:undefined;
  return number?base+" "+Number(number):base;
}

export function gardenObjectTitle(object:{id:string;kind:string},label?:string|null){
  const name=gardenObjectName(object);
  const personal=label?.trim();
  return {name,nimoLabel:personal&&personal.toLowerCase()!==name.toLowerCase()?personal:null};
}

// Preview coordinates only. The live simulation and tile grid never import this.
export type PathPoint={x:number;z:number;w:number};
export const zones={
  shop:{x:-4.19,z:-.46},
  well:{x:.22,z:-2.16},
  oracle:{x:3.75,z:-5.45},
  vending:{x:-2.04,z:-1.58},
  bench:{x:4.19,z:-.28},
  gallery:{x:5.07,z:-1.29},
  entrance:{x:-2.98,z:6.03},
  nimo:{x:-.75,z:2.27},
};

export const gardenPaths:readonly (readonly PathPoint[])[]=[
  [{x:-5.32,z:13.85,w:.68},{x:-4.45,z:10.42,w:.70},{x:-3.48,z:8.6,w:.70},{x:-3.12,z:7.0,w:.72},{x:-2.98,z:6.03,w:.77},
   {x:-2.34,z:5.0,w:.83},{x:-1.63,z:3.8,w:.92},{x:-.82,z:2.77,w:1.0},
   {x:-.95,z:1.6,w:.86},{x:-.54,z:.24,w:.73},{x:.01,z:-.85,w:.68},{x:.05,z:-1.57,w:.62}],
  [{x:-.82,z:2.77,w:.95},{x:-1.88,z:2.32,w:.82},{x:-3.14,z:2.11,w:.80},{x:-3.81,z:1.63,w:.81},{x:-4.14,z:.87,w:.73}],
  [{x:-.54,z:.24,w:.62},{x:-1.66,z:-.45,w:.39},{x:-2.19,z:-1.07,w:.37}],
  [{x:.01,z:-.85,w:.63},{x:.69,z:-1.22,w:.61},{x:1.42,z:-2.42,w:.53},
   {x:1.73,z:-3.62,w:.47},{x:2.60,z:-4.35,w:.48},{x:3.47,z:-4.89,w:.57}],
  [{x:-.95,z:1.6,w:.66},{x:.20,z:1.38,w:.57},{x:1.49,z:1.20,w:.50},
   {x:2.72,z:.83,w:.50},{x:3.74,z:.55,w:.46},{x:4.78,z:.16,w:.46}],
  [{x:1.49,z:1.20,w:.49},{x:2.08,z:1.82,w:.37},{x:2.36,z:3.04,w:.38},{x:2.85,z:4.19,w:.34}],
  [{x:.05,z:-1.57,w:.52},{x:-.71,z:-2.78,w:.4},{x:-1.62,z:-3.39,w:.40},{x:-2.93,z:-3.57,w:.43}],
];

export const orchardTrees=[
  [-7.0,-2.9,2.55,"amber"],[-4.55,-3.46,2.34,"blue"],[-2.25,-4.64,2.08,"red"],
  [-5.81,-6.15,2.82,"amber"],[-3.3,-7.05,2.51,"red"],
] as const;
export const framingTrees=[
  [-8.15,-5.2,2.9,"amber"],[-7.71,2.38,1.85,"red"],[-8.4,-8.2,3.3,"amber"],
  [-10.7,-2.15,2.62,"red"],[-10.18,3.89,2.36,"amber"],[-.11,-7.0,3.12,"amber"],[2.00,-7.4,2.7,"red"],[5.9,-6.9,2.78,"amber"],
  [7.21,-4.8,2.35,"amber"],[8.25,-2.87,2.73,"red"],[8.50,.96,2.05,"amber"],
] as const;

// Each strip reads as two subdivided plots, keeping eight cottage garden beds.
export const beds=Array.from({length:8},(_,i)=>({
  x:3.16+(i%2)*1.72+Math.floor(i/2)*.21,
  z:2.24+Math.floor(i/2)*.91-(i%2)*.08,
  crop:(i%4) as 0|1|2|3,
}));
export function hasGardenProp(x:number,z:number){
  const shop=zones.shop;
  if(Math.abs(x-shop.x)<1.82&&Math.abs(z-shop.z)<1.3)return true;
  if(beds.some(b=>Math.abs(x-b.x)<.73&&Math.abs(z-b.z)<.39))return true;
  return [zones.well,zones.oracle,zones.vending,zones.gallery].some(p=>Math.hypot(x-p.x,z-p.z)<.53);
}

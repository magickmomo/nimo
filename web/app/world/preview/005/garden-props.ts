import * as T from "three";
type Box=(group:T.Group,color:string,x:number,y:number,z:number,w:number,h:number,d:number)=>T.Mesh;
type Mesh=(group:T.Group,geometry:T.BufferGeometry,color:string,x:number,y:number,z:number)=>T.Mesh;

// Original garden props, sized to the simulation footprint.
export function gardenShop(g:T.Group,box:Box,_mesh:Mesh,x:number,z:number,w:number,h:number){
 const a=w*.43,b=h*.40;
 box(g,"#a47950",x,.12,z,w*.88,.24,h*.83);
 box(g,"#d4ae79",x,.46,z,w*.78,.52,h*.65);
 for(const dx of [-a,a])for(const dz of [-b,b])box(g,"#72533d",x+dx,.68,z+dz,.095,1.15,.095);
 box(g,"#92613f",x,.72,z,w*.94,.10,h*.76);
 for(let i=0;i<8;i++){
  const strip=w*1.04/8;
  for(const side of [-1,1]){
   const panel=box(g,i%2===0?"#c98160":"#f3dfb1",x-w*.52+strip*(i+.5),1.23,z+side*h*.24,strip+.005,.055,h*.55);
   panel.rotation.x=side*.32;
  }
 }
 box(g,"#78553b",x,1.48,z+h*.22,w*.46,.19,.055);
 for(let i=0;i<3;i++)box(g,"#e7c88e",x+(i-1)*w*.19,.81,z+h*.28,w*.13,.14,.20);
}
export function gardenWell(g:T.Group,box:Box,mesh:Mesh,x:number,z:number){
 for(let row=0;row<3;row++)for(let i=0;i<10;i++){
  const a=(i+row*.5)*Math.PI/5;
  const stone=box(g,["#93978a","#aaa99a","#797f76"][i%3],x+Math.sin(a)*.27,.07+row*.10,z+Math.cos(a)*.27,.18,.105,.15);
  stone.rotation.y=a;
 }
 mesh(g,new T.CylinderGeometry(.22,.22,.025,16),"#78b9bd",x,.15,z);
 for(const side of [-1,1])box(g,"#79583d",x+side*.30,.54,z,.07,.87,.07);
 for(const side of [-1,1]){const roof=box(g,"#a96549",x,.99,z+side*.19,.79,.065,.43);roof.rotation.x=side*.44;}
 const axle=mesh(g,new T.CylinderGeometry(.04,.04,.66,10),"#79583d",x,.67,z);axle.rotation.z=Math.PI/2;
 box(g,"#c6ac79",x,.48,z,.016,.38,.016);
 mesh(g,new T.CylinderGeometry(.075,.055,.12,10),"#b28a58",x,.29,z);
}

// Coordinates here are strictly local to the drawn figure. Even at maximum
// stride the nearest tile is always the authoritative one.
type Point={x:number;y:number};
type Focus=Point & {kind:"flower"|"bench"|"art"|"tree"};
export type AmbientScene={
  anchor:Point;
  tick:number;
  considering:boolean;
  nearby:Focus[];
};
export function ambientScene(anchor:Point,tick:number,considering:boolean,
  objects:readonly (Point & {kind:string})[],flowers:readonly (Point & {blooms:number})[],hasArt:boolean):AmbientScene{
  const nearby:Focus[]=[];
  function add(p:Point,kind:Focus["kind"]){
    const x=p.x-anchor.x,y=p.y-anchor.y;
    if(Math.hypot(x,y)<=2.5)nearby.push({kind,x,y});
  }
  for(const o of objects){
    if(o.kind==="garden_nook")add({x:o.x,y:o.y-.5},"bench");
    if(o.kind==="gallery_wall"&&hasArt)add(o,"art");
    if(o.kind==="tree")add(o,"tree");
  }
  for(const flower of flowers)if(flower.blooms>0)add(flower,"flower");
  return {anchor,tick,considering,nearby};
}

const neutral={x:0,z:0,yaw:0,tilt:0,lean:0,step:0,sit:0,dip:0};
type Pose=typeof neutral;
const smooth=(t:number)=>{
  const k=Math.max(0,Math.min(1,t));
  return k*k*(3-2*k);
};
const turn=(angle:number)=>Math.atan2(Math.sin(angle),Math.cos(angle));

function choose(scene:AmbientScene,random:()=>number){
  const choices=scene.nearby.map(focus=>{
    const weight={bench:5,art:4,flower:5,tree:1}[focus.kind];
    return {focus,weight:weight/Math.max(1,Math.hypot(focus.x,focus.y))};
  });
  // Leave room for an undirected amble even next to an interesting object.
  let roll=random()*(2+choices.reduce((n,c)=>n+c.weight,0));
  const focus=choices.find(c=>(roll-=c.weight)<0)?.focus;
  const angle=focus&&Math.hypot(focus.x,focus.y)>0?Math.atan2(focus.x,focus.y):random()*Math.PI*2;
  const kind=focus?.kind==="bench"?"sit":focus?.kind==="flower"?"crouch":
    focus?.kind==="art"||random()<.24?"look":"wander";
  return {angle,kind,duration:kind==="sit"?8:5+random()*2};
}

function gesture(plan:ReturnType<typeof choose>,age:number,heading:number):Pose{
  const {kind,angle,duration}=plan;
  const remaining=duration-age;
  const amount=smooth(age/.85)*smooth(remaining/.85);
  const advance=smooth((age-.55)/1.45)*smooth((remaining-.55)/1.45);
  const distance=kind==="wander"?.34:kind==="crouch"?.12:0;
  const strideTime=Math.min(age,remaining)-.55;
  const stepping=distance>0&&strideTime>0&&strideTime<1.45;
  const phase=strideTime/1.45;
  const step=stepping?Math.sin(phase*Math.PI*4)*Math.sin(phase*Math.PI)*.24:0;
  const look=turn(angle-heading)*amount;
  return {
    x:Math.sin(angle)*distance*advance,z:Math.cos(angle)*distance*advance,
    yaw:look,step:age<remaining?step:-step,
    tilt:amount*(kind==="crouch"?.27:kind==="look"?-.12:.035),
    lean:Math.sin(age*1.6)*.05*amount,
    sit:kind==="sit"?amount:0,dip:kind==="crouch"?advance:0,
  };
}

// Time is supplied by the renderer. A deterministic seed keeps snapshot
// refreshes and different display frame rates from rerolling the pose.
export function createAmbientMotion(){
  let seed=1;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  let key="",start=0,due=0;
  let plan:ReturnType<typeof choose>|undefined;
  let last=neutral,prior=neutral;
  return (scene:AmbientScene|undefined,time:number,heading:number):Pose=>{
    if(!scene){
      key="";
      return last=neutral;
    }
    const {anchor,tick,considering}=scene;
    const nextKey=[anchor.x,anchor.y,tick,considering].join("/");
    if(nextKey!==key){
      prior=last;
      key=nextKey;
      seed=Math.imul(tick+1,2654435761)^Math.imul(anchor.x+17*anchor.y,2246822519);
      start=time;
      due=time+20+random()*20;
      plan=undefined;
    }
    if(!considering&&time>=due){
      if(!plan)plan=choose(scene,random);
      if(time-due>=plan.duration){
        due+=plan.duration+20+random()*20;
        plan=undefined;
      }
    }
    const age=time-start;
    const pose=considering?{...neutral,tilt:-.14+.035*Math.sin(age*1.7),
      lean:.105+.025*Math.sin(age*1.4),yaw:.25*Math.sin(age*1.15),dip:.15}
      :plan?gesture(plan,time-due,heading):{...neutral,lean:.018*Math.sin(age*1.2)};
    const mix=smooth(age/.45);
    if(mix<1)for(const k of Object.keys(pose) as (keyof Pose)[])pose[k]=prior[k]+(pose[k]-prior[k])*mix;
    return last=pose;
  };
}

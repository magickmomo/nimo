// Deterministic sketch language. No evaluation, network, imports, clock or randomness.
// All artwork remains ordinary bounded vector marks rendered by the existing gallery.
import type {SketchStroke} from "../../../shared/world-model/sketch-stroke";
export const PROGRAM_MAX=1600, GROUP_LIMIT=12, GROUP_MARK_LIMIT=48;
export const GROUP_NAME=/^[a-z][a-z0-9_-]{0,23}$/;
export type ProgramMark=SketchStroke&{programGroup?:string;programSource?:string};
export const PROGRAM_GUIDANCE="Program: group=name, source lines: at x y scale angle (first) or relative group dx dy scale angle; style #rrggbb width opacity; let name number (use $name); line x y ...; curve/taper x0 y0 c1x c1y c2x c2y x1 y1; ellipse cx cy rx ry; poly x y ...; hatch x y w h n; repeat n dx dy angle ... end. Local units, angles degrees. Same group replaces in place. source=transform x y scale angle | remove | read [offset] | list sketchId | copy sketchId group x y scale angle. Max 48 marks/group, 160/page; keep within 240x180.";
export class ProgramError extends Error{}
function fail(message:string):never{throw new ProgramError(message);}
export function programInput(group:unknown,source:unknown){
 if(typeof group!=="string"||!GROUP_NAME.test(group))fail("Group name must be lowercase letters, digits, underscore or hyphen (max 24).");
 if(typeof source!=="string"||!source.trim()||source.length>PROGRAM_MAX)fail("Use a nonempty drawing program of at most 1600 characters.");
 return {group,source:source.trim()};
}
type Position=[number,number];
type Transform={x:number;y:number;scale:number;angle:number};
type Style={color:string;width:number;opacity:number};
type Instruction={op:string;args:string[];children?:Instruction[]};
const numberToken=/^-?(?:\d+(?:\.\d*)?|\.\d+)$/;
function numberValue(s:string|undefined,vars:Map<string,number>){
 const value=s?.startsWith("$")?vars.get(s.slice(1)):s&&numberToken.test(s)?Number(s):undefined;
 if(value===undefined||!Number.isFinite(value)||Math.abs(value)>1000)fail("Use finite numeric arguments or defined $variables (absolute max 1000).");
 return value;
}
function nums(args:string[],vars:Map<string,number>,count?:number){
 if(count!==undefined&&args.length!==count)fail("Wrong number of drawing command arguments.");
 return args.map(s=>numberValue(s,vars));
}
function placement(values:number[]):Transform{
 const [x,y,scale,angle]=values;
 if(x<0||x>240||y<0||y>180||scale<.1||scale>4||Math.abs(angle)>360)fail("Placement needs canvas origin, scale 0.1–4, angle −360–360.");
 return {x,y,scale,angle};
}
function point(t:Transform,x:number,y:number):Position{
 const a=t.angle*Math.PI/180;
 return [t.x+t.scale*(x*Math.cos(a)-y*Math.sin(a)),t.y+t.scale*(x*Math.sin(a)+y*Math.cos(a))];
}
function parse(source:string){
 const lines=source.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
 if(lines.length>64)fail("Use at most 64 program lines.");
 const root:Instruction[]=[],stack=[root];
 for(const line of lines){
  const [op,...args]=line.split(/\s+/);
  if(op==="end"){if(args.length||stack.length===1)fail("Unmatched repeat end.");stack.pop();continue;}
  const cmd:Instruction={op,args};
  stack.at(-1)!.push(cmd);
  if(op==="repeat"){if(stack.length>=3)fail("Repeat nesting is limited to two.");cmd.children=[];stack.push(cmd.children);}
 }
 if(stack.length!==1)fail("Close every repeat with end.");
 return {root,lines};
}
export function compileDrawingProgram(source:string){
 programInput("group",source);
 const {root,lines}=parse(source);
 const first=root.shift();
 if(first?.op!=="at")fail("Start the program with at x y scale angle.");
 const origin=placement(nums(first.args,new Map(),4));
 const marks:SketchStroke[]=[];
 let steps=0;
 function run(commands:Instruction[],t:Transform,vars:Map<string,number>,style:Style){
  function emit(raw:Position[],shape?:"polygon"){
   if(marks.length>=GROUP_MARK_LIMIT)fail("A group can contain at most 48 generated marks.");
   const points=raw.map(([x,y])=>point(t,x,y).map(n=>Math.round(n)) as Position);
   if(points.some(([x,y])=>x<0||x>240||y<0||y>180))fail("Generated geometry is outside the canvas; adjust placement or scale.");
   if(points.every(p=>p[0]===points[0][0]&&p[1]===points[0][1]))fail("Generated mark is too small; increase its size.");
   const width=Math.max(1,Math.min(16,Math.round(style.width*t.scale)));
   marks.push({points,color:style.color,width,opacity:style.opacity,...(width>8?{media:"brush" as const}:{}),...(shape?{shape}:{})});
  }
  for(const {op,args,children} of commands){
   if(++steps>256)fail("Drawing program execution limit reached.");
   if(op==="let"){
    if(args.length!==2||!GROUP_NAME.test(args[0]))fail("Use let name number.");
    vars.set(args[0],numberValue(args[1],vars));continue;
   }
   if(op==="style"){
    if(args.length!==3||!/^#[0-9a-f]{6}$/i.test(args[0]))fail("Use style #rrggbb width opacity.");
    const [width,opacity]=nums(args.slice(1),vars,2);
    if(width<1||width>16||opacity<0||opacity>1)fail("Style width must be 1–16 and opacity 0–1.");
    style={color:args[0].toLowerCase(),width,opacity:Math.round(opacity*100)/100};continue;
   }
   if(op==="repeat"){
    const [n,dx,dy,angle]=nums(args,vars,4);
    if(!Number.isInteger(n)||n<1||n>16)fail("Repeat count must be an integer 1–16.");
    for(let i=0;i<n;i++){
     const [x,y]=point(t,i*dx,i*dy);
     run(children!,{x,y,scale:t.scale,angle:t.angle+i*angle},new Map(vars),{...style});
    }continue;
   }
   if(op==="line"||op==="poly"){
    const v=nums(args,vars);
    if(v.length%2||v.length<(op==="poly"?6:4)||v.length>48)fail("Line needs 2–24 points; poly needs 3–24.");
    emit(Array.from({length:v.length/2},(_,i)=>[v[2*i],v[2*i+1]]),op==="poly"?"polygon":undefined);continue;
   }
   if(op==="curve"||op==="taper"){
    const v=nums(args,vars,8);
    // Cubic Bezier sampled directly into the existing stroke format.
    const curve=Array.from({length:24},(_,i)=>{
     const q=i/23,u=1-q;
     return [0,1].map(j=>u*u*u*v[j]+3*u*u*q*v[j+2]+3*u*q*q*v[j+4]+q*q*q*v[j+6]) as Position;
    });
    if(op==="curve")emit(curve);
    else{
     const original=style;
     for(let i=0;i<4;i++){
      style={...original,width:Math.max(1, original.width*(1-i*.24))};
      emit(curve.slice(i*6,i===3?24:i*6+7));
     }
     style=original;
    }
    continue;
   }
   if(op==="ellipse"){
    const [x,y,rx,ry]=nums(args,vars,4);
    if(rx<=0||ry<=0)fail("Ellipse radii must be positive.");
    // Polygon approximation preserves rotation under any group transform.
    emit(Array.from({length:24},(_,i)=>[x+rx*Math.cos(i*Math.PI/12),y+ry*Math.sin(i*Math.PI/12)]),"polygon");continue;
   }
   if(op==="hatch"){
    const [x,y,w,h,n]=nums(args,vars,5);
    if(w<=0||h<=0||!Number.isInteger(n)||n<2||n>16)fail("Hatch needs positive width/height and 2–16 lines.");
    for(let i=0;i<n;i++)emit([[x,y+h*i/(n-1)],[x+w,y+h*i/(n-1)]]);continue;
   }
   fail("Unknown drawing command; use the offered program vocabulary.");
  }
 }
 run(root,origin,new Map(),{color:"#333333",width:2,opacity:1});
 if(!marks.length)fail("Program generated no marks.");
 return {marks,source:lines.join("\n"),origin};
}
export function replacePlacement(source:string,args:string[]){
 placement(nums(args,new Map(),4));
 return "at "+args.join(" ")+"\n"+source.split("\n").slice(1).join("\n");
}
export function relativePlacement(source:string,reference:string,args:string[]){
 const [dx,dy,scale,angle]=nums(args,new Map(),4);
 const header=source.split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
 const origin=placement(nums(reference.split("\n")[0].split(/\s+/).slice(1),new Map(),4));
 const [x,y]=point(origin,dx,dy);
 const combined=placement([x,y,origin.scale*scale,origin.angle+angle]);
 // Resolve the anchor once; editing the parent does not silently modify children.
 const values=[combined.x,combined.y,combined.scale,combined.angle].map(n=>Number(n.toFixed(4)));
 return "at "+values.join(" ")+"\n"+header.slice(1).join("\n");
}
export function programGroups(marks:readonly ProgramMark[]){
 const groups=new Map<string,{name:string;source:string;marks:number}>();
 for(const m of marks)if(m.programGroup){
  const prev=groups.get(m.programGroup);
  if(prev)prev.marks++;
  else groups.set(m.programGroup,{name:m.programGroup,source:m.programSource??"",marks:1});
 }
 return [...groups.values()];
}
export function publicMarks(marks:readonly ProgramMark[]):SketchStroke[]{
 return marks.map(({programGroup:_group,programSource:_source,...mark})=>mark);
}
export function programCard(marks:readonly ProgramMark[]){
 return programGroups(marks).map(g=>[g.name,g.marks,g.source.split("\n")[0]]);
}

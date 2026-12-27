// Inspect the *actual wire request* and selected tool, without copying private
// memories or reasoning. A missing fact is not proof the memory was deleted;
// a delivered fact is not proof the model understood it.
type Fact={action:string;target:string;measurement:string};
const asRecord=(v:unknown):Record<string,unknown>|undefined=>v!==null&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:undefined;
const parse=(v:unknown)=>{try{return typeof v==="string"?asRecord(JSON.parse(v)):asRecord(v);}catch{return undefined;}};
export function decisionContext(request:unknown){
 const input=asRecord(request)?.input;
 if(Array.isArray(input)){
   for(const part of [...input].reverse()){
     const msg=asRecord(part);
     if(msg?.role==="user"){
       const context=parse(msg.content);if(context)return context;
       // Responses input can attach an active-canvas image alongside the
       // existing JSON context. Only parse text blocks; never decode images.
       if(Array.isArray(msg.content))for(const block of msg.content){
         const b=asRecord(block);
         if(b?.type!=="input_text")continue;
         const ctx=parse(b.text);
         if(ctx&&("availability" in ctx||"observedActionHistory" in ctx))return ctx;
       }
     }
   }
 }
 if(typeof input==="string"){
   for(const part of [input,...input.split("\n\n")]){
     const ctx=parse(part);if(ctx&&("availability" in ctx||"observedActionHistory" in ctx))return ctx;
   }
 }
}
const canonical=(action:string)=>action==="eat_fruit"?"eat_item":action==="confirm_sale"?"sell_item":action;
export function observedFacts(context:Record<string,unknown>):Fact[]{
 const facts=Array.isArray(context.observedActionHistory)?context.observedActionHistory:[];
 return facts.flatMap(f=>{
   if(typeof f!=="string")return [];
   const match=/^([a-z_]+)\(([^)]+)\)(?: \(last at [^)]+\))?(: | failed with )(.*)$/.exec(f);
   return match?[{action:canonical(match[1]),target:match[2],measurement:match[3]===" failed with "?"failed with "+match[4]:match[4]}]:[];
 });
}
export function evidenceForDecision(request:unknown,decision:unknown){
 const context=decisionContext(request);
 if(!context)return {status:"context_unreadable" as const};
 const tool=asRecord(asRecord(decision)?.toolCall);
 const action=typeof tool?.name==="string"?canonical(tool.name):null;
 if(!tool||!action)return {status:"no_selected_tool" as const};
 const rawTarget=tool.item??tool.fruit??tool.itemId??tool.plotId??tool.patchId??tool.treeId??tool.objectId??tool.sketchId??tool.slug??tool.toolId;
 let target=typeof rawTarget==="string"||typeof rawTarget==="number"?String(rawTarget):null;
 let evidenceAction=action;
 // A gather action's known consequence is about the item it produces.
 // The tree-to-fruit association must come from the actual request.
 if(action==="pick_fruit"){
   const trees=asRecord(context.food)?.trees;
   target=null;
   if(Array.isArray(trees)){
     const tree=trees.map(asRecord).find(t=>t?.id===rawTarget);
     const fruit=tree?.seen_fruit??tree?.fruit;
     if(typeof fruit==="string"){target=fruit;evidenceAction="eat_item";}
   }
 }
 if(action==="harvest_crop"){
   const plots=asRecord(context.garden)?.plots;
   const plot=Array.isArray(plots)?plots.map(asRecord).find(p=>p?.id===rawTarget):undefined;
   target=typeof plot?.crop==="string"?plot.crop:null;
 }
 if(tool.name==="confirm_sale"){
   const sale=asRecord(asRecord(context.availability)?.sale);
   target=typeof sale?.item==="string"?sale.item:null;
 }
 const facts=observedFacts(context);
 if(target===null)return {status:"target_unresolved" as const,action};
 const delivered=facts.filter(f=>f.action===evidenceAction&&f.target===target);
 return {status:delivered.length?"delivered" as const:"not_delivered" as const,action,target,evidenceAction,
   measurements:delivered.map(f=>f.measurement)};
}

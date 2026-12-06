import {mkdir,readFile,writeFile} from "node:fs/promises";
import {createHash} from "node:crypto";
const entries=[
  {
    "name": "bench",
    "path": "packs/furniture-kit/bench.glb",
    "sha": "7897dd0652ad3c6e94ae1dbdbbfc6180dab6b4e8"
  },
  {
    "name": "oak",
    "path": "packs/nature-kit/tree-oak.glb",
    "sha": "0eee1d26da24da9daedcc48adf4f62689ec869a5"
  },
  {
    "name": "chest",
    "path": "packs/pirate-kit/chest.glb",
    "sha": "70d09c51690f878ee1959ff93623a53468b8af00"
  },
  {
    "name": "turnip",
    "path": "packs/nature-kit/crop-turnip.glb",
    "sha": "79f297431cda6078b2f53825b8fbff30b725636f"
  },
  {
    "name": "seedling",
    "path": "packs/nature-kit/crops-leafsstagea.glb",
    "sha": "1ac6fbc0de59ee67b1882f7385f0c53f821088a5"
  },
  {
    "name": "growing",
    "path": "packs/nature-kit/crops-leafsstageb.glb",
    "sha": "7652e7aaa743424ad9b3b8f0614c2bd57fca8304"
  },
  {
    "name": "strawberry",
    "path": "packs/food-kit/strawberry.glb",
    "sha": "1320622041f4c0854ff160126a70d02429084e72"
  }
];
const source="https://raw.githubusercontent.com/Hidencod/tge-assets/e5bd31ec8b339b25d66dd5816a21dd517bd1ae87/";
const dir=new URL("../public/models/world-005/",import.meta.url);
await mkdir(dir,{recursive:true});
const valid=(bytes,sha)=>bytes.subarray(0,4).toString()==="glTF"&&createHash("sha1").update("blob "+bytes.length+"\0").update(bytes).digest("hex")===sha;
await Promise.all(entries.map(async ({name,path,sha})=>{
 const target=new URL(name+".glb",dir);
 try{if(valid(await readFile(target),sha))return;}catch{}
 try{
  const response=await fetch(source+path,{signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error("HTTP "+response.status);
  const bytes=Buffer.from(await response.arrayBuffer());
  if(!valid(bytes,sha))throw Error("Unexpected asset content");
  await writeFile(target,bytes);
  console.log("Garden model ready:",name);
 }catch(error){console.warn("Garden model unavailable; using local fallback:",name,error.message);}
}));

// The custom shop is committed, not downloaded. Fail the build if it is missing or incorrect.
const shop=await readFile(new URL("shop.glb",dir));
if(!valid(shop,"df28fff22f285c6322b7135acf65999f0a4f2e64"))throw Error("Custom garden shop GLB missing or invalid");
console.log("Custom garden shop verified:",shop.length,"bytes");

const tree=await readFile(new URL("tree.glb",dir));
if(!valid(tree,"5077d81ca518302e0d73df8a4f311229aa1e782d"))throw Error("Custom garden tree GLB missing or invalid");
console.log("Custom garden tree verified:",tree.length,"bytes");

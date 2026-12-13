import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import ts from "typescript";
import {OrthographicCamera,Vector3} from "three";

const source=readFileSync(new URL("../app/world/three-world-projection.ts",import.meta.url),"utf8");
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext}}).outputText;
const {fitMapView,isometricCamera,mapTileAt}=await import("data:text/javascript;base64,"+Buffer.from(compiled).toString("base64"));

test("Three camera matches the SVG ground anchors and letterboxing",()=>{
 const map={halfTileWidth:29,halfTileHeight:16,originX:484,originY:80,width:968,height:632};
 const view={x:70,y:35,width:620,height:400};
 for(const [width,height] of [[1000,550],[360,460]]){
   const fit=fitMapView(view,width,height);
   assert.ok(fit.width>=view.width && fit.height>=view.height);
   assert.ok(Math.abs(fit.width/fit.height-width/height)<1e-12);
   const {x,z,elevation,mapPixelsPerWorldUnit:scale}=isometricCamera(map,fit.x,fit.y);
   const camera=new OrthographicCamera(-fit.width/2/scale,fit.width/2/scale,fit.height/2/scale,-fit.height/2/scale,.1,160);
   const offset=40*Math.cos(elevation)/Math.SQRT2;
   camera.position.set(x+offset,40*Math.sin(elevation),z+offset);
   camera.lookAt(x,0,z); camera.updateMatrixWorld();
   for(const [tileX,tileZ] of [[0,0],[4,4],[6,2],[9.3,12],[15,15]]){
     const projected=new Vector3(tileX,0,tileZ).project(camera);
     assert.ok(Math.abs(projected.x-(map.originX+(tileX-tileZ)*29-fit.x)*2/fit.width)<1e-9);
     assert.ok(Math.abs(projected.y+(map.originY+(tileX+tileZ)*16-fit.y)*2/fit.height)<1e-9);
   }
 }
});

test("inverse projection picks a single tile, including edges shared with 3D",()=>{
 const map={halfTileWidth:29,halfTileHeight:16,originX:484,originY:80,width:968,height:632};
 const pick=(x,y)=>mapTileAt(map,16,map.originX+(x-y)*29,map.originY+(x+y)*16);
 for(let y=0;y<16;y++)for(let x=0;x<16;x++)assert.deepEqual(pick(x,y),{x,y});
 assert.deepEqual(pick(5.49,9.49),{x:5,y:9});
 assert.deepEqual(pick(5.51,9.49),{x:6,y:9});
 assert.deepEqual(pick(-.49,5),{x:0,y:5});
 assert.equal(pick(-.51,5),null);
 assert.equal(pick(15.51,5),null);
 assert.equal(pick(5,15.51),null);
});

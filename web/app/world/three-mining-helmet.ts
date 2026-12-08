import {Group} from "three";
import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js";

export const MINING_HELMET_ASSET="/models/world-005/miner-helmet/miner-helmet-lamp.glb";
// These are local to Nimo's breathing shell; preserve the model's proportions.
export const HELMET_FIT={scale:1.32,y:.732,z:-.055} as const;

export async function loadMiningHelmet(){
  const {scene}=await new GLTFLoader().loadAsync(MINING_HELMET_ASSET);
  const helmet=new Group();
  helmet.name="Grab3D mint miner helmet";
  helmet.add(scene);
  helmet.scale.setScalar(HELMET_FIT.scale);
  helmet.position.set(0,HELMET_FIT.y,HELMET_FIT.z);
  return helmet;
}

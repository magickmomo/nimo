import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Box3,Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';

test('onion model loads with a biped rig and level visor strap', async () => {
  const bytes=readFileSync(new URL('../public/models/world-005/nimo-onion.glb',import.meta.url));
  const {scene}=await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer,'');
  const get=(name)=>{const node=scene.getObjectByName(name);assert.ok(node,name);return node;};
  for (const name of ['Leg_L','Leg_R','Arm_L','Arm_R','Sprout']) assert.ok(get(name).children.length,name);
  for (const name of ['Eye_L','Eye_R']) assert.equal(get(name).parent,get('Shell'));
  const bounds=(key)=>new Box3().setFromObject(get(key),true);
  const center=(key)=>bounds(key).getCenter(new Vector3()).y;
  assert.ok(Math.abs(center('Continuous_visor_strap')-center('Rear_buckle_edge'))<.002);
  assert.ok(Math.abs(center('Continuous_visor_strap')-get('Eye_L').position.y)<.002);
  const body=bounds('Outer_shell').getSize(new Vector3());
  assert.ok(body.z/body.x>.95);
  assert.ok(bytes.length<270000);
});

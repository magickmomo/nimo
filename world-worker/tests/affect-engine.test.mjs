import test from 'node:test';
import assert from 'node:assert/strict';
import { initialAffect, updateAffect, HALF_LIFE_MS } from '../src/affect/engine.ts';
const success={surprise:.5,friction:.05,agency:.95,novelty:.7};
const setback={surprise:.7,friction:.95,agency:.05,novelty:.5};
test('experience produces persistent independent state',()=>{
 const start=initialAffect(0);
 const next=updateAffect(start,1000,success);
 assert.ok(next.affect.pleasure>start.affect.pleasure);
 assert.ok(next.affect.dominance>start.affect.dominance);
 assert.deepEqual(start,initialAffect(0));
 const restored=JSON.parse(JSON.stringify(next));
 assert.deepEqual(updateAffect(restored,2000,setback),updateAffect(next,2000,setback));
});
test('setbacks build strain and reduce control',()=>{
 let s=initialAffect(0);
 for(let i=1;i<=10;i++)s=updateAffect(s,i*1000,setback);
 assert.ok(s.affect.dominance<0);
 assert.ok(s.momentum.strain>0);
});
test('idle decay is time based and does not invent events',()=>{
 const s=updateAffect(initialAffect(0),1000,success);
 const end=updateAffect(s,1000+HALF_LIFE_MS);
 assert.equal(end.tick,s.tick);
 for(const key of Object.keys(s.affect)) assert.ok(Math.abs(end.affect[key]-(s.baseline[key]+(s.affect[key]-s.baseline[key])/2))<1e-12);
});
test('monotony compounds and novelty breaks the streak',()=>{
 let s=initialAffect(0);
 for(let i=1;i<=20;i++)s=updateAffect(s,i*1000,{surprise:0,friction:0,agency:.5,novelty:0});
 assert.equal(s.momentum.monotonyStreak,20);
 assert.ok(s.affect.arousal<-.1);
 assert.equal(updateAffect(s,21000,success).momentum.monotonyStreak,0);
});
test('bounds and invalid input',()=>{
 let s=initialAffect(0);
 for(let i=1;i<=100;i++)s=updateAffect(s,i*1000,setback);
 for(const v of Object.values(s.affect)) assert.ok(v>=-1&&v<=1);
 assert.throws(()=>updateAffect(s,0));
 assert.throws(()=>updateAffect(s,s.updatedAt,{...success,novelty:NaN}));
});

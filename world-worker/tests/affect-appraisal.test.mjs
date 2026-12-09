import test from 'node:test';
import assert from 'node:assert/strict';
import {appraise} from '../src/affect/appraise.ts';
const base={action:'inspect',failed:false,novelty:'none',pending:false,newPlace:false,oracleAnswered:false};
test('first inspection differs from unchanged inspection',()=>{
 const first=appraise({...base,effect:{kind:'inspection',target:'tree',comparison:'first'}});
 const repeat=appraise({...base,effect:{kind:'inspection',target:'tree',comparison:'unchanged'}});
 assert.ok(first.scores.novelty>repeat.scores.novelty);
});
test('unknown failures and pending actions do not invent emotions',()=>{
 assert.equal(appraise({...base,failed:true}),null);
 assert.equal(appraise({...base,action:'travel_to',pending:true}),null);
});
test('verified async discovery can be appraised',()=>{
 assert.ok(appraise({...base,newPlace:true}).scores.novelty>=.85);
});

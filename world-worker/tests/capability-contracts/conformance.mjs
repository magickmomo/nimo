import assert from "node:assert/strict";
import {test} from "node:test";

/** Adapt domain functions, not duplicate their rules. Expected offers are
 * independent fixture assertions. Check completeness as well as soundness. */
export function preflightConformance(domain,{actions,fixtures,offers,blocker}){
  assert.ok(actions.length,domain+" needs actions");
  assert.ok(fixtures.length,domain+" needs fixtures");
  const seen=new Map(actions.map(action=>[action,new Set()]));
  for(const fixture of fixtures){
    test(domain+": "+fixture.name,()=>{
      const original=structuredClone(fixture);
      const result=offers(fixture);
      for(const action of actions){
        const offered=result[action];
        const expected=fixture.expected[action];
        assert.ok(Array.isArray(expected),"Specify expected targets for "+action);
        assert.deepEqual([...offered].sort(),[...expected].sort(),action+" targets");
        assert.equal(new Set(offered).size,offered.length,"Duplicate target");
        for(const target of fixture.targets){
          const feasible=fixture.scope.includes(target.id)&&blocker(action,target,fixture.state)===null;
          assert.equal(offered.includes(target.id),feasible,action+" "+target.id+" disagrees with preflight/scope");
        }
        assert.ok(offered.every(id=>fixture.targets.some(target=>target.id===id)),"Unknown offered target");
      }
      assert.deepEqual(fixture,original,"Projection/preflight must not mutate observations");
    });
    for(const action of actions){
      if(fixture.expected[action]?.length)seen.get(action).add("available");
      if(fixture.targets.some(t=>fixture.scope.includes(t.id)&&!fixture.expected[action]?.includes(t.id)))seen.get(action).add("blocked");
    }
  }
  test(domain+": each operation has positive and blocked witnesses",()=>{
    for(const [action,coverage] of seen)assert.deepEqual([...coverage].sort(),["available","blocked"],action);
  });
}

/** Match genuine positive and negative receipts. A failed operation, wrong
 * identity, wrong revision or unbound reference should have negative fixtures
 * where relevant. No broad inference from a successful but unrelated receipt. */
export function evidenceConformance(domain,{cases,match}){
  test(domain+": evidence includes accepting and rejecting witnesses",()=>{
    assert.ok(cases.some(c=>c.expected===true));
    assert.ok(cases.some(c=>c.expected===false));
  });
  for(const c of cases)test(domain+": "+c.name,()=>{
    const original=structuredClone(c);
    assert.equal(match(c.requirement,c.receipt,c.context),c.expected);
    assert.deepEqual(c,original,"Receipt matching must not mutate evidence");
  });
}

/** Pure binding: preserve other requirements and the caller's inputs. */
export function bindingConformance(domain,{cases,bind}){
  test(domain+": binding includes a changed and unchanged witness",()=>{
    assert.ok(cases.some(c=>JSON.stringify(c.requirements)!==JSON.stringify(c.expected)));
    assert.ok(cases.some(c=>JSON.stringify(c.requirements)===JSON.stringify(c.expected)));
  });
  for(const c of cases)test(domain+": "+c.name,()=>{
    const original=structuredClone(c);
    assert.deepEqual(bind(c.requirements,c.index,c.receipt),c.expected);
    assert.deepEqual(c,original,"Binding must not mutate input requirements or receipt");
  });
}

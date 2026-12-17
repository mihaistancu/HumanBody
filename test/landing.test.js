import test from 'node:test'
import assert from 'node:assert/strict'
import {proposeLanding,accepts,rankLanding} from '../training/landing-search.js'
import seeds from '../training/landing-seeds.json' with {type:'json'}
import {stance} from '../src/stance.js'
import net from '../src/stance.json' with {type:'json'}
import {trainingBody} from '../training/rollout.js'

test('Landing search preserves all swing weights and rejects unstable or sliding steps',()=>{
  for(const seed of seeds){
    const c={attempts:0,pool:[]}
    const balance=proposeLanding(seed,c)
    c.pool.push({balance})
    for(let i=1;i<30;i++){
      c.attempts=i
      const next=proposeLanding(seed,c)
      assert.equal(next.length,105)
      assert.ok(next.every(Number.isFinite))
      assert.deepEqual(next.slice(0,32),seed.weights.slice(0,32))
      assert.deepEqual(next.slice(73,89),seed.weights.slice(73))
    }
    const a={foot:seed.foot,at:seed.delay,pass:true,slip:.04,landing:{dx:Math.sign(seed.push[0])*.15,dz:seed.push[1]?.28:0},
      held:3,motion:.05,imbalance:.2,lean:.07,effort:6,stable:50,tailSpeed:.01}
    assert.ok(accepts(a,seed))
    for(const change of [{slip:.12},{pass:false},{landing:null},{at:1}])assert.ok(!accepts({...a,...change},seed))
    assert.ok(rankLanding(a,3)>rankLanding({...a,tailSpeed:.12},3))
  }
})

test('The learned response leaves the step unchanged until the foot bears weight again',t=>{
  const sim=trainingBody()
  t.after(()=>sim.dispose())
  const seed=seeds[1],env=sim.directEnvironment()
  function replay(action){
    let tick=-150
    const p=stance(sim,net,env,()=>tick===seed.delay?action:null)
    const result=[]
    for(;tick<30;tick++){
      if(tick===0)p.push(...seed.push)
      for(let j=0;j<6;j++)p.step()
      if(tick>=0)result.push(Array.from(p.env.data.qpos))
    }
    return result
  }
  const balance=[...seed.weights,...Array(16).fill(0)]
  balance[94]=130
  const baseline=replay(seed),changed=replay({...seed,balance})
  assert.deepEqual(baseline.slice(0,18),changed.slice(0,18))
  assert.notDeepEqual(baseline.at(-1),changed.at(-1))
})

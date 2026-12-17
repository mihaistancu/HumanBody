import test from 'node:test'
import assert from 'node:assert/strict'
import {propose,quality} from '../training/directional-search.js'

test('Directional exploration is reproducible and can restart from an empty pool',()=>{
  for(const x of [-90,0,90]){
    const c={push:[x,x?0:165],pool:[],attempts:0}
    for(const n of [0,5,39,48,70,200,449,450,457]){
      if(n===450)c.pool=[]
      c.attempts=n
      const a=propose(c)
      assert.deepEqual(a,propose(c))
      assert.equal(a.weights.length,89)
      assert.ok(a.weights.every(Number.isFinite))
      assert.equal(a.foot,x>0?'l':'r')
      c.pool.push({action:a})
    }
  }
})

test('Directional scoring rejects the wrong landing direction, low clearance and missing contact',()=>{
  const a={landing:{dx:-.18,dz:.03},flight:6,peak:.018,held:2.4,cost:5,slip:.04,lean:.06,stable:50,tailSpeed:.01,effort:5,pass:true}
  assert.ok(quality(a,[-90,0]).good)
  assert.ok(!quality(a,[90,0]).good)
  assert.ok(!quality(a,[0,165]).good)
  assert.ok(!quality({...a,landing:null},[-90,0]).good)
  assert.ok(!quality({...a,peak:.003},[-90,0]).good)
  assert.ok(quality({...a,landing:{dx:.01,dz:.25}},[0,165]).good)
  assert.ok(quality(a,[-90,0]).score>quality({...a,slip:.25},[-90,0]).score)
})

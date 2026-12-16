import {test} from 'node:test'
import assert from 'node:assert/strict'
import meta from '../public/rig/human-muscle-rig.json' with {type:'json'}
import {createRig,poses} from '../src/pose.js'
import {collision} from '../src/collision.js'
import {transition} from '../src/transition.js'
import {estimate} from '../src/mechanics.js'

const rig=createRig(meta)
const pose=name=>({name,angles:poses[name]})
function verify(from,to){
  const label=from.name+' to '+to.name
  const path=transition(rig,from,to)
  assert.ok(path,label)
  assert.ok(path.duration>0&&path.duration<=3600)
  assert.deepEqual(path.sample(0),from.angles)
  assert.deepEqual(path.sample(1),to.angles)
  for(let i=1;i<20;i++){
    assert.equal(collision(rig.solve(path.sample(i/20))),undefined,label+' at '+i*5+'%')
  }
  return path
}

test('All preset poses can reach the open stance used for detours',()=>{
  for(const name in poses)verify(pose(name),pose('Star'))
})

test('Bound poses can release and return without crossing the other limbs',()=>{
  for(const [a,b] of [['Lotus','Tree'],['Cow Face','Bharadvaja’s Twist'],['Eight-Angle','Mountain']]){
    verify(pose(a),pose(b))
    verify(pose(b),pose(a))
  }
})

test('Retargeting starts from the displayed angles without changing the original pose',()=>{
  const from=pose('Warrior II'),original=structuredClone(from)
  const path=verify(from,pose('Chair'))
  const current=path.sample(.45)
  assert.notDeepEqual(current,from.angles)
  const redirected=verify({name:'Chair',angles:current},pose('Tree'))
  assert.deepEqual(redirected.sample(0),path.sample(.45))
  assert.deepEqual(from,original)
})

test('Intermediate joint angles yield fresh muscle estimates',()=>{
  const path=verify(pose('Warrior II'),pose('Chair'))
  const demand=t=>estimate(rig,rig.solve(path.sample(t)),70,0).rows
    .find(row=>row.name==='Quadriceps'&&row.side==='l').value
  const a=demand(0),mid=demand(.5),b=demand(1)
  assert.ok(Math.abs(mid-a)>.001&&Math.abs(mid-b)>.001)
  assert.ok(Math.abs(mid-(a+b)/2)>.001)
})

test('Inversions use the short rotation through the upside-down orientation',()=>{
  const path=verify(pose('Supported Shoulderstand'),pose('Supported Headstand'))
  const root=t=>rig.solve(path.sample(t)).q.root
  const turn=root(0).angleTo(root(1))
  assert.ok(turn<Math.PI/4)
  assert.ok(Math.abs(root(.5).angleTo(root(1))-turn/2)<1e-6)
})

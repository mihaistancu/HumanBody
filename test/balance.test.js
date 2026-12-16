import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import meta from '../public/rig/human-muscle-rig.json' with {type:'json'}
import {createRig,poses} from '../src/pose.js'
import {collision} from '../src/collision.js'
import {grounded} from '../src/balance.js'
import {estimate} from '../src/mechanics.js'
import {plan,playback} from '../src/motion.js'
import {placement} from '../src/floor.js'

const rig=createRig(meta)
const pose=name=>({name,angles:poses[name]})
function verify(angles,kg=70,load=0){
  const frame=grounded(rig,angles,kg,load)
  assert.ok(frame)
  const {state,support}=frame
  assert.ok(support.error<=.044001)
  assert.equal(collision(state),undefined)
  const e=estimate(rig,state,kg,load)
  const moment=new Vector3(),force=new Vector3()
  assert.ok(e.sites.length>0)
  e.reactions.forEach((f,i)=>{
    assert.ok(f.y>=0)
    assert.ok(Math.abs(e.contacts[i].y-state.floor)<1e-10)
    force.add(f)
    moment.add(e.contacts[i].clone().sub(e.com).cross(f))
  })
  assert.ok(force.distanceTo(new Vector3(0,(kg+2*load)*9.81,0))<1e-5)
  assert.ok(moment.length()<1e-5)
  return e
}

test('All destinations support body mass and added hand loads',()=>{
  for(const a of Object.values(poses)){
    verify(a)
    verify(a,82,6)
  }
  assert.ok(verify(poses.Corpse).rows[0].value<.05)
  const scale=verify(poses.Scale)
  assert.deepEqual(scale.sites.map(s=>s.name),['palm_l','palm_r'])
  assert.ok(scale.sites.every(s=>Math.abs(s.weight-.5)<.01))
})

test('Support transfers continuously across standing, seated and inverted paths',()=>{
  for(const [a,b] of [['Warrior II','Tree'],['Chair','Scale'],['Scale','Lotus'],['Downward-Facing Dog','Handstand']]){
    const frames=plan(rig,pose(a),pose(b))
    assert.ok(frames&&!frames.some(f=>f.cut),a+' to '+b)
    const path=playback(rig,frames)
    const contacts=new Set()
    for(let i=0;i<=80;i++){
      const e=verify(path.sample(i/80).angles)
      for(const s of e.sites)contacts.add(s.name)
    }
    assert.ok(contacts.size>=2)
  }
})

test('Adding weights changes the transfer and the intermediate muscle load',()=>{
  const from=pose('Mountain'),to=pose('Chair')
  const path=load=>playback(rig,plan(rig,from,{...to,kg:70,load}))
  const light=path(0),heavy=path(8)
  const a=light.sample(.5).angles,b=heavy.sample(.5).angles
  assert.notDeepEqual(a,b)
  assert.notDeepEqual(verify(a).moments,verify(b,70,8).moments)
})

test('A planted contact stays fixed when the body leans over it',()=>{
  const place=placement(),s=grounded(rig,poses.Tree).state
  const origin=place(s,s.floor,false),foot=s.near[0]
  assert.equal(s.near.length,1)
  const moved=rig.solve({...poses.Tree,root:{flexion:4}})
  const local=foot.at.clone().sub(s.p[foot.joint]).applyQuaternion(s.world[foot.joint].clone().invert())
  const pivot=local.applyQuaternion(moved.world[foot.joint]).add(moved.p[foot.joint])
  const shift=place(moved,moved.floor,true)
  const delta=pivot.add(shift).sub(foot.at).sub(origin)
  assert.ok(Math.hypot(delta.x,delta.z)<1e-8)
  assert.equal(moved.floor+shift.y,0)
})

test('Open palms share load symmetrically without double counting fingertips',()=>{
  for(const name of ['Plank','Upward-Facing Dog']){
    const e=verify(poses[name])
    const palms=e.sites.filter(s=>s.name.startsWith('palm'))
    assert.equal(palms.length,2)
    assert.ok(Math.abs(palms[0].weight-palms[1].weight)<1e-6)
    assert.ok(e.residual<1e-6)
    const wrists=e.rows.filter(r=>r.name==='Wrist flexors')
    assert.equal(wrists.length,2)
    assert.ok(wrists.every(r=>r.value>0&&r.value<1))
  }
})

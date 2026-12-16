import {test} from 'node:test'
import assert from 'node:assert/strict'
import meta from '../public/rig/human-muscle-rig.json' with {type:'json'}
import {createRig,poses} from '../src/pose.js'
import {plan,playback} from '../src/motion.js'
import {grounded} from '../src/balance.js'
import {estimate} from '../src/mechanics.js'
import {collision} from '../src/collision.js'

const rig=createRig(meta)
const pose=name=>({name,angles:poses[name]})

// Measure the actual pose and world translation, independently of the
// planner's choice of pivots. A foot can rock onto its ball or heel.
function trace(from,to,kg=70,load=0){
  const frames=plan(rig,pose(from),{...pose(to),kg,load})
  assert.ok(frames&&!frames.some(f=>f.cut),from+' to '+to)
  const path=playback(rig,frames)
  const samples=[]
  for(let n=0;n<=200;n++){
    const {angles,x,z}=path.sample(n/200)
    const {state}=grounded(rig,angles,kg,load)
    assert.equal(collision(state),undefined)
    assert.ok(state.near.length)
    const locations=state.landmarks.map(({center,r,joint})=>({
      joint,x:center.x+x,z:center.z+z,h:center.y-r-state.floor
    }))
    const prev=samples.at(-1)
    if(prev)for(const id of ['foot_l','foot_r','hand_l','hand_r']){
      const distances=[]
      locations.forEach((v,i)=>{
        const u=prev.locations[i]
        if(v.joint===id&&u.h<.021&&v.h<.021)distances.push(Math.hypot(u.x-v.x,u.z-v.z))
      })
      if(distances.length)assert.ok(Math.min(...distances)<.005,from+' to '+to+' '+id+' at '+n)
    }
    const e=estimate(rig,state,kg,load)
    for(const force of e.reactions)assert.ok(Math.hypot(force.x,force.z)<=.65*force.y+1e-6)
    samples.push({locations,sites:state.near})
  }
  return samples
}

test('A wider stance lifts each foot separately and keeps the supporting hands planted',()=>{
  const samples=trace('Mountain','Warrior II')
  for(const foot of ['foot_l','foot_r']){
    assert.ok(samples.some(({locations,sites})=>
      locations.filter(p=>p.joint===foot).every(p=>p.h>.055)&&
      !sites.some(s=>s.joint===foot)&&sites.some(s=>s.joint.startsWith('hand'))))
  }
})

test('A loaded step shifts onto the stance leg before lifting the other foot',()=>{
  const samples=trace('Mountain','Chair',82,6)
  assert.ok(samples.some(s=>s.sites.length===1&&s.sites[0].joint.startsWith('foot')))
})

test('Floor transitions step the feet while retaining a fixed palm',()=>{
  const samples=trace('Downward-Facing Dog','Plank')
  const palms=samples.map(s=>s.locations.filter(p=>p.joint==='hand_l')[0])
  assert.ok(palms.every(p=>Math.hypot(p.x-palms[0].x,p.z-palms[0].z)<.003))
  for(const foot of ['foot_l','foot_r']){
    assert.ok(samples.some(s=>s.locations.filter(p=>p.joint===foot).every(p=>p.h>.05)))
  }
})

test('The palms stay in place while lowering out of Scale',()=>{
  trace('Scale','Lotus')
})

test('Both palms stay planted through the final reach into Handstand',()=>{
  const samples=trace('Downward-Facing Dog','Handstand').slice(-80)
  for(const id of ['hand_l','hand_r']){
    const palms=samples.map(s=>s.locations.find(p=>p.joint===id))
    for(const p of palms){
      assert.ok(p.h<.021)
      assert.ok(Math.hypot(p.x-palms[0].x,p.z-palms[0].z)<.003)
    }
  }
})

test('A floor transfer and its reverse are fully animated through Tabletop',()=>{
  const a=pose('Downward-Facing Dog'),b=pose('Bird Dog')
  const forward=plan(rig,a,b),back=plan(rig,b,a)
  const table=grounded(rig,poses.Tabletop).state
  for(const frames of [forward,back]){
    assert.ok(frames.length>4)
    assert.equal(frames[0].time,0)
    assert.ok(frames.every((f,i)=>!f.cut&&(!i||f.time>frames[i-1].time)))
    assert.ok(frames.some(f=>rig.solve(f.angles).p.pelvis.distanceTo(table.p.pelvis)<1e-6&&
      rig.solve(f.angles).p.hand_l.distanceTo(table.p.hand_l)<1e-6))
    const path=playback(rig,frames)
    let prev
    for(let i=0;i<=200;i++){
      const frame=path.sample(i/200)
      assert.equal(frame.fade,undefined)
      const {state}=grounded(rig,frame.angles)
      assert.equal(collision(state),undefined)
      const p=state.p.pelvis.clone().add({x:frame.x,y:-state.floor,z:frame.z})
      if(prev)assert.ok(p.distanceTo(prev)<.05)
      prev=p
    }
  }
})

test('Bridge lowers and raises without a sudden change of support',()=>{
  for(const [a,b] of [['Happy Baby','Bridge'],['Half Boat','Fire Log']]){
    const frames=plan(rig,pose(a),pose(b))
    assert.ok(frames&&!frames.some(f=>f.cut))
    const path=playback(rig,frames)
    assert.ok(Number.isFinite(path.duration))
    let previous
    for(let i=0;i<=400;i++){
      const f=path.sample(i/400)
      const {state}=grounded(rig,f.angles)
      assert.equal(collision(state),undefined)
      const p=state.p.pelvis.clone().add({x:f.x,y:-state.floor,z:f.z})
      if(previous)assert.ok(p.distanceTo(previous)<.05)
      previous=p
    }
  }
})

test('Kneeling transfers keep the foot contacts through Camel in both directions',()=>{
  trace('Thunderbolt','Camel')
  trace('Camel','Thunderbolt')
})

test('Plank and Upward-Facing Dog keep both palms planted as the feet turn over',()=>{
  const dog='Upward-Facing Dog'
  for(const [a,b] of [['Plank',dog],[dog,'Plank']]){
    const samples=trace(a,b)
    for(const id of ['hand_l','hand_r']){
      const palms=samples.map(s=>s.locations.find(p=>p.joint===id))
      assert.ok(palms.every(p=>Math.hypot(p.x-palms[0].x,p.z-palms[0].z)<.006))
    }
  }
})

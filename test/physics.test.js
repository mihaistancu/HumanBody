import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import init from '@mujoco/mujoco'
import {loadRig} from '../test-support/rig.js'
import {createRig,poses} from '../src/pose.js'
import {refine} from '../src/smooth.js'
import {fitHipAttachments} from '../src/hip.js'
import {fitRibMuscles} from '../src/ribs.js'
import {surfaceHeight} from '../src/floor.js'
import {grounded} from '../src/balance.js'
import {simulation} from '../src/dynamics.js'
import {controller} from '../src/goals.js'
import {contactHulls,muscleVolumes,timestep} from '../src/physical-model.js'
import {recruit} from '../src/muscle-drive.js'

const mj=await init()
const {meta,geometry}=await loadRig(),rig=createRig(meta)
const meshes=['bones','muscles','connective'].map(id=>refine(geometry(id).joined))
meshes[1]=fitRibMuscles(meshes[1],meshes[0],meta)
fitHipAttachments(meshes[1],meshes[0],meta)
const hulls=contactHulls(meta,meshes),volumes=muscleVolumes(meta,meshes[1])
const lowest=surfaceHeight(meta,meshes)
function start(t,name='Mountain',load=0,height=0){
  const a=grounded(rig,poses[name],70,load)
  const offset=new Vector3(-a.state.p.pelvis.x,height-lowest(a.state),-a.state.p.pelvis.z)
  const sim=simulation(mj,rig,hulls,a.angles,offset,70,load,volumes)
  t.after(()=>sim.dispose())
  return sim
}
function run(sim,seconds){
  for(let i=0;i<Math.round(seconds/timestep);i++)sim.step()
  return sim.snapshot()
}

test('Free fall has no pose lift, and zero gravity removes the acceleration',t=>{
  for(const g of [0,9.81]){
    const sim=start(t,'Mountain',0,.35)
    sim.configure({gravity:g})
    const y=sim.center.y
    const {analysis}=run(sim,.1)
    assert.equal(analysis.total,0)
    assert.equal(analysis.assistMoment,0)
    assert.ok(Math.abs(sim.velocity.y+.1*g)<.001)
    assert.ok(Math.abs(y-sim.center.y-.005*g)<.002)
  }
})

test('Setting a goal preserves position and velocity. Integration is display-rate independent',t=>{
  const results=[30,120].map(hz=>{
    const sim=start(t)
    run(sim,.15)
    const p=sim.center,v=sim.velocity
    sim.aim(poses['Biceps curl'])
    assert.deepEqual(sim.center,p)
    assert.deepEqual(sim.velocity,v)
    const early=sim.advance(1/hz)
    assert.ok(early.angles.forearm_l.flexion<5)
    for(let i=1;i<hz;i++)sim.advance(1/hz)
    assert.ok(sim.snapshot().angles.forearm_l.flexion>75)
    return [sim.center,sim.velocity,sim.time]
  })
  assert.deepEqual(results[0],results[1])
})

test('Ground reaction supports hand weights and muscle recruitment responds to the load',t=>{
  const efforts=[0,5].map(load=>{
    const sim=start(t,'Mountain',load)
    sim.aim(poses['Biceps curl'])
    const {state,position,analysis}=run(sim,3)
    assert.ok(Math.abs(analysis.total-(70+2*load)*9.81)<2)
    assert.ok(Math.abs(position.y+lowest(state))<.01)
    assert.equal(analysis.rows.length,200)
    assert.ok(analysis.rows.every(r=>r.force>=0&&r.value>=0&&r.value<=1))
    const biceps=analysis.rows.find(m=>m.ids[0]==='biceps_brachii_long_l')
    assert.ok(biceps.stress>0)
    assert.ok(Math.abs(biceps.area*biceps.stress-biceps.force)<1e-8)
    return biceps.value
  })
  assert.ok(efforts[1]>efforts[0]+.2)
})

test('Releasing a stance lets gravity collapse it while the floor arrests the fall',t=>{
  const sim=start(t,'Warrior II')
  run(sim,.5)
  const y=sim.center.y
  sim.configure({active:false})
  const {analysis}=run(sim,4)
  assert.ok(sim.center.y<y-.3)
  assert.ok(analysis.rows.every(m=>m.value<.001))
  assert.equal(analysis.assistMoment,0)
  assert.ok(Math.abs(analysis.total-analysis.weight)<10)
})

test('Changing friction changes the path to the same target',t=>{
  const positions=[.01,.9].map(friction=>{
    const sim=start(t)
    sim.configure({friction})
    sim.aim(poses.Chair)
    run(sim,3)
    return sim.center
  })
  assert.ok(positions[0].distanceTo(positions[1])>.03)
})

test('Standing to plank transfers support onto the palms and back to the feet',t=>{
  const sim=start(t)
  const session=controller(sim,rig,{name:'Mountain',kg:70,load:0})
  for(const name of ['Plank','Mountain']){
    session.target({name,angles:poses[name]})
    const via=new Set()
    let frame
    for(let i=0;i<360;i++){
      frame=session.advance(.05)
      if(frame.analysis.via)via.add(frame.analysis.via)
      else if(sim.ready)break
    }
    assert.ok(via.has('Tabletop'))
    assert.equal(frame.analysis.via,null)
    const {analysis}=run(sim,2)
    const contacts=analysis.sites.map(s=>s.name)
    for(const side of ['l','r'])assert.ok(contacts.includes((name==='Plank'?'palm_':'foot_')+side),contacts.join(','))
    assert.ok(name==='Plank'?sim.center.y<.55:sim.center.y>.8,sim.center.y.toString())
  }
})

test('Elasticity, optional plastic set, activation delay and relaxation remain distinct',()=>{
  const data={ten_length:[1],ten_velocity:[0],qvel:[0],ctrl:[0],actuator_moment:[.04],
    moment_colind:[0],moment_rowadr:[0],moment_rownnz:[1]}
  const drive=recruit([{st:{id:'test_l',names:{en:'Test'}}}],data,timestep)
  const m=drive.muscles[0]
  drive.solve([10],true,false)
  assert.ok(m.value>0&&m.value<.1)
  data.ten_length[0]=1.4
  for(let i=0;i<300;i++)drive.solve([0],false,false)
  assert.equal(m.set,0)
  const passive=m.force
  assert.ok(passive>0)
  for(let i=0;i<300;i++)drive.solve([0],false,true)
  assert.ok(m.force<passive)
  const set=m.set
  assert.ok(set>0)
  data.ten_length[0]=1
  drive.solve([0],false,true)
  assert.equal(m.set,set)
  assert.ok(m.force<.001)
})

test('Closing and reopening a wide stance returns close to the starting footprint',t=>{
  const sim=start(t,'Warrior II')
  const origin=sim.center
  for(const name of ['Mountain','Warrior II']){
    sim.aim(grounded(rig,poses[name]).angles)
    const {analysis}=run(sim,4)
    for(const side of ['l','r'])assert.ok(analysis.sites.some(s=>s.name==='foot_'+side))
  }
  assert.ok(sim.center.distanceTo(origin)<.25)
})

test('Without motor assistance tendon tension alone can flex the elbow in free space',t=>{
  const sim=start(t,'Mountain',0,.6)
  sim.configure({gravity:0,assist:false})
  sim.aim(poses['Biceps curl'])
  const {analysis,angles}=run(sim,.8)
  assert.equal(analysis.assistMoment,0)
  assert.equal(analysis.assistJoint,0)
  assert.equal(analysis.total,0)
  assert.ok(angles.forearm_l.flexion>25,angles.forearm_l.flexion.toString())
  assert.ok(analysis.rows.some(m=>m.ids[0].startsWith('biceps_brachii')&&m.force>1))
})

const preset=name=>({name,angles:poses[name],kg:70,load:0})
function checkRise(session){
  const sim=session.sim
  const start=sim.time
  const stages=new Set()
  let previous=sim.hipHeight
  session.target(preset('Mountain'))
  assert.equal(sim.hipHeight,previous)
  while(sim.time-start<10){
    const {analysis}=session.advance(1/30)
    assert.ok(Math.abs(sim.hipHeight-previous)<.06,'Continuous rise without a reset')
    previous=sim.hipHeight
    if(analysis.via)stages.add(analysis.via)
    else if(sim.ready&&sim.hipHeight>.87)break
  }
  assert.ok(stages.has('Low squat')&&stages.has('Chair'))
  const {state,position,angles}=run(sim,1)
  assert.ok(sim.feetLoaded)
  assert.ok(sim.hipHeight>.87)
  assert.ok(state.p.head.y+position.y>1.45)
  for(const side of ['l','r'])assert.ok(Math.abs(angles['shin_'+side].flexion)<8)
  return stages
}

test('A crossed-leg sit can return to Mountain without pinning a foot',t=>{
  const sim=start(t,'Warrior II')
  const session=controller(sim,rig,preset('Warrior II'))
  run(sim,1)
  session.target(preset('Easy Pose'))
  for(let i=0;i<40;i++)session.advance(.05)
  assert.ok(sim.hipHeight<.26&&sim.ankleSpacing<.13)
  assert.ok(checkRise(session).has('Uncross'))
})

test('Straight-legged and forward-bent seated poses transfer weight to the feet',t=>{
  for(const name of ['Staff','Seated Forward Bend']){
    const sim=start(t,name)
    run(sim,1)
    checkRise(controller(sim,rig,preset(name)))
  }
})

test('Reselecting Mountain while flat on the back recovers from the actual body state',t=>{
  const sim=start(t,'Staff')
  // Recreate the old failure by asking for extension with no weight transfer.
  sim.aim(poses.Mountain,false)
  run(sim,3)
  assert.ok(sim.hipHeight<.12)
  checkRise(controller(sim,rig,preset('Mountain')))
})

test('Airplane keeps the left foot planted through the hinge and sustained hold',t=>{
  for(const from of ['Mountain','Warrior II']){
    const sim=start(t,from)
    const session=controller(sim,rig,preset(from))
    run(sim,1)
    session.target(preset('Airplane'))
    let transferred=false
    for(let i=0;i<12*30;i++){
      const {state,position,analysis}=session.advance(1/30)
      assert.ok(state.p.head.y+position.y>.75,from+' tipped forward')
      if(analysis.via)continue
      transferred=true
      assert.deepEqual(analysis.sites.map(s=>s.name),['foot_l'])
    }
    assert.ok(transferred)
    assert.ok(sim.balancedOnLeft)
    const {state,position}=sim.snapshot()
    assert.ok(state.p.foot_r.y+position.y>.75)
    assert.ok(Math.abs(state.p.head.y-state.p.pelvis.y)<.1)
    session.target(preset('Mountain'))
    for(let i=0;i<180;i++)session.advance(1/30)
    assert.ok(sim.feetLoaded)
    assert.ok(sim.snapshot().state.p.head.y-sim.snapshot().state.p.pelvis.y>.58)
  }
})

test('Neural feedback changes muscle force, preserves balance and decays on release',async t=>{
  const {default:policy}=await import('../src/predictor.json',{with:{type:'json'}})
  const sim=start(t)
  const session=controller(sim,rig,preset('Mountain'))
  sim.configure({policy})
  run(sim,1)
  session.target(preset('Airplane'))
  let frame
  for(let i=0;i<270;i++){
    frame=session.advance(1/30)
    assert.ok(frame.state.p.head.y+frame.position.y>.7)
    assert.ok(frame.analysis.rows.every(m=>m.force>=0&&m.value>=0&&m.value<=1))
  }
  assert.equal(frame.analysis.via,null)
  assert.ok(sim.balancedOnLeft)
  assert.ok(frame.state.p.foot_r.y+frame.position.y>.75)
  const previous=sim.center
  sim.configure({policy:null})
  assert.deepEqual(sim.center,previous)
  sim.configure({policy,active:false})
  assert.ok(run(sim,1).analysis.rows.every(m=>m.value<.001))
})

test('Direct training controls only muscle excitation and resets reproducibly',t=>{
  const sim=start(t)
  const {reset,advanceMuscles,actions,data,muscles}=sim.directEnvironment()
  function attempt(level){
    reset()
    actions.fill(level)
    for(let i=0;i<30;i++)advanceMuscles()
    assert.ok(data.qfrc_applied.every(x=>x===0))
    assert.ok(muscles.every(m=>m.value>=0&&m.value<=1))
    return data.qpos.slice()
  }
  const passive=attempt(0)
  assert.ok(muscles.every(m=>m.value===0))
  const active=attempt(.1)
  assert.notDeepEqual(active,passive)
  assert.deepEqual(attempt(0),passive)
  assert.deepEqual(attempt(.1),active)
  actions[0]=NaN
  assert.throws(advanceMuscles,/Invalid muscle actions/)
})

import {liveStance} from '../src/stance.js'
import stanceWeights from '../src/stance.json' with {type:'json'}

test('Learned Mountain balance rejects a diagonal push without assist',t=>{
  const sim=start(t)
  const trial=liveStance(sim,stanceWeights)
  function advance(frames){
    let frame
    for(let i=0;i<frames;i++){
      frame=trial.advance(.04)
      assert.equal(frame.analysis.assistJoint,0)
      assert.equal(frame.analysis.assistMoment,0)
      assert.ok(sim.hipHeight>.87)
    }
    return frame
  }
  advance(100)
  const before=sim.center
  trial.push(17,-15)
  advance(8)
  assert.ok(sim.center.distanceTo(before)>.005)
  const f=advance(150)
  assert.ok(sim.center.distanceTo(before)<.01)
  assert.ok(sim.feetLoaded)
  assert.ok(f.analysis.rows.some(m=>m.value>.02))
})

test('Quiet stance reduces squared activation while supporting body weight',t=>{
  for(const optimized of [false,true]){
    const sim=start(t)
    const trial=liveStance(sim,optimized?stanceWeights:{...stanceWeights,offset:null})
    let mean=0
    for(let i=0;i<150;i++){
      const frame=trial.advance(.04)
      if(i>=100)for(const m of frame.analysis.rows)mean+=m.value**2/50
    }
    assert.ok(sim.feetLoaded&&!trial.stepped)
    assert.ok(optimized?mean<1:mean>2.8)
  }
})

test('A strong backward push produces an unloaded step and a stable landing',t=>{
  const sim=start(t),trial=liveStance(sim,stanceWeights)
  const foot=frame=>frame.state.p.foot_r.clone().add(frame.position)
  let frame
  for(let i=0;i<100;i++)frame=trial.advance(.04)
  const before=foot(frame)
  trial.push(0,-54)
  let lifted=false,landed=false
  for(let i=0;i<300;i++){
    frame=trial.advance(.04)
    const after=foot(frame)
    const load=frame.analysis.sites.filter(c=>/^(foot|toes)_r$/.test(c.name)).reduce((n,c)=>n+c.normal,0)
    if(!load&&after.y>before.y+.006)lifted=true
    if(lifted&&load>160&&before.z-after.z>.08)landed=true
    assert.ok(sim.supported&&sim.hipHeight>.81)
    assert.ok(frame.state.p.head.y+frame.position.y>1.49)
    if(i>50)assert.ok(frame.analysis.rows.reduce((sum,m)=>sum+m.value**2,0)<12)
    assert.equal(frame.analysis.assistMoment+frame.analysis.assistJoint,0)
  }
  assert.ok(trial.stepped&&landed&&sim.feetLoaded)
})

import {decision} from '../src/decision.js'
import stepModel from '../src/steps.json' with {type:'json'}

test('The live selector waits for gentle pushes and mirrors diagonal steps',t=>{
  for(const [x,z,foot] of [[0,-22,undefined],[10,-54,'l'],[-10,-54,'r']]){
    const sim=start(t),trial=liveStance(sim,stanceWeights,decision(stepModel.units))
    trial.push(x,z)
    for(let i=0;i<250;i++)trial.advance(i%2?.034:.046)
    assert.equal(trial.foot,foot)
    assert.ok(sim.feetLoaded&&sim.hipHeight>.81)
    assert.ok(foot?trial.distance>.08:trial.distance<.035)
  }
})

test('Live sideways and forward recovery loads both feet and stays upright after landing',t=>{
  for(const [x,z] of [[-90,0],[90,0],[0,165]]){
    const sim=start(t),trial=liveStance(sim,stanceWeights,decision(stepModel.units))
    trial.push(x,z)
    for(let i=0;i<375;i++){
      const frame=trial.advance(i%2?.035:.045)
      assert.ok(sim.supported&&sim.hipHeight>.79)
      assert.equal(frame.analysis.assistMoment+frame.analysis.assistJoint,0)
    }
    assert.equal(trial.foot,x>0?'l':'r')
    assert.ok(sim.feetLoaded&&trial.distance>.08)
  }
})

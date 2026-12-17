import {grounded} from './balance.js'
import {waypoints} from './approaches.js'
import {poses} from './pose.js'

// High-level support changes only. No timing, translations, keyframes
// or recorded trajectories are passed to the integrator.
export function goals(from,to){
  if(from===to||!poses[from]||!poses[to])return []
  const dog='Downward-Facing Dog'
  const route=waypoints(from,to)
  if(route.length<=2&&!route.includes(dog))return []
  if(route.length===3&&route[1]==='Mountain'&&!route.includes(dog))return []
  const knees=['Chair','Thunderbolt','Tabletop']
  const result=[]
  for(let i=0;i<route.length;i++){
    const a=route[i-1],b=route[i]
    if(a==='Mountain'&&b===dog)result.push(...knees)
    if(a===dog&&b==='Mountain')result.push(...knees.slice().reverse())
    result.push(b)
  }
  // Enter or leave from the nearest shared support.
  const path=[]
  for(const name of result){
    const i=path.indexOf(name)
    if(i>=0)path.length=i+1
    else path.push(name)
  }
  return path.slice(1,-1)
}

// A straight-legged target can pin a seated body on its back. Fold the
// knees first, then pitch the trunk forward to roll weight onto both feet.
// These are motor references only. Ground reaction must lift the pelvis.
function crouch(lean,hip,knee,ankle){
  const angles={root:{flexion:lean},spine:{flexion:24},neck:{flexion:-5}}
  for(const side of ['l','r']){
    angles['thigh_'+side]={flexion:hip,abduction:10}
    angles['shin_'+side]={flexion:knee}
    angles['foot_'+side]={dorsiflexion:ankle}
    angles['upper_arm_'+side]={flexion:70,abduction:16}
    angles['radius_'+side]={supination:-90}
  }
  return angles
}
// Lift and extend one shin first to free overlapping ankles before
// loading the feet. Symmetric knee extension can lock the shins together.
const uncross=crouch(-50,123,128,4)
uncross.shin_r.flexion=40
uncross.thigh_l={flexion:112,abduction:22,rotation:-18}
uncross.thigh_r.abduction=21
const rise=[
  {name:'Uncross',angles:uncross,hold:1.4},
  {name:'Tuck',angles:crouch(-36,104,121,12)},
  {name:'Low squat',angles:crouch(0,98,137,28),height:.20},
  {name:'Chair',angles:poses.Chair,height:.53}
]

const hingePoses=new Set(['Airplane','Warrior III','Revolved Half Moon'])
// Spread the arms and bend the free knee so its toes clear the floor.
const lift={name:'Weight transfer',angles:{
  ...poses['T-pose'],thigh_l:{abduction:-5},thigh_r:{flexion:19},shin_r:{flexion:55},foot_r:{dorsiflexion:10}
}}
export function controller(sim,rig,model){
  const {kg,load}=model
  let current=model.name,transferring=false,queue=[],since=0,standing,phase=null,attempts=0
  function next(walk=true){
    const goal=queue.shift()
    current=goal.name
    since=sim.time
    transferring=goal===lift
    if(transferring)return sim.aim(goal.angles,false)
    sim.aim(grounded(rig,goal.angles,kg,load)?.angles||goal.angles,walk)
  }
  function recover(){
    attempts++
    queue=[standing]
    if(hingePoses.has(standing.name))queue.unshift(lift)
    if(standing.name!=='Mountain'&&standing.name!=='Chair'){
      queue.unshift({name:'Mountain',angles:poses.Mountain})
    }
    const needsUncrossing=sim.ankleSpacing<.13||attempts>1
    phase=needsUncrossing?0:1
    since=sim.time
    sim.aim(rise[phase].angles,false)
  }
  function target(model,manual=false){
    phase=null
    attempts=0
    standing=null
    if(manual){
      queue=[]
      sim.aim(model.angles,false)
      return
    }
    const s=rig.solve(model.angles)
    if(s.p.pelvis.y-s.floor>.4&&s.near.length&&s.near.every(site=>site.name.startsWith('foot'))){
      standing=model
      // Inspect the body even on a repeat click or after a fall. The last
      // requested pose is not necessarily the pose the body reached.
      if(sim.hipHeight<.26)return recover()
    }
    queue=goals(current,model.name).map(name=>({name,angles:poses[name]}))
    if(hingePoses.has(model.name)&&!hingePoses.has(current)){
      if(current!=='Mountain'&&queue.at(-1)?.name!=='Mountain')queue.push({name:'Mountain',angles:poses.Mountain})
      queue.push(lift)
    }
    queue.push(model)
    next()
  }
  function updateGoals(){
    if(!sim.options.active||!sim.supported)return
    const elapsed=sim.time-since
    if(phase!==null){
      const step=rise[phase]
      if(elapsed<(step.hold??.8)||(!sim.ready&&elapsed<2.6))return
      if(step.height&&(sim.hipHeight<step.height||!sim.feetLoaded)){
        if(elapsed>3&&attempts<2)recover()
        return
      }
      phase++
      since=sim.time
      if(phase<rise.length)sim.aim(rise[phase].angles,false)
      else{
        phase=null
        // Avoid initiating a lateral step midway through knee extension.
        next(false)
      }
    }else if(queue.length){
      if(transferring){
        // Wait for the supporting foot to take the load before tipping.
        if(elapsed>1&&sim.ready&&sim.balancedOnLeft)next()
        else if(elapsed>4&&attempts<2){
          if(sim.hipHeight<.26)return recover()
          attempts++
          queue.unshift({name:'Mountain',angles:poses.Mountain},lift)
          next()
        }
      }else if((elapsed>1&&sim.ready)||elapsed>3.2)next()
    }else if(standing&&attempts<2&&elapsed>1.3&&sim.hipHeight<.26){
      // A quick change of target may arrive while the hips are still falling.
      recover()
    }
  }
  function advance(dt){
    const frame=sim.advance(dt,updateGoals)
    frame.analysis.via=phase!==null?rise[phase].name:queue.length?current:null
    return frame
  }
  return {sim,target,advance,kg,load}
}

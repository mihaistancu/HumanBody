import {surfaceHeight} from '../src/floor.js'
import {Vector3} from 'three'
import init from '@mujoco/mujoco'
import {loadRig} from '../test-support/rig.js'
import {createRig,poses} from '../src/pose.js'
import {refine} from '../src/smooth.js'
import {fitHipAttachments} from '../src/hip.js'
import {fitRibMuscles} from '../src/ribs.js'
import {grounded} from '../src/balance.js'
import {simulation} from '../src/dynamics.js'
import {controller} from '../src/goals.js'
import {contactHulls,muscleVolumes,timestep} from '../src/physical-model.js'

const mj=await init()
const {meta,geometry}=await loadRig(),rig=createRig(meta)
const meshes=['bones','muscles','connective'].map(id=>refine(geometry(id).joined))
meshes[1]=fitRibMuscles(meshes[1],meshes[0],meta)
fitHipAttachments(meshes[1],meshes[0],meta)
const hulls=contactHulls(meta,meshes),volumes=muscleVolumes(meta,meshes[1])
const lowest=surfaceHeight(meta,meshes)
import {period} from '../src/neural.js'

const sites=['head','hand_l','hand_r','foot_l','foot_r','shin_l','shin_r','pelvis']
const dt=period*timestep
export function poseFeatures(name){
  const {state:s}=grounded(rig,poses[name],70,0)
  return sites.flatMap(id=>s.p[id].clone().sub(s.p.pelvis).toArray())
}

export function teachingSession(sim,from,to){
  const model=name=>({name,angles:poses[name],kg:70,load:0})
  const session=controller(sim,rig,model(from))
  session.target(model(to))
  return session
}
export function trainingBody(name='Mountain',feet=null){
  const a=grounded(rig,poses[name],70,0)
  const offset=new Vector3(-a.state.p.pelvis.x,-lowest(a.state),-a.state.p.pelvis.z)
  const body=feet?splitFeet(rig,hulls,feet):{rig,hulls}
  return simulation(mj,body.rig,body.hulls,a.angles,offset,70,0,volumes)
}

// A task is specified by its endpoints and load. There are no pair IDs
// in the policy. One episode per process at a time bounds memory use.
export function episode([from,to,seconds,load=0],{policy,record,check}={}){
  const kg=70
  const a=grounded(rig,poses[from],kg,load),b=grounded(rig,poses[to],kg,load)
  const offset=new Vector3(-a.state.p.pelvis.x,-lowest(a.state),-a.state.p.pelvis.z)
  const sim=simulation(mj,rig,hulls,a.angles,offset,kg,load,volumes)
  const session=controller(sim,rig,{name:from,kg,load})
  const goal=id=>b.state.p[id].clone().sub(b.state.p.pelvis)
  const targets=sites.map(goal)
  let effort=0,assist=0,work=0,flight=0,motion=0,slip=0,error=0,falls=0
  let prev,previousContacts={},last,frames=0
  function monitor(data,muscles){
    const speed=data.ten_velocity,force=data.qfrc_applied
    for(let i=0;i<muscles.length;i++){
      effort+=muscles[i].value**2*timestep
      work+=Math.abs(muscles[i].force*speed[i])*timestep
    }
    for(let i=3;i<force.length;i++)assist+=force[i]**2*timestep
  }
  try{
    for(let j=0;j<300;j++)sim.step()
    sim.configure({policy,record,monitor})
    session.target({name:to,angles:poses[to],kg,load})
    for(let j=0;j<Math.round(seconds/dt);j++){
      if(j%50===0)check?.()
      const f=session.advance(dt)
      const {state:s,position:p,analysis:e}=f
      const contacts={}
      if(!e.sites.length)flight+=dt
      for(const c of e.sites){
        if(!c.name.startsWith('foot_'))continue
        const at=s.p[c.name].clone().add(p)
        if(previousContacts[c.name])slip+=at.distanceTo(previousContacts[c.name])
        contacts[c.name]=at
      }
      previousContacts=contacts
      if(s.p.head.y+p.y<.35)falls++
      if(j%5===0){
        const points=sites.map(id=>s.p[id].clone().add(p))
        if(prev){
          const velocity=points.map((pt,k)=>pt.clone().sub(prev[k]).multiplyScalar(10))
          if(last)for(let k=0;k<sites.length;k++)motion+=velocity[k].distanceToSquared(last[k])*100
          last=velocity
        }
        prev=points
      }
      if(j>=Math.round(seconds/dt)-50){
        for(let i=0;i<sites.length;i++)error+=s.p[sites[i]].clone().sub(s.p.pelvis).distanceToSquared(targets[i])
        error+=(sim.hipHeight-(b.state.p.pelvis.y-b.state.floor))**2
        frames++
      }
    }
    const result={from,to,load,seconds,effort,work,assistRms:Math.sqrt(assist/seconds),
      accelRms:Math.sqrt(motion/((seconds*10-2)*sites.length)),footTravel:slip,flight,falls,
      error:Math.sqrt(error/(frames*(sites.length+1)))}
    if(Object.values(result).some(x=>typeof x==='number'&&!Number.isFinite(x)))throw Error('Nonfinite rollout')
    return result
  }finally{sim.dispose()}
}

// Unassisted initial condition for the isolated single-support curriculum.
import {splitFeet} from '../src/foot-model.js'
export function singleSupportBody(adduction=5,feet=null,inspect=null){
  const angles={...poses.Mountain,thigh_l:{abduction:-adduction},foot_l:{inversion:-adduction},
    thigh_r:{flexion:18},shin_r:{flexion:43},foot_r:{dorsiflexion:8}}
  const state=rig.solve(angles)
  const offset=new Vector3(-state.p.pelvis.x,-lowest(state),-state.p.pelvis.z)
  const body=feet?splitFeet(rig,hulls,feet):{rig,hulls}
  inspect?.(body)
  return simulation(mj,body.rig,body.hulls,angles,offset,70,0,volumes)
}

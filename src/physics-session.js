import {splitFeet} from './foot-model.js'
import loadMujoco from '@mujoco/mujoco'
import wasm from '@mujoco/mujoco/mujoco.wasm?url'
import {simulation} from './dynamics.js'
import {contactHulls,muscleVolumes} from './physical-model.js'
import {controller} from './goals.js'
import {grounded} from './balance.js'

let runtime,hulls,volumes
export async function initializePhysics(rig,view){
  runtime??=loadMujoco({locateFile:file=>file.endsWith('.wasm')?wasm:file})
  const mj=await runtime
  hulls??=contactHulls(rig.meta,view.geometry)
  volumes??=muscleVolumes(rig.meta,view.geometry[1])
  return (model,settings,holdAngles,feet)=>{
    const {kg,load}=model
    const initial=holdAngles?{angles:holdAngles,state:rig.solve(holdAngles)}:grounded(rig,model.angles,kg,load)
    const body=holdAngles||feet?.library?splitFeet(rig,hulls,feet):{rig,hulls}
    const sim=simulation(mj,body.rig,body.hulls,initial.angles,view.initialPosition(initial.state),kg,load,volumes)
    sim.configure(settings)
    return controller(sim,rig,model)
  }
}

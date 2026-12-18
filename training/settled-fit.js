import {trainingBody} from './rollout.js'
import {poseHold,markerError} from '../src/pose-hold.js'

// Use a previous unassisted rollout to propose an initial condition only.
// The new hold always starts from rest and is judged against the library.
export function settledFit(name,source,seconds,blend=1){
 const {control,rest}=source
 const sim=trainingBody(name,{pad:.001,...control})
 try{
  const e=sim.directEnvironment(),error=markerError(e)
  const p=poseHold(sim,name,rest,false,90,control)
  const q=e.data.qpos.slice()
  const {poseTest:t}=p.advance(seconds)
  if(t.driftAt!=null||t.reason)return null
  const pose=Array.from(e.data.qpos),drive=Array.from(e.actions)
  for(const [i,a] of e.axes.entries()){
   const j=i+7,[lo,hi]=a.range.map(x=>x*Math.PI/180)
   pose[j]=Math.max(lo,Math.min(hi,q[j]+blend*(pose[j]-q[j])))
  }
  e.initializeRest({pose,drive})
  const depth=e.floorSamples()[0].at.y
  if(depth<-.003||depth>.002){
   pose[1]-=depth+.0005
   e.initializeRest({pose,drive})
  }
  const {max,rms}=error()
  if(!(max<.1&&rms<.05))return null
  return {control,rest:{pose,drive},method:'settle '+seconds+' blend '+blend}
 }finally{sim.dispose()}
}

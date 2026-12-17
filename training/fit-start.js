import {trainingBody} from './rollout.js'
import {poseControl,markerError} from '../src/pose-hold.js'
import {solve} from './static-fit.js'
import {balanceDrive,musclePairs} from '../src/body-control.js'
// Change the initial condition only. Never write poses during a hold.
export function fitStart(name,style,bilateral=false,options={}){
 const sim=trainingBody(name,{pad:.001,bilateral})
 try{
  const e=sim.directEnvironment(),{data:d,axes}=e
  const initial=d.qpos.slice(),error=markerError(e)
  const policy=poseControl(sim,e,null,name,options.tilt??(style===0?0.001:style===1?.035:.075))
  const seed=d.qpos.slice()
  policy.step()
  const drive=e.actions.slice()
  if(bilateral)balanceDrive(drive,musclePairs(e.muscles),1)
  policy.reset(()=>e.initializeRest({pose:seed,drive}))
  for(let i=0;i<(options.ticks??[5,13,24][style]);i++)policy.step()
  const pose=d.qpos.slice()
  const clamp=(v,l,h)=>Math.max(l,Math.min(v,h))
  for(const [i,a] of axes.entries()){
   const radius=/hallux/.test(a.id)?1.5:.105
   pose[i+7]=clamp(clamp(pose[i+7],initial[i+7]-radius,initial[i+7]+radius),a.range[0]*Math.PI/180,a.range[1]*Math.PI/180)
  }
  if(options.offsets){
   for(const [i,a] of axes.entries()){
     const delta=options.offsets[a.name]??0
     pose[i+7]=clamp(pose[i+7]+delta,a.range[0]*Math.PI/180,a.range[1]*Math.PI/180)
   }
  }
  if(bilateral){
    pose[0]=pose[5]=pose[6]=0
    const length=Math.hypot(pose[3],pose[4])
    pose[3]/=length;pose[4]/=length
    for(const [i,a] of axes.entries()){
      const j=axes.findIndex(b=>b.name===a.name.replace('_r_','_l_'))
      if(j>=0&&i!==j)pose[i+7]=pose[j+7]=(pose[i+7]+pose[j+7])/2
      if(/^(spine|neck)/.test(a.id)&&a.axis!=='flexion')pose[i+7]=0
    }
  }
  e.initializeRest({pose,drive})
  pose[1]-=e.floorSamples()[0].at.y+(options.depth??.00045)
  e.initializeRest({pose,drive})
  let rest
  try{rest=solve(e,{search:true,precision:true})}catch(err){
   if(err.message==='Seed outside joint limits')return null
   throw err
  }
  if(!rest.pose.every(Number.isFinite)||Math.hypot(rest.forceError,rest.momentError)>190)return null
  const dot=initial.slice(3,7).reduce((s,v,i)=>s+v*rest.pose[i+3],0)
  if(Math.abs(dot)<Math.cos(.05))return null
  if(axes.some((a,i)=>Math.abs(rest.pose[i+7]-initial[i+7])>(a.id.startsWith('hallux_')?1.6:.21)))return null
  e.initializeRest(rest)
  const {max,rms}=error()
  if(max>.095||rms>.045||e.floorSamples()[0].at.y<-.003)return null
  return rest
 }finally{sim.dispose()}
}

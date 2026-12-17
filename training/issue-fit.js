import starts from '../src/pose-starts.json' with {type:'json'}
import points from '../src/equilibria.json' with {type:'json'}
import {trainingBody} from './rollout.js'
import {warriorStart} from './warrior-start.js'
import {balanceDrive,musclePairs} from '../src/body-control.js'
import {markerError} from '../src/pose-hold.js'
import {prepareSupport} from '../src/pose-support.js'
import {solve} from './static-fit.js'
import lib from '../src/verified-holds.json' with {type:'json'}
import {symmetric} from './hold-check.js'

// Use the same feedback channels as existing holds, with no external actuators.
// A matched arm configuration can supply a seed, never a constraint.
export function issueFit(name,attempt,observations,report=()=>{}){
 const isT=name==='T-pose'
 const control=structuredClone(lib.Star.control)
 control.bilateral=symmetric(name)
 const body=control.body
 if(!isT){
   body.point=0
   body.reach=[350,100,650,0][attempt%4]
   body.pair=control.bilateral?.5:0
   body.handWeight=[30,120,5][attempt%3]
   body.pressure=control.bilateral&&observations.loads.palm_l?1:0
   body.neckWeight=[6,20,3][attempt%3]
   body.gaze=[180,80,240][attempt%3]
   body.load=[.6,.9,.4][attempt%3]
   for(const [axis] of observations.residual.slice(0,3)){
     body.axisGain[axis]=[1,2.4,.6,1.4][attempt%4]
   }
 }
 const sim=trainingBody(name,{pad:.001,...control})
 try{
   const e=sim.directEnvironment(),{axes,muscles,data:d}=e
   const error=markerError(e)
   let rest
   const offset=[0,-.015,.015,-.03,.03][attempt%5]
   if(isT){
     const seed=attempt%2?starts[name]:points.mountain
     rest={pose:[...seed.pose],drive:muscles.map((_,i)=>seed.drive[i]??0)}
     if(attempt>=2)body.reach=[0,80,240,600][Math.floor(attempt/2)%4]
   }else if(['Chair','Goddess','Squat','Standing Side Bend','Standing Backbend','Forward fold','Half Forward Bend'].includes(name)){
     const options={align:[.1,.05,.15][attempt%3],share:.5,fit:true,armPenalty:35,offset}
     rest=warriorStart(sim,options).rest
   }else{
     const {pose,drive}=prepareSupport(sim,e,['Thunderbolt','Hero','Child’s Pose'].includes(name),[.02,.06,.001,.04][attempt%4])
     const depth=[.0004,.0002,.0007][attempt%3]
     pose[1]-=e.floorSamples()[0].at.y+depth
     e.initializeRest({pose,drive})
     rest=solve(e,{search:true,precision:true,armPenalty:[35,15,65][attempt%3]})
   }
   if(isT){
     const donor=attempt%2?lib.Star:lib['Warrior II']
     const arm=/^(upper_arm|forearm|scapula|radius|hand|index|middle|ring|little|thumb)_/
     for(const [i,a] of axes.entries())if(arm.test(a.id))rest.pose[i+7]=donor.rest.pose[i+7]
     for(let i=0;i<muscles.length;i++)for(let j=d.moment_rowadr[i];j<d.moment_rowadr[i]+d.moment_rownnz[i];j++){
       if(arm.test(axes[d.moment_colind[j]-6]?.id))rest.drive[i]=donor.rest.drive[i]
     }
   }
   for(const [i,a] of axes.entries()){
     const [lo,hi]=a.range.map(x=>Math.PI*x/180)
     rest.pose[i+7]=Math.max(lo,Math.min(hi,rest.pose[i+7]))
   }
   if(isT){
     e.initializeRest(rest)
     rest.pose[1]-=e.floorSamples()[0].at.y+.0004
   }
   if(control.bilateral)balanceDrive(rest.drive,musclePairs(muscles),body.pair)
   e.initializeRest(rest)
   const {max,rms,marker}=error(),floor=e.floorSamples()[0].at.y
   report({max,rms,marker,floor})
   if(!(max<.1&&rms<.05&&floor>=-.003&&floor<=.002))return null
   return {control,rest:{pose:Array.from(rest.pose),drive:Array.from(rest.drive)},method:'contact fit '+attempt}
 }catch(error){
   report(error.message)
   if(error.message==='Seed outside joint limits')return null
   throw error
 }finally{sim.dispose()}
}

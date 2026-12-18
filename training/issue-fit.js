import starts from '../src/pose-starts.json' with {type:'json'}
import points from '../src/equilibria.json' with {type:'json'}
import {trainingBody} from './rollout.js'
import {warriorStart} from './warrior-start.js'
import {balanceDrive,musclePairs} from '../src/body-control.js'
import {markerError,restForRig} from '../src/pose-hold.js'
import {prepareSupport} from '../src/pose-support.js'
import {solve} from './static-fit.js'
import lib from '../src/verified-holds.json' with {type:'json'}
import {symmetric} from './hold-check.js'

// Use the same feedback channels as existing holds, with no external actuators.
// A matched arm configuration can supply a seed, never a constraint.
export function issueFit(name,attempt,observations,report=()=>{},clearance={}){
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
     rest=solve(e,{search:true,precision:true,clearance,armPenalty:[35,15,65][attempt%3]})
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
   return {control,rest:{pose:Array.from(rest.pose),drive:Array.from(rest.drive)},method:'contact fit '+attempt,clearance}
 }catch(error){
   report(error.message)
   if(error.message==='Seed outside joint limits')return null
   throw error
 }finally{sim.dispose()}
}

// Refit recruitment away from a measured hard stop. Clearance is in degrees
// and only constrains the initial search. The simulator retains its full ROM.
export function refitLimit(name,candidate,axis,degrees,recruit=true){
 const {control,rest}=candidate
 if(!rest||!axis)return null
 const sim=trainingBody(name,{pad:.001,...control})
 try{
   const e=sim.directEnvironment(),error=markerError(e)
   const clearance={[axis]:degrees}
   if(symmetric(name))clearance[axis.replace(/_([lr])_/,(_,s)=>s==='l'?'_r_':'_l_')]=degrees
   const seed=restForRig(e,rest)
   e.initializeRest(seed)
   const fit=recruit?solve(e,{search:true,precision:true,clearance,armPenalty:65}):structuredClone(seed)
   if(!recruit)for(const [i,a] of e.axes.entries()){
     if(!clearance[a.name])continue
     const [lo,hi]=a.range
     if(hi-lo<2*degrees)return null
     fit.pose[i+7]=Math.max((lo+degrees)*Math.PI/180,Math.min((hi-degrees)*Math.PI/180,fit.pose[i+7]))
   }
   e.initializeRest(fit)
   const depth=e.floorSamples()[0].at.y
   if(depth<-.003||depth>.002){
     fit.pose[1]-=depth+.0004
     e.initializeRest(fit)
   }
   const {max,rms}=error(),floor=e.floorSamples()[0].at.y
   if(!(max<.1&&rms<.05&&floor>=-.003&&floor<=.002))return null
   return {control,rest:{pose:fit.pose,drive:fit.drive},method:'clearance '+axis+' '+degrees+' fit='+recruit}
 }catch(err){
   if(err.message==='Seed outside joint limits')return null
   throw err
 }finally{sim.dispose()}
}

// Changing the folded hip moves the toe contact by several mm per degree.
// Keep pelvis and opposite shin height unchanged by fitting a second hinge.
export function foldedHip(candidate,margin,hinge,name='Revolved Head to Knee'){
 const side=name==='Pigeon Stretch'?'l':'r'
 const {control,rest}=candidate
 const sim=trainingBody(name,{pad:.001,...control})
 try{
   const e=sim.directEnvironment(),error=markerError(e)
   const {pose,drive}=structuredClone(rest)
   const height=()=>{
     e.initializeRest({pose,drive})
     return e.floorSamples().find(p=>p.id==='toes_'+side).at.y
   }
   const goal=height()
   const hip=e.axes.findIndex(a=>a.name==='thigh_'+side+'_rotation')
   pose[hip+7]=(e.axes[hip].range[1]-margin)*Math.PI/180
   const j=e.axes.findIndex(a=>a.name===hinge),k=j+7
   const [lo,hi]=e.axes[j].range.map(v=>v*Math.PI/180)
   for(let i=0;i<6;i++){
     const y=height()
     if(Math.abs(y-goal)<1e-6)break
     const prev=pose[k]
     pose[k]+=1e-5
     const slope=(height()-y)*1e5
     if(Math.abs(slope)<.001)return null
     pose[k]=Math.max(lo,Math.min(hi,prev+(goal-y)/slope))
   }
   if(Math.abs(height()-goal)>.0001||e.floorSamples()[0].at.y<-.003||Math.abs(pose[k]-rest.pose[k])>.15)return null
   const {max,rms}=error()
   if(max>=.1||rms>=.05)return null
   return {control,rest:{pose,drive},method:'preserve toe height '+margin+' '+hinge}
 }finally{sim.dispose()}
}

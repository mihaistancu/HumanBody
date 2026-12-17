import {trainingBody} from './rollout.js'
import {poseControl,markerError} from '../src/pose-hold.js'
import starts from '../src/pose-starts.json' with {type:'json'}
const name='Upward Salute',rest=starts[name]
const sim=trainingBody(name,{pad:.001}),e=sim.directEnvironment(),{data:d,axes,byId}=e
const n=x=>Math.round(x*1000)/1000
const j=axes.findIndex(a=>a.id==='upper_arm_r'&&a.axis==='flexion')+6
const forward=id=>d.xpos[byId[id]*3+2]
// Compare identical stationary starts. At zero speed the bias is gravity alone.
function snapshot(gravity,drive){
 sim.configure({gravity})
 e.initializeRest({pose:rest.pose,drive})
 console.log({gravity,biasTorque:n(-d.qfrc_bias[j]),muscle:n(d.qfrc_actuator[j]),passiveJoint:n(d.qfrc_passive[j]),constraint:n(d.qfrc_constraint[j]),acceleration:n(d.qacc[j])})
 return d.actuator_force.slice()
}
try{
 const passive=snapshot(9.81,rest.drive.map(()=>0))
 snapshot(0,rest.drive)
 const forces=snapshot(9.81,rest.drive)
 const pulls=[]
 for(let i=0;i<forces.length;i++){
  const start=d.moment_rowadr[i]
  for(let k=start;k<start+d.moment_rownnz[i];k++){
   if(d.moment_colind[k]!==j)continue
   const coefficient=d.actuator_moment[k]
   pulls.push({muscle:e.muscles[i].ids[0],active:n((forces[i]-passive[i])*coefficient),passive:n(passive[i]*coefficient),total:n(forces[i]*coefficient)})
  }
 }
 console.table(pulls.sort((a,b)=>Math.abs(b.total)-Math.abs(a.total)).slice(0,8))
 e.reset()
 const error=markerError(e)
 const policy=poseControl(sim,e,rest,name)
 let request
 e.inspectRequest=goal=>{request=goal[j]}
 const trace=[]
 for(let i=0;i<=1500;i++){
   if([0,30,300,600,900,1020,1500].includes(i)){
     trace.push({seconds:i/300,handZ:n(forward('hand_r')),shoulderZ:n(forward('upper_arm_r')),pelvisZ:n(forward('pelvis')),
       flexion:n(d.qpos[j+1]*180/Math.PI),gravityAndMotion:n(-d.qfrc_bias[j]),muscle:n(d.qfrc_actuator[j]),jointResistance:n(d.qfrc_passive[j]),lastRequest:n(request??0)})
   }
   policy.step()
 }
 console.table(trace)
 // Diagnostic only. Cancel the passive component of the two lower
 // pectoralis paths bilaterally at their current moment arms. The
 // production controller and the library audit never apply this torque.
 const paths=e.muscles.flatMap((m,i)=>/^pectoralis_major_(abdominal|sternocostal)_/.test(m.ids[0])?[i]:[])
 for(const fraction of [0,.5,1]){
   policy.reset(()=>e.initializeRest(rest))
   let driftAt=null
   for(let tick=0;tick<18000;tick++){
     d.qfrc_applied.fill(0)
     for(const i of paths){
       const m=e.muscles[i],length=Math.max(.025,m.rest)
       const stretch=Math.max(0,(d.ten_length[i]-m.rest)/m.rest-.08)
       const tension=m.capacity*Math.max(0,Math.min(.085,stretch*(.14*stretch+.003*d.ten_velocity[i]/length)))
       const a=d.moment_rowadr[i]
       for(let k=a;k<a+d.moment_rownnz[i];k++)
         d.qfrc_applied[d.moment_colind[k]]-=fraction*tension*d.actuator_moment[k]
     }
     policy.step()
     if((tick+1)%6===0){
       const {rms,max}=error()
       if(!driftAt&&(rms>=.05||max>=.1))driftAt=(tick+1)/300
     }
     if(driftAt&&tick>=1019)break
   }
   console.log({fraction,driftAt,relativeZ:n(forward('hand_r')-forward('upper_arm_r')),flexion:n(d.qpos[j+1]*180/Math.PI)})
 }
}finally{sim.dispose()}

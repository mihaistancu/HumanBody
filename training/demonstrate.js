import {trainingBody,teachingSession,poseFeatures} from './rollout.js'

export const frames=400
export const taskInput=(from,to)=>[...poseFeatures(from),...poseFeatures(to)]
export function poseError(frame,target){
  const {p}=frame.state
  let sum=0
  for(const [i,id] of ['head','hand_l','hand_r','foot_l','foot_r','shin_l','shin_r','pelvis'].entries()){
    const v=p[id].clone().sub(p.pelvis).toArray()
    for(let j=0;j<3;j++)sum+=(v[j]-target[3*i+j])**2
  }
  return Math.sqrt(sum/8)
}

// The teacher records requested muscle excitations separately from its
// external motors. Only excitation and body observations are imitated.
export function demonstrate(from,to){
  const sim=trainingBody(from),env=sim.directEnvironment()
  try{
    for(let i=0;i<300;i++)sim.step()
    const session=teachingSession(sim,from,to)
    const rows=[],motors=[]
    let ticks=0,flight=0,lift=null,frame,assist=0
    sim.configure({monitor(d,m,command){
      if(ticks++%6)return
      const {x,z}=sim.center
      rows.push([...d.qpos,x,z,...command])
      motors.push(Array.from(d.qfrc_applied))
      for(const torque of d.qfrc_applied)assist+=torque**2/frames
    }})
    for(let i=0;i<frames;i++){
      frame=session.advance(.02)
      if(!sim.supported)flight++
      if(lift===null&&sim.balancedOnLeft)lift=i
    }
    const error=poseError(frame,poseFeatures(to))
    const stats={from,to,error,flight,lift,assist:Math.sqrt(assist)}
    if(rows.length!==frames||flight||!(error<.1)||to==='Airplane'&&lift===null)
      throw Error('Rejected demonstration '+JSON.stringify(stats))
    return {input:taskInput(from,to),rows,motors,stats}
  }finally{sim.dispose()}
}

import {trainingBody,poseFeatures,teachingSession} from './rollout.js'
import {taskInput,poseError,frames} from './demonstrate.js'
import {inferMovement,exciteMovement} from '../src/imitation.js'
import stance from '../src/stance.json' with {type:'json'}

export function practice(model,from,to,demo=null){
  const infer=inferMovement(model,taskInput(from,to))
  const rows=Array.from({length:frames},(_,i)=>infer(i))
  const sim=trainingBody(from),env=sim.directEnvironment()
  const {data:d,head,actions}=env,target=poseFeatures(to)
  const start=Math.max(0,(demo?.stats.lift??0)-16)
  let restore
  if(demo){
    for(let i=0;i<300;i++)sim.step()
    const teacher=teachingSession(sim,from,to)
    for(let i=0;i<start;i++)teacher.advance(.02)
    restore=env.checkpoint()
  }
  function trial(gains,help=0,local=false){
    if((local||help)&&!demo)throw Error('Missing teacher')
    if(local)restore()
    else env.reset()
    const first=local?start:0,last=local?first+75:frames
    let held=0,effort=0,travel=0,rough=0,track=0,previous=null,peak=0
    for(let t=first;t<last;t++){
      const row=rows[t]
      exciteMovement(env,stance,row,rows[t-1]??row,sim.center,gains)
      const external=d.qfrc_applied
      external.fill(0)
      if(help){
        const torque=demo.motors[t]
        for(let j=3;j<external.length;j++)external[j]=help*torque[j]
      }
      for(let j=0;j<6;j++)env.advanceMuscles()
      const h=d.xpos[3*head+1]
      if(!Number.isFinite(h)||!sim.supported||h<.65||sim.hipHeight<.55)break
      const velocity=d.qvel
      for(let i=0;i<velocity.length;i++){
        travel+=Math.abs(velocity[i])*.02
        if(previous)rough+=(velocity[i]-previous[i])**2
      }
      previous=velocity.slice()
      for(let i=0;i<actions.length;i++)effort+=env.muscles[i].value**2*.02
      let err=0
      for(let j=3;j<row.length&&j<d.qpos.length;j++)err+=(row[j]-d.qpos[j])**2
      track+=Math.sqrt(err)
      peak=Math.max(peak,Math.sqrt(err))
      held++
    }
    const error=local?track/Math.max(1,held):poseError(sim.snapshot(),target)
    const support=to==='Airplane'?sim.balancedOnLeft:sim.feetLoaded
    const pass=held===last-first&&(local?peak<.6:support&&error<.1&&sim.velocity.length()<.1)
    const score=pass
      ?10000-100*error-2*track-.1*effort-.03*travel-.06*rough
      :held*10-20*error-10*track/Math.max(1,held)
    return {held:held/50,seconds:(last-first)/50,help,local,pass,score,error,effort,travel,rough,peak,support}
  }
  return {trial,start,dispose:()=>sim.dispose()}
}

import {trainingBody} from './rollout.js'
import {warriorStart} from './warrior-start.js'
import {guard,trial,save,read,check} from './pose-observe.js'
import {eligible} from './hold-check.js'
const name='Warrior II'
const progress=read('warrior.json')
progress.rows??=[]
for(let i=progress.rows.length;i<150;i++){
 check()
 let start=performance.now()
 const sim=trainingBody(name,{pad:.001})
 const options={align:[.1,.095,.105,.11,.115][Math.floor(i/5)%5],fit:true,armPenalty:[35,60,90,20,12][i%5],share:[.55,.57,.53,.58,.54,.56][Math.floor(i/25)]}
 let result
 try{result=warriorStart(sim,options)}finally{sim.dispose()}
 const {rest,max,rms,floor}=result
 const residual=Math.hypot(rest.forceError,rest.momentError)
 const row={options,max,rms,floor,residual}
 if(max<.1&&rms<.05&&floor>-.003&&residual<170){
  const control={body:{}}
  const r=trial(name,control,rest,false,true)
  row.time=r.time
  if(!progress.best||r.time>progress.best.r.time)progress.best={rest,r,control,options}
  if(eligible(name,r,90)){
    await guard.rest(start)
    start=performance.now()
    const replay=trial(name,control,rest,true)
    if(eligible(name,replay,90))progress.verified={rest,r:replay,control,options}
  }
 }
 progress.rows.push(row)
 console.log(i,residual.toFixed(2),rms.toFixed(3),row.time,guard.usage().corePercent)
 save('warrior.json',progress)
 if(progress.verified)break
 await guard.rest(start)
}
console.log(guard.usage())

import {trainingBody} from './rollout.js'
import {warriorStart} from './warrior-start.js'
import {guard,trial,save,check,read} from './pose-observe.js'
import {eligible} from './hold-check.js'
import {poses} from '../src/pose.js'
import lib from '../src/verified-holds.json' with {type:'json'}
const name=process.argv[2]||'Reverse Warrior'
if(!poses[name])throw Error('Unknown pose')
const control={...lib['Warrior II'].control,body:{...lib['Warrior II'].control.body,point:0}}
const file='auto-'+name.replaceAll(' ','-')+'.json'
const log={name,rows:[]}
for(const spec of process.argv.slice(3)){
 check()
 const start=performance.now()
 const [align=.1,share=.55,armPenalty=35,offset=0]=spec.split(',').map(Number)
 const options={align,share,armPenalty,offset,fit:true}
 const sim=trainingBody(name,{pad:.001,...control})
 const {rest,max,rms,floor}=warriorStart(sim,options)
 sim.dispose()
 const r=trial(name,control,rest,false,true,90)
 console.log(spec,rest.forceError.toFixed(1),rest.momentError.toFixed(1),max.toFixed(3),rms.toFixed(3),floor.toFixed(4),r.time,r.part,JSON.stringify(r.loads),r.observations.at(-1)?.motion.slice(0,3))
 log.rows.push({options,control,rest,r,max,rms,floor})
 save(file,log)
 await guard.rest(start)
 if(eligible(name,r,90))break
}
console.log(guard.usage())

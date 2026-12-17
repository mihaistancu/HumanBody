import {trial,guard,read,save,check} from './pose-observe.js'
import {eligible} from './hold-check.js'
const name='Warrior II'
const progress=read('warrior-control.json')
progress.rows??=[]
for(let i=progress.rows.length;i<96;i++){
 check()
 let start=performance.now()
 const {rest,options}=read('warrior.json').best
 const control={body:{load:[0,.25,.6,1][i%4],filter:.1,feedback:[1,2,.5][Math.floor(i/4)%3],reach:[150,450,900,0][Math.floor(i/12)%4],cost:i<48?25:3,handWeight:6,axisGain:{upper:1.8,scapula:1.5}}}
 const r=trial(name,control,rest,false,true)
 progress.rows.push({time:r.time,options,control})
 if(!progress.best||r.time>progress.best.r.time){
   progress.best={rest,control,r,options}
   console.log(i,r.time,r.part,r.near)
 }
 if(eligible(name,r,90)){
   await guard.rest(start)
   check()
   start=performance.now()
   const replay=trial(name,control,rest,true)
   if(eligible(name,replay,90))progress.verified={rest,control,r:replay,options}
 }
 save('warrior-control.json',progress)
 if(progress.verified)break
 await guard.rest(start)
}
console.log(guard.usage())

import {check,guard,save,trial,read} from './pose-observe.js'
import {eligible} from './hold-check.js'
const name='Warrior I',rows=[]
const source=read('stride.json')
for(const spec of process.argv.slice(2)){
 check()
 const start=performance.now(),[idx,load,reach=900,feedback=2,filter=.1,armWeight=1,overhead=0]=spec.split(',').map(Number)
 const {rest,control}=structuredClone(source[idx])
 Object.assign(control.body,{load,reach,feedback,filter,armWeight,overhead})

 const r=trial(name,control,rest,false,true,90)
 console.log(spec,r.time,r.part,JSON.stringify(r.loads),r.observations.at(-1)?.motion[0])
 rows.push({spec,control,rest,r})
 save('stride-feedback.json',rows)
 await guard.rest(start)
 if(eligible(name,r,90))break
}
console.log(guard.usage())

import {names,read,save,trial,guard,check} from './pose-observe.js'
const baseline=read('baseline.json')
for(const name of names){
 if(baseline[name])continue
 check()
 const start=performance.now()
 const r=baseline[name]=trial(name,undefined,undefined,false,true)
 save('baseline.json',baseline)
 console.log(Object.keys(baseline).length,name,r.time,r.reason,r.slip)
 await guard.rest(start)
}
console.log(guard.usage())

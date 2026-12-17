import {trial,guard,check,save} from './pose-observe.js'
check()
const start=performance.now()
const control={bilateral:true,body:{mirror:true,pair:.2,pressure:1.5}}
const r=trial('Cobra',control,undefined,true,true)
console.log(r.reason,r.symmetry,r.loads,r.slip,r.sustained)
save('cobra.json',{control,r})
await guard.rest(start)
console.log(guard.usage())

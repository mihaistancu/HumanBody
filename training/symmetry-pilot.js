import {trial,guard,check} from './pose-observe.js'
for(const body of JSON.parse(process.argv[2]))for(const name of process.argv.slice(3)){
 check()
 const start=performance.now()
 const r=trial(name,{body,bilateral:true},undefined,false,true)
 console.log(name,body,r.time,r.reason,r.near,r.observations.map(a=>[a.loads.palm_l,a.loads.palm_r,a.loads.pelvis]))
 await guard.rest(start)
}
console.log(guard.usage())

import {check,guard,save,trial} from './pose-observe.js'
import {eligible} from './hold-check.js'
import lib from '../src/verified-holds.json' with {type:'json'}
const rows=[]
for(const name of ['Forward fold','Half Forward Bend','Big Toe']){
 check()
 const start=performance.now(),control=lib['Big Toe'].control
 const r=trial(name,control,undefined,true,true,90)
 console.log(name,r.time,r.reason,r.observations[0].loads,r.loads,r.observations.at(-1).motion.slice(0,3),eligible(name,r,90))
 rows.push({name,control,r})
 save('folds.json',rows)
 await guard.rest(start)
}
console.log(guard.usage())

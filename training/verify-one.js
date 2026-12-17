import {check,guard,save,read,trial} from './pose-observe.js'
import {eligible} from './hold-check.js'
import assert from 'node:assert/strict'
check()
const start=performance.now(),{rest,control,stats}=read('one-3,650,4.json')
const r=trial('Warrior I',control,rest,true,true,90)
console.log(r.reason,r.time,r.rms,r.peakError,r.sustained.length,r.slip,r.loads)
assert.ok(eligible('Warrior I',r,90)&&stats.head<5&&stats.joint<6&&stats.limit<.01&&stats.min>5)
save('one-verified.json',{control,rest,before:.12,high:r.sustained.length,stats})
await guard.rest(start)
console.log(guard.usage())

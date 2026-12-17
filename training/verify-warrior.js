import {trial,save,read,guard,check} from './pose-observe.js'
import {eligible} from './hold-check.js'
import assert from 'node:assert/strict'
check()
const {control,rest}=read('warrior-reach.json')[0]
const start=performance.now()
const r=trial('Warrior II',control,rest,true,true,90)
console.log(r.time,r.reason,r.hands,r.sustained,r.slip,r.loads)
assert.ok(eligible('Warrior II',r,90))
save('warrior-hands.json',{control,rest,r})
await guard.rest(start)
console.log(guard.usage())

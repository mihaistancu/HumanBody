import {names,read,save,guard,trial,check} from './pose-observe.js'
import results from '../src/pose-results.json' with {type:'json'}
const rows=read('corrected.json')
for(const name of names){
 if(rows[name]||results[name]==='Held 60 s')continue
 check()
 const start=performance.now()
 const r=rows[name]=trial(name,{body:{}},undefined,false,true)
 save('corrected.json',rows)
 console.log(name,r.time,r.reason,r.slip,r.loads)
 await guard.rest(start)
}
console.log(guard.usage())

import {holdLab} from './hold-lab.js'
import {readFileSync,writeFileSync} from 'node:fs'
import {setTimeout as rest} from 'node:timers/promises'

const candidate=JSON.parse(readFileSync(process.argv[2]||'test-results/hold/candidate.json'))
const lab=holdLab(),results=[]
try{
  for(const pushes of [[],[[80,3,0],[280,-3,0],[525,0,-3],[750,0,3]],[[110,-2,2],[520,2,-2]]]){
    const t=performance.now()
    const result=lab.trial(candidate.w,30,pushes)
    results.push({pushes,...result})
    console.log(result)
    await rest(Math.ceil(performance.now()-t))
  }
}finally{lab.dispose()}
writeFileSync('test-results/hold-audit.json',JSON.stringify(results,null,2))
if(results.some(r=>!r.pass))process.exitCode=1

import {holdLab,seed} from './hold-lab.js'
import {readFileSync,writeFileSync} from 'node:fs'
import {setTimeout as rest} from 'node:timers/promises'

const w=JSON.parse(readFileSync('test-results/hold/checkpoint.json')).pool[0].w
const lab=holdLab()
const results=[]
try{
  for(const [name,weights] of [['ankle',seed],['withoutHipTorso',w.map((v,i)=>i>=25?0:v)],['combined',w]]){
    const row={name,results:[]}
    for(const pushes of [[],[[100,-2,0]],[[100,2,0]],[[100,0,2]],[[100,0,-2]]]){
      const t=performance.now()
      const a=lab.trial(weights,15,pushes)
      row.results.push({pushes,...a})
      await rest(2*(performance.now()-t))
    }
    console.log(name,row.results.map(a=>a.held))
    results.push(row)
  }
  writeFileSync('test-results/hold-comparison.json',JSON.stringify({results,w,net:lab.fit(w)}))
}finally{lab.dispose()}

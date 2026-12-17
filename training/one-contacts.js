import {trainingBody} from './rollout.js'
import {prepareSupport} from '../src/pose-support.js'
import {read} from './pose-observe.js'
const name='Warrior I'
const {rows,best}=read('tune-Warrior-I.json')
const s=trainingBody(name,{pad:.001,...best.control}),e=s.directEnvironment()
const mm=v=>v.toArray().map(x=>Math.round(x*1000)).join(',')
for(const rest of [prepareSupport(s,e),best.rest,rows.find(r=>r.rest.momentError<14).rest]){
 e.initializeRest(rest)
 console.log(mm(s.center),rest.pose.slice(3,7),e.contacts().map(p=>[p.name,mm(p.at),Math.round(p.normal)]))
 const pts=e.floorSamples()
 for(const id of ['foot_l','arch_l','toes_l','hallux_l','foot_r','arch_r','toes_r','hallux_r']){
 const x=pts.find(p=>p.id===id)
 console.log(id,mm(x.at))
 }
}
s.dispose()

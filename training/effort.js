import {trainingBody} from './rollout.js'
import {stance} from '../src/stance.js'
import previous from '../src/stance.json' with {type:'json'}
import {mkdirSync,writeFileSync} from 'node:fs'
import {setTimeout as rest} from 'node:timers/promises'
const sim=trainingBody(),env=sim.directEnvironment()
const {data:d,muscles}=env
mkdirSync('test-results',{recursive:true})
const {units,outputs}=previous
const net={units,outputs}
const p=stance(sim,net,env)
const t=performance.now(),cpu=process.cpuUsage()
async function run(){
  const start=performance.now()
  p.reset()
  let cost=0,peak=0,err=0
  for(let j=0;j<300;j++){
    for(let i=0;i<6;i++)p.step()
    if(j>=200){
      for(const m of muscles){cost+=m.value**2/100;peak=Math.max(peak,m.value)}
      err=Math.max(err,p.speed)
    }
    if(sim.hipHeight<.87)return Infinity
  }
  await rest(performance.now()-start)
  console.log(...[cost,peak,err,sim.center.z].map(a=>a.toFixed(5)),muscles.slice().sort((a,b)=>b.value-a.value)[0].name)
  return cost
}
let best=await run()
for(let round=0;round<6;round++){
  const rows=muscles.map((m,i)=>{
    const a=[]
    for(let k=d.moment_rowadr[i];k<d.moment_rowadr[i]+d.moment_rownnz[i];k++){
      const v=d.actuator_moment[k]*m.capacity*Math.max(.28,1-1.6*m.strain**2)
      if(Math.abs(v)>.001)a.push([d.moment_colind[k],v])
    }
    return a
  })
  const r=new Float64Array(d.qvel.length),w=new Float64Array(muscles.length)
  rows.forEach((a,i)=>{for(const [k,v] of a)r[k]+=v*muscles[i].value})
  for(let j=0;j<500;j++)for(let i=0;i<rows.length;i++){
    let norm=2,dot=-2*w[i]
    for(const [k,v] of rows[i]){norm+=v*v;dot+=r[k]*v}
    const delta=Math.max(-w[i],dot/norm)
    for(const [k,v] of rows[i])r[k]-=delta*v
    w[i]+=delta
  }
  net.offset=muscles.map((m,i)=>(net.offset?.[i]||0)+.8*(w[i]-env.actions[i]))
  const cost=await run()
  if(cost<best){best=cost;writeFileSync('test-results/lean.json',JSON.stringify(net))}
  else break
}
const usage=process.cpuUsage(cpu)
console.log((usage.user+usage.system)/10/(performance.now()-t),process.resourceUsage().maxRSS/1024)
sim.dispose()

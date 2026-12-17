import {trainingBody} from './rollout.js'
import {stance} from '../src/stance.js'
import {setTimeout as sleep} from 'node:timers/promises'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'

const candidate=JSON.parse(readFileSync(process.argv[2]||'src/stance.json'))
const net=candidate.net??candidate
const sim=trainingBody(),policy=stance(sim,net)
const {data:d,head}=policy.env
const start=performance.now(),cpu=process.cpuUsage()
const results=[]
async function check(seconds,pushes){
  policy.reset()
  let origin,peak=0,tail=0,speed=0,unsupported=0,minHead=2,step=0
  let batch=performance.now()
  for(;step<seconds*50;step++){
    for(const [at,x,z,duration] of pushes)if(step===Math.round(at*50))policy.push(x,z,duration)
    for(let i=0;i<6;i++)policy.step()
    if(step%25===24){await sleep(Math.ceil(performance.now()-batch));batch=performance.now()}
    if(step===149)origin=sim.center
    if(step>=150){
      const offset=sim.center.distanceTo(origin)
      peak=Math.max(peak,offset)
      if(step>=(seconds-2)*50){
        tail=Math.max(tail,offset)
        speed=Math.max(speed,policy.speed)
      }
    }
    if(!Number.isFinite(d.qpos[1]+policy.speed)||d.time<step/50)throw Error('Unstable')
    if(step>10&&!sim.supported)unsupported++
    minHead=Math.min(minHead,d.xpos[3*head+1])
    if(minHead<1.38||peak>.18)break
  }
  const pass=step===seconds*50&&!unsupported&&tail<.01&&speed<.015
  results.push({seconds,pushes,held:step/50,peak,tail,speed,minHead,unsupported,pass})
  console.log(pass,seconds,pushes[0],step/50,...[peak,tail,speed].map(x=>x.toFixed(4)))
}
try{
  await check(60,[])
  for(const [x,z] of [[0,22],[0,-22],[22,0],[-22,0],[15,15],[-15,-15],[-15,15],[15,-15]])
    await check(10,[[3.64,x,z,.2]])
  await check(20,[[3.2,32,6,.16],[6.8,-25,0,.24],[9.6,0,-18,.18],[13.2,0,40,.22]])
  for(const z of [-35,55])await check(10,[[3.4,0,z,.2]])
  await check(30,[[4.8,14,-20,.23],[9.1,-21,17,.21],[15.2,0,-29,.2],[19.9,32,0,.2],[23.8,-19,-18,.18]])
  const usage=process.cpuUsage(cpu),elapsed=performance.now()-start
  const resources={seconds:elapsed/1000,corePercent:(usage.user+usage.system)/10/elapsed,peakMiB:process.resourceUsage().maxRSS/1024}
  console.log(resources)
  if(results.some(r=>!r.pass))process.exitCode=1
  mkdirSync('test-results',{recursive:true})
  writeFileSync('test-results/stance-audit.json',JSON.stringify({results,resources},null,2))
}finally{sim.dispose()}

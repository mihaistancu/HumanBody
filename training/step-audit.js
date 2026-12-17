import {trainingBody} from './rollout.js'
import {stance} from '../src/stance.js'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {setTimeout as rest} from 'node:timers/promises'

const net=JSON.parse(readFileSync(process.argv[2]?'test-results/lean.json':'src/stance.json'))
if(process.argv[2])net.recovery=JSON.parse(readFileSync(process.argv[2]))
const s=trainingBody(),p=stance(s,net)
const start=performance.now(),cpu=process.cpuUsage()
const results=[]
async function check(f,wait,seconds){
  p.reset()
  let minHead=Infinity,maxLean=0,maxEffort=0
  let batch=performance.now(),peak=0,air=0,flight=0,travel=0,landing=0,stable=0,speed=0,held=0,origin,after
  for(let i=-Math.round(wait*50);i<seconds*50;i++){
    if(i===0)p.push(0,-f)
    for(let j=0;j<6;j++)p.step()
    if(i%25===0){await rest(Math.ceil(performance.now()-batch));batch=performance.now()}
    if(i< -1)continue
    const a=s.snapshot()
    const head=a.state.p.head.clone().add(a.position)
    minHead=Math.min(minHead,head.y)
    maxLean=Math.max(maxLean,Math.hypot(head.x-s.center.x,head.z-s.center.z))
    if(i>=100)maxEffort=Math.max(maxEffort,a.analysis.rows.reduce((sum,m)=>sum+m.value**2,0))
    const foot=a.state.p.foot_r.clone().add(a.position)
    const load=k=>a.analysis.sites.filter(c=>/^(foot|toes)_/.test(c.name)&&c.name.endsWith(k)).reduce((n,c)=>n+c.normal,0)
    if(i===-1)origin=foot
    if(!load('r')&&load('l')>300){
      air++
      flight=Math.max(air,flight)
      peak=Math.max(peak,foot.y-origin.y)
    }else air=0
    if(flight>2&&load('r')>160&&!landing){
      landing=i/50
      travel=origin.z-foot.z
    }
    if(!s.supported||s.hipHeight<.81||!Number.isFinite(p.speed))break
    held=(i+1)/50
    if(i>=(seconds-2)*50){
      after=origin.z-foot.z
      speed=Math.max(speed,p.speed)
      if(load('r')>65&&load('l')>65)stable++
    }
  }
  const pass=minHead>1.49&&maxLean<.13&&maxEffort<12&&held===seconds&&stable>=95&&speed<.025&&peak>.006&&flight>=3&&travel>.08&&after>.08
  console.log(f,wait,held,flight,...[peak,travel,speed].map(x=>x.toFixed(4)),stable,pass)
  results.push({minHead,maxLean,maxEffort,f,wait,held,flight,peak,landing,travel,after,speed,stable,pass})
}
try{
  const args=process.argv.slice(3).map(Number)
  for(const f of args.length?args:[54,50,52,56,58])await check(f,4,12)
  if(!args.length)await check(54,3,60)
  if(!args.length)for(const wait of [3.2,5.4,8.16])await check(54,wait,15)
  const {user,system}=process.cpuUsage(cpu),wall=performance.now()-start
  const resources={seconds:wall/1000,corePercent:(user+system)/10/wall,peakMiB:process.resourceUsage().maxRSS/1024}
  console.log(resources)
  if(results.some(r=>!r.pass))process.exitCode=1
  mkdirSync('test-results',{recursive:true})
  writeFileSync('test-results/step-audit.json',JSON.stringify({results,resources},null,2))
}finally{s.dispose()}

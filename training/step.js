import {trainingBody} from './rollout.js'
import {stance} from '../src/stance.js'
import net from '../test-results/lean.json' with {type:'json'}
import {generator} from './fit.js'
import {setTimeout as rest} from 'node:timers/promises'
import {writeFileSync} from 'node:fs'
const s=trainingBody(),p=stance(s,net)
const {data:d}=p.env
const t=performance.now(),cpu=process.cpuUsage()
const report=()=>console.log(Math.round(performance.now()-t),Math.round((process.cpuUsage(cpu).user+process.cpuUsage(cpu).system)/10/(performance.now()-t)),Math.round(process.resourceUsage().maxRSS/1024))
import first from './recovery-seed.json' with {type:'json'}
const seed=first.slice()
for(let i=0;i<900;i++)p.step()
const restore=p.env.checkpoint()
async function run(w,f=-54,seconds=13){
  const before=performance.now()
  net.recovery=w
  p.reset(restore)
  for(let i=0;i<90;i++)p.step()
  p.push(0,f)
  async function finish(score){await rest(Math.ceil(performance.now()-before));return {score,air,height,landing}}
  let score=0,air=0,height=0,landing=0
  for(let i=0;i<seconds*50;i++){
    for(let j=0;j<6;j++)p.step()
    if(i>50){
      if(!s.supported||s.hipHeight<.87||p.speed>.24)return await finish(-1000+i)
      score-=p.speed*25+Math.abs(d.qpos[65])*.3+Math.abs(d.qpos[73])*.3+Math.abs(d.qpos[64])+.5*Math.abs(d.qpos[72])
      continue
    }
    const a=s.snapshot()
    const foot=k=>a.state.p['foot_'+k].clone().add(a.position)
    const l=foot('r'),r=foot('l')
    const load=k=>a.analysis.sites.filter(c=>c.name.endsWith('_'+k)).reduce((a,c)=>a+c.normal,0)
    const v=s.center
    if(s.hipHeight<.80||Math.abs(v.x)>.17||v.z<-.25||v.z>.18||!a.analysis.sites.length)break
    if(!load('r')&&l.y>.061){air++;height=Math.max(height,l.y-.055)}
    if(i>22&&air&&load('r')>327)landing=Math.max(landing,.035-l.z)
    if(i===26)score+=Math.min(.11,-l.x)*750
    score+=2-(i>42?5*Math.abs(r.z-.035)+4*p.speed+Math.abs(load('r')-350)/900:0)+(landing>.07?.4:0)-6*Math.abs(v.x+.015)-4*Math.abs(v.z+.035)-p.speed-3*Math.abs(r.z-.035)-2*Math.abs(l.z+.10)
  }
  await rest(Math.ceil(performance.now()-before))
  return {score:score+Math.min(.04,height)*400+Math.min(.16,landing)*160+Math.min(air,10),air,height,landing}
}
const rng=generator(629)
const scale=[100,90,25,240,20,110,40,0,80,85,15,80,12,65,20,0,80,45,20,65,15,60,20,0,65,50,12,50,15,45,18,0,70,80,15,80,15,70,25,0,70,80,10,40,15,65,20,0,350,.05,110,300,.04,90,60,55,18,40,9,40,20,0,55,55,13,35,8,50,20,0,1800,.035,700]
let best=seed,score=-Infinity
for(let k=0;k<82&&performance.now()-t<150000;k++){
 const w=k?best.map((x,j)=>x+(rng()-.5)*scale[j]*(j<48?0:j>=54&&j<70?.35:1)*(k%4===0?.55:.22)*(1-k/530)):best
 const result=await run(w)
 if(result.score>score){
  best=w;score=result.score
  console.log(k,score.toFixed(2),result.air,result.height.toFixed(3),result.landing.toFixed(3))
  writeFileSync('test-results/recovery.json',JSON.stringify(w))
 }
 if(k%10===0)report()
}
report()
s.dispose()

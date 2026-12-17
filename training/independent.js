import {trainingBody} from './rollout.js'
import {generator} from './fit.js'
import {setTimeout as rest} from 'node:timers/promises'
import {setPriority} from 'node:os'
import {mkdirSync,writeFileSync} from 'node:fs'

try{setPriority(10)}catch{console.warn('Low priority unavailable')}
const seconds=Number(process.env.PILOT_SECONDS??60)
if(!(seconds>=10&&seconds<=600))throw Error('Use 10–600 seconds')
const start=performance.now(),deadline=start+seconds*1000
const sim=trainingBody()
const {data:d,actions,muscles,reset,advanceMuscles,head}=sim.directEnvironment()
reset()
const length=d.ten_length.slice(),height=d.xpos[3*head+1],hip=d.qpos[1]
const random=generator(72311)
let frames=0,compute=0
// Shared nonlinear feedback on local stretch and speed, plus a learned
// offset per path. All coefficients are searched, including feedback signs.
function trial(w,v,duration){
  const before=performance.now()
  reset()
  d.qvel[2]=v
  let loss=0,effort=0,steps=0,minHeight=height,drift=0
  for(;steps<duration*50;steps++){
    const l=d.ten_length,s=d.ten_velocity
    for(let i=0;i<actions.length;i++){
      const scale=Math.max(.04,length[i])
      const z=w? w[0]+w[i+3]+w[1]*100*(l[i]-length[i])/scale+w[2]*s[i]/scale:0
      actions[i]=w?1/(1+Math.exp(-z)):0
    }
    for(let k=0;k<6;k++)advanceMuscles()
    frames++
    let cost=0
    for(const m of muscles)cost+=m.value**2
    effort+=cost/50
    const h=d.xpos[3*head+1]
    minHeight=Math.min(minHeight,h)
    drift=Math.hypot(d.qpos[0],d.qpos[2])
    if(!Number.isFinite(h+cost+drift)||d.time<steps/50)throw Error('Unstable simulation')
    if(h<height-.20||drift>.35)break
    loss+=(height-h)**2+drift**2+(hip-d.qpos[1])**2+.0001*cost
  }
  compute+=performance.now()-before
  return {v,hold:steps/50,minHeight,drift,effort,score:steps-loss*10}
}
const evaluate=w=>[0,-.045,.045].map(v=>trial(w,v,5))
const mean=rows=>rows.reduce((a,b)=>a+b.score,0)/rows.length
async function run(){
  const passive=evaluate(null)
  const w=new Float64Array(actions.length+3)
  w[0]=-4
  let best=w.slice(),rank=-Infinity,rounds=0
  // Paired samples share initial conditions. Freeze the evaluation velocities.
  while(performance.now()<deadline-5000&&rounds<600){
    const t=performance.now()
    const delta=w.map((_,i)=>(random()-.5)*(i===1?2:i===2?5:1))
    const v=[-.02,.02,-.07,.07][rounds%4]
    const a=w.map((x,i)=>x+delta[i]),b=w.map((x,i)=>x-delta[i])
    const A=trial(a,v,3),B=trial(b,v,3)
    const sign=Math.sign(A.score-B.score)
    for(let i=0;i<w.length;i++)w[i]+=.16*sign*delta[i]
    if(rounds%5===0){
      const candidate=A.score>B.score?a:b
      const score=mean([-.03,.03].map(x=>trial(candidate,x,4)))
      if(score>rank){rank=score;best=candidate.slice()}
    }
    rounds++
    await rest(Math.ceil(performance.now()-t))
  }
  if(!rounds)throw Error('Time budget insufficient')
  const learned=evaluate(best)
  const report={rounds,frames,computeMs:Math.round(compute),wallMs:Math.round(performance.now()-start),
    decisionsPerComputeSecond:Math.round(1000*frames/compute),passive,learned}
  console.log(JSON.stringify(report))
  mkdirSync('test-results',{recursive:true})
  writeFileSync('test-results/independent.json',JSON.stringify({...report,weights:[...best]},null,2))
}
try{await run()}finally{sim.dispose()}

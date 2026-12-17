import {trainingBody} from './rollout.js'
import {setTimeout as sleep} from 'node:timers/promises'
const sim=trainingBody()
const env=sim.directEnvironment()
const {data:d,actions,muscles,reset,head}=env
reset()
const n=d.qvel.length,N=actions.length
const pose=d.qpos.slice()
const arm=muscles.map((m,i)=>{
  const row=[]
  for(let k=d.moment_rowadr[i];k<d.moment_rowadr[i]+d.moment_rownnz[i];k++){
    const a=d.actuator_moment[k]*m.capacity
    if(Math.abs(a)>.01)row.push([d.moment_colind[k],a])
  }
  return row
})
// Fit separate nonnegative output weights for positive and negative
// unit moments, regularized to avoid overusing weak paths.
const weights=[]
for(let j=6;j<n;j++)for(const sign of [-1,1]){
  const y=new Float64Array(n),w=actions.slice()
  y[j]=sign
  for(let epoch=0;epoch<60;epoch++)for(let i=0;i<N;i++){
    const a=arm[i]
    if(!a.length)continue
    let norm=80,dot=-80*w[i]
    for(const [k,v] of a){dot+=y[k]*v;norm+=v*v}
    const delta=Math.max(-w[i],dot/norm)
    for(const [k,v] of a)y[k]-=delta*v
    w[i]+=delta
  }
  weights.push(w)
}
const grav=d.qfrc_bias.slice()
import {stance} from '../src/stance.js'
import {generator} from './fit.js'
import {mkdirSync,writeFileSync} from 'node:fs'
const sparse=weights.map(w=>Array.from(w).flatMap((a,k)=>a>1e-7?[k,+a.toPrecision(7)]:[]))
// Fixed Mountain rig order: spine, neck, two arms and two legs.
// The two legs share parameters with opposite lateral responses.
function network(p){
  const units=[]
  for(let j=6;j<n;j++){
    const leg=j>=57,k=(j-57)%8
    const gain=j<21?p[0]:j<27?60:!leg?[45,45,36,36,18,14,12,2,2,2,1,1,1,1,1][(j-27)%15]:p[1+k]
    const bias=gain*pose[j+1]+(leg?p[9+k]:grav[j])
    const side=j>=65?-1:1
    const [x,z,vx,vz]=leg?[p[17+k]*side,p[25+k],p[33+k]*side,p[41+k]]:[0,0,0,0]
    units.push([bias,-gain,x,z,vx,vz,...sparse.slice(2*j-12,2*j-10)])
  }
  return {units,outputs:N}
}
const seed=[700,600,600,600,600,600,200,200,10,
0,0,0,0,0,41,-4.8,0,
0,0,0,0,0,0,0,0,
0,0,0,0,0,-700,0,0,
0,0,0,0,0,0,0,0,
0,0,0,0,0,-180,0,0]
const scale=[200,150,150,100,150,100,80,80,4,
2,2,1,2,1,5,1,.1,
90,90,30,70,25,60,55,1,
90,90,30,70,25,140,55,1,
30,30,8,20,7,18,16,1,
30,30,8,20,7,40,16,1]
const start=performance.now(),cpu=process.cpuUsage()
function resources(){
  const usage=process.cpuUsage(cpu),elapsed=performance.now()-start
  return {seconds:Math.round(elapsed/1000),corePercent:Math.round((usage.user+usage.system)/10/elapsed),peakMiB:Math.round(process.resourceUsage().maxRSS/1024)}
}
async function trial(net,pushes,seconds){
  const t=performance.now()
  const policy=stance(sim,net,env)
  let loss=0,steps=0,peak=0,tail=0,speed=0,effort=0,unsupported=0
  for(;steps<seconds*50;steps++){
    for(const [at,x,z,duration] of pushes)if(steps===Math.round(at*50))policy.push(x,z,duration)
    for(let i=0;i<6;i++)policy.step()
    const c=sim.center,h=d.xpos[3*head+1],drift=Math.hypot(c.x,c.z-.04)
    if(!Number.isFinite(h+drift)||d.time<steps/50)throw Error('Unstable')
    if(h<1.38||drift>.18)break
    if(steps>10&&!sim.supported)unsupported++
    let cost=0
    for(const m of muscles)cost+=m.value**2
    effort+=cost/50
    const v=policy.speed
    loss+=100*drift**2+4*v*v+30*(h-1.544)**2+.018*cost
    peak=Math.max(peak,drift)
    if(steps>=(seconds-1)*50){
      tail=Math.max(tail,drift)
      speed=Math.max(speed,v)
    }
  }
  await sleep(Math.ceil(performance.now()-t))
  return {seconds:steps/50,peak,tail,speed,effort,unsupported,loss:loss+10*(seconds*50-steps)}
}
const random=generator(931)
async function train(){
  mkdirSync('test-results',{recursive:true})
  const schedule=[[1,0,-30],[3,30,0],[5,0,35],[7,-30,0]]
  let best=seed,score=Infinity
  for(let i=0;i<65&&performance.now()-start<110000;i++){
    const p=i?best.map((a,j)=>a+(random()-.5)*scale[j]*(1-i/85)):seed
    const result=await trial(network(p),schedule,9)
    if(result.loss<score){
      best=p
      score=result.loss
      writeFileSync('test-results/stance.json',JSON.stringify({p,net:network(p),result}))
      console.log(i,result.seconds,score.toFixed(3),resources())
    }else if(i%10===0)console.log(i,resources())
  }
  console.log('Finished',resources())
}
try{await train()}finally{sim.dispose()}

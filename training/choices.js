import {mkdirSync,existsSync,readFileSync,writeFileSync,renameSync,unlinkSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {generator} from './fit.js'
import {decision} from '../src/decision.js'
import {limits} from './limits.js'

process.chdir(fileURLToPath(new URL('../',import.meta.url)))
const dir='test-results/choices'
mkdirSync(dir,{recursive:true})
const file=name=>dir+'/'+name
const lock=file('pid')
if(existsSync(lock)){
  const pid=Number(readFileSync(lock))
  try{process.kill(pid,0);throw Error('Training already running')}catch(e){if(e.code!=='ESRCH')throw e}
  unlinkSync(lock)
}
writeFileSync(lock,String(process.pid),{flag:'wx'})
process.on('exit',()=>unlinkSync(lock))
let cancelled=false
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{cancelled=true})
const budget=limits(Number(process.env.CHOICE_SECONDS??5400),file('STOP'),true)
const version=createHash('sha256')
for(const src of ['src/stance.js','src/stance.json','src/decision.js','training/response.js','training/choices.js','src/dynamics.js','src/muscle-drive.js','src/physical-model.js'])version.update(readFileSync(src))
const key=version.digest('hex')
const data=existsSync(file('checkpoint.json'))?JSON.parse(readFileSync(file('checkpoint.json'))):{key,episodes:0,round:0,index:0,cases:[]}
if(data.key!==key)throw Error('Training code changed. Archive test-results/choices before starting a new run.')
function save(name,value){
  writeFileSync(file(name+'.tmp'),JSON.stringify(value))
  renameSync(file(name+'.tmp'),file(name+'.json'))
}
function status(state){
  const report={state,time:new Date().toISOString(),pid:process.pid,round:data.round,index:data.index,episodes:data.episodes,
    verified:data.cases.filter(c=>c.unit).map(c=>[c.push,c.unit.foot,c.unit.delay,c.unit.landing]),...budget.usage()}
  save('status',report)
  console.log(report.time,state,report.episodes,'trials',report.verified.length,'verified',report.corePercent+'% core',report.peakMiB+' MiB',report.thermal)
}
const guard=()=>cancelled?'interrupted':budget.check()
if(guard()){status(guard());process.exit(0)}
status('starting')
const {laboratory,base}=await import('./response.js')
const lab=laboratory()
const pushes=[[0,-54],[5,-54],[-5,-54],[0,-50],[0,-58],[10,-54],[-10,-54],
 [0,-22],[0,22],[22,0],[-22,0],[0,-35],[0,55],
 [0,-46],[0,-62],[15,-54],[-15,-54],[25,-55],[-25,-55],
 [90,0],[-90,0],[0,165],[65,-45],[-65,-45],[60,110],[-60,110]]
function candidates(c){
  const [x,z]=c.push
  const foot=x>0?'l':'r',other=foot==='r'?'l':'r'
  const first=z===-54&&Math.abs(x)>=10?10:z===-50?6:z===-58?9:8
  const plan=[[first,1,foot],[first,1,other],[6,1,foot],[10,1.1,foot],[8,1.1,foot],[10,1,foot],[7,1.05,other],[9,.96,foot]]
  const i=c.attempts
  if(i<plan.length){
    const [delay,amp,side]=plan[i]
    return {foot:side,delay,weights:base.map((v,j)=>[0,3,16,19,21].includes(j)?v*amp:v)}
  }
  const rng=generator(89191+i*73+data.index*12893)
  const initial=c.best?.action??{foot,delay:8,weights:base}
  const rate=i%5===0?.45:i%2?.13:.055
  const weights=initial.weights.map((v,j)=>{
    if(j%8===7&&j<48)return v
    const scale=j<48?[130,120,18,140,12,100,18,0][j%8]:j<54||j>=70?[550,.12,180][j%3===0&&j<54?0:j>=70?j-70:(j-48)%3]:[70,80,10,40,9,65,20,0][(j-54)%8]
    return v+scale*(rng()-.5)*rate
  })
  return {foot:i%13?initial.foot:(initial.foot==='r'?'l':'r'),weights,delay:Math.max(4,Math.min(16,initial.delay+(i%3?0:rng()<.5?-1:1)))}
}
function score(a,[x,z]){
  const dist=Math.hypot(x,z)
  const projection=a.landing?(a.landing.dx*x+a.landing.dz*z)/dist:0
  return a.held*8+Math.min(8,a.flight)+Math.min(.025,a.peak)*200+Math.min(.28,projection)*40+
    a.stable*.12-10*a.lean-10*a.slip-5*a.tailSpeed-.2*a.effort+(a.pass?80:0)
}
let reason=''
const halt=Symbol('halt')
async function run(...args){
  if((reason=guard()))throw halt
  const start=performance.now()
  const a=lab.trial(...args)
  data.episodes++
  await budget.rest(start)
  return a
}
async function train(c){
  if(!c.baseline){
    const a=await run(c.push,null,7)
    c.baseline=a.pass?'stand':'unstable'
    c.baselineHeld=a.held
  }
  if(c.baseline==='stand')return
  const action=candidates(c)
  const a=await run(c.push,action,5)
  const value=score(a,c.push)
  if(!c.best||value>c.best.value)c.best={value,action}
  if(a.pass&&a.landing.dx*c.push[0]+a.landing.dz*c.push[1]>.04*Math.hypot(...c.push)&&(!c.unit||value>c.unit.value)){
    const unit={...action,value,sensor:a.sensor,radius:.009,landing:a.landing}
    const units=[unit,...data.cases.filter(b=>b!==c&&b.unit).map(b=>b.unit)]
    const selector=decision(units)
    const b=await run(c.push,null,12,200,selector)
    if(b.pass&&b.foot===action.foot&&b.at===action.delay&&b.slip<.11){
      const check=await run(c.push,null,10,276,selector)
      if(check.pass&&check.foot===action.foot&&check.at===action.delay)c.unit=unit
    }
  }
  c.attempts++
}
try{
  while(data.round<650){
    const i=data.index
    const c=data.cases[i]??={push:pushes[i],attempts:0}
    const before=data.episodes
    if(!c.unit||c.attempts<8)await train(c)
    data.index=(i+1)%pushes.length
    if(!data.index)data.round++
    if(data.episodes!==before||!data.index){
      save('checkpoint',data)
      save('candidate',{key,units:data.cases.filter(c=>c.unit).map(c=>c.unit)})
      status('running')
    }
    if(!data.index&&data.cases.every(c=>c.baseline==='stand'||c.unit&&c.attempts>=8))break
  }
}catch(e){if(e!==halt){status('error');throw e}}
finally{lab.dispose()}
status(reason||'complete')

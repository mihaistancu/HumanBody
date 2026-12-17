import {mkdirSync,existsSync,readFileSync,writeFileSync,renameSync,unlinkSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {generator} from './fit.js'
import {limits} from './limits.js'

process.chdir(fileURLToPath(new URL('../',import.meta.url)))
const dir='test-results/imitation'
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
for(const src of ['src/stance.json','src/imitation.js','training/rollout.js','training/practice.js','training/imitation.js','training/demonstrate.js','src/dynamics.js','src/muscle-drive.js','src/physical-model.js'])version.update(readFileSync(src))
const key=version.digest('hex')
const data=existsSync(file('checkpoint.json'))?JSON.parse(readFileSync(file('checkpoint.json'))):{key,episodes:0,round:0,index:0,cases:[]}
if(data.key!==key)throw Error('Training code changed. Archive test-results/imitation before starting a new run.')
function save(name,value){
  writeFileSync(file(name+'.tmp'),JSON.stringify(value))
  renameSync(file(name+'.tmp'),file(name+'.json'))
}
function status(state){
  const report={state,time:new Date().toISOString(),pid:process.pid,round:data.round,episodes:data.episodes,
    local:data.local?.results,baseline:data.baseline,best:data.best?.results,heldOut:data.heldOut,...budget.usage()}
  save('status',report)
  console.log(report.time,state,data.round,data.episodes,report.corePercent,report.peakMiB,report.thermal)
}
let reason=''
const halt=Symbol('halt')
function check(){
  reason=cancelled?'interrupted':budget.check()
  if(reason)throw halt
}
async function run(fn){
  check()
  const t=performance.now(),a=fn()
  data.episodes++
  await budget.rest(t)
  return a
}
const labs=[]
try{
  check()
  status('starting')
  const {demonstrate}=await import('./demonstrate.js')
  const {fitImitation}=await import('../src/imitation.js')
  const {practice}=await import('./practice.js')
  const pairs=[['Mountain','Airplane'],['Airplane','Mountain'],['Mountain','T-pose'],['T-pose','Mountain']]
  const demos=[]
  for(const pair of pairs)demos.push(await run(()=>demonstrate(...pair)))
  const model=fitImitation(demos)
  save('imitation',{model,stats:demos.map(d=>d.stats)})
  for(const [i,pair] of pairs.entries())labs.push(practice(model,...pair,demos[i]))
  const initial=[1,1,1,1,1,2,...Array(16).fill(0)]
  async function evaluate(gains,help,local,count){
    const results=[]
    for(const lab of labs.slice(0,count))results.push(await run(()=>lab.trial(gains,help,local)))
    const scores=results.map(a=>a.score)
    return {results,gains,score:results.filter(a=>a.pass).length*100000+Math.min(...scores)+scores.reduce((a,b)=>a+b)/count}
  }
  if(!data.baseline){
    data.best=await evaluate(initial,0,false,4)
    data.baseline=data.best.results
  }
  // Alternate a short curriculum at the saved transfer with full,
  // unassisted trials. Model selection always uses whole unassisted moves.
  while(data.round<180){
    const n=data.round,rand=generator(71173+n*151)
    const local=n<100&&n%5!==4
    const help=local?Math.max(0,1-Math.floor(n/20)*.25):0
    const reset=local&&data.local?.help!==help
    const parent=local?data.local?.gains??initial:n%10===4?data.local.gains:data.best.gains
    const rate=[.03,.12,.4,.06,.2,.08,.5][n%7]
    const gains=parent.map((v,i)=>{
      if(reset||n%10===4)return v
      const step=i<5?1:i===5?6:[35,40,8,35,5,28,12,0][(i-6)%8]
      const x=v+step*rate*(rand()+rand()-1)
      return i<6?Math.max(0,Math.min(i===5?15:3,x)):Math.max(-80,Math.min(80,x))
    })
    const row=await evaluate(gains,help,local,local?2:4)
    if(!Number.isFinite(row.score))throw Error('Nonfinite rollout')
    if(local){
      if(reset||row.score>data.local.score)data.local={...row,help}
    }else if(row.score>data.best.score)data.best=row
    data.round++
    save('checkpoint',data)
    status('running')
  }
  data.heldOut=[]
  for(const pair of [['T-pose','Airplane'],['Airplane','T-pose']]){
    const lab=practice(model,...pair)
    try{data.heldOut.push({pair,...await run(()=>lab.trial(data.best.gains))})}
    finally{lab.dispose()}
  }
  save('checkpoint',data)
  save('candidate',{model,gains:data.best.gains,results:data.best.results,heldOut:data.heldOut})
}catch(e){if(e!==halt){status('error');throw e}}
finally{for(const lab of labs)lab.dispose()}
status(reason||'complete')

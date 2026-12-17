import {mkdirSync,existsSync,readFileSync,writeFileSync,renameSync,unlinkSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {generator} from './fit.js'
import {limits} from './limits.js'

process.chdir(fileURLToPath(new URL('../',import.meta.url)))
const dir='test-results/hold'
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
for(const src of ['src/stance.json','src/stance.js','training/rollout.js','training/hold-lab.js','training/hold.js','training/hold-seed.json','src/dynamics.js','src/muscle-drive.js','src/physical-model.js'])version.update(readFileSync(src))
const key=version.digest('hex')
const data=existsSync(file('checkpoint.json'))?JSON.parse(readFileSync(file('checkpoint.json'))):{key,episodes:0,round:0,index:0,cases:[]}
if(data.key!==key)throw Error('Training code changed. Archive test-results/hold before starting a new run.')
function save(name,value){
  writeFileSync(file(name+'.tmp'),JSON.stringify(value))
  renameSync(file(name+'.tmp'),file(name+'.json'))
}
function status(state){
  const report={state,time:new Date().toISOString(),pid:process.pid,round:data.round,episodes:data.episodes,
    stage:data.stage,best:data.pool?.[0]?.result,checks:data.checks,...budget.usage()}
  save('status',report)
  console.log(report.time,state,data.round,data.stage,report.best?.held,report.corePercent,report.peakMiB,report.thermal)
}
let reason='',lab
const halt=Symbol('halt')
const stages=[[15,[]],[15,[[100,2,0],[250,-2,0]]],[15,[[75,4,0],[150,-4,0],[225,0,4],[300,0,-4]]]]
function check(){
  reason=cancelled?'interrupted':budget.check()
  if(reason)throw halt
}
async function trial(w,t,pushes){
  check()
  const t0=performance.now(),a=lab.trial(w,t,pushes)
  await budget.rest(t0)
  data.episodes++
  return a
}
data.pool??=[]
data.stage??=0
try{
  check()
  status('starting')
  const {holdLab,seed,scales}=await import('./hold-lab.js')
  lab=holdLab()
  while(data.round<1400&&data.stage<3){
    const n=data.round,rng=generator(7817*n+32)
    const p=data.pool[Math.floor(rng()**3*data.pool.length)]?.w??seed
    const rate=[.03,.22,.07,.45,.12,.8,.015][n%7]
    const w=data.replay??(n?p.map((v,i)=>i<25&&n<90?v:v+scales[i]*rate*(i<25?.08:1)*(rng()+rng()-1)):seed)
    const result=await trial(w,...stages[data.stage])
    delete data.replay
    data.pool.push({w,result})
    data.pool.sort((a,b)=>b.result.score-a.result.score)
    data.pool.length=Math.min(6,data.pool.length)
    if(result.pass){
      const quiet=await trial(w,20,[])
      if(quiet.pass){
        data.quiet={w,quiet}
        save('quiet',{net:lab.fit(w),quiet})
        if(data.stage===2){
          const disturbed=await trial(w,20,[[100,-3,2],[235,2,-3],[400,3,2],[610,-2,-3]])
          data.checks={quiet,disturbed}
          if(disturbed.pass){
            save('candidate',{net:lab.fit(w),checks:data.checks,w})
            data.stage++
          }
        }else{
          data.stage++
          data.replay=w
          data.pool=[]
        }
      }
    }
    data.round++
    save('checkpoint',data)
    status('running')
  }
}catch(e){if(e!==halt){status('error');throw e}}
finally{lab?.dispose()}
status(reason||(data.stage===3?'complete':'round limit'))

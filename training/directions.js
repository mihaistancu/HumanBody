import {mkdirSync,existsSync,readFileSync,writeFileSync,renameSync,unlinkSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {decision} from '../src/decision.js'
import {limits} from './limits.js'

process.chdir(fileURLToPath(new URL('../',import.meta.url)))
const dir='test-results/directions'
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
for(const src of ['src/stance.js','src/stance.json','src/decision.js','training/response.js','training/directions.js','training/directional-search.js','src/steps.json','src/dynamics.js','src/muscle-drive.js','src/physical-model.js'])version.update(readFileSync(src))
const key=version.digest('hex')
const data=existsSync(file('checkpoint.json'))?JSON.parse(readFileSync(file('checkpoint.json'))):{key,episodes:0,round:0,index:0,cases:[]}
if(data.key!==key)throw Error('Training code changed. Archive test-results/directions before starting a new run.')
function save(name,value){
  writeFileSync(file(name+'.tmp'),JSON.stringify(value))
  renameSync(file(name+'.tmp'),file(name+'.json'))
}
function status(state){
  const report={state,time:new Date().toISOString(),pid:process.pid,round:data.round,index:data.index,episodes:data.episodes,
    progress:data.cases.map(c=>c.best?.stats),verified:data.cases.filter(c=>c.unit).map(c=>[c.push,c.unit.foot,c.unit.delay,c.unit.landing]),...budget.usage()}
  save('status',report)
  console.log(report.time,state,report.episodes,'trials',report.verified.length,'verified',report.corePercent+'% core',report.peakMiB+' MiB',report.thermal)
}
const guard=()=>cancelled?'interrupted':budget.check()
if(guard()){status(guard());process.exit(0)}
status('starting')
const {laboratory}=await import('./response.js')
const lab=laboratory()
const {propose,quality}=await import('./directional-search.js')
const prior=JSON.parse(readFileSync('src/steps.json')).units
const pushes=[[-90,0],[0,165],[90,0]]
const halt=Symbol('halt')
let reason=''
async function run(...args){
  if((reason=guard()))throw halt
  const start=performance.now()
  const a=lab.trial(...args)
  data.episodes++
  await budget.rest(start)
  return a
}
async function train(c){
  // Restart a stalled local search while keeping its best result on disk.
  if(c.attempts && c.attempts%450===0&&!c.unit){
    c.pool=[]
    c.phaseStart=c.attempts
  }
  const other=data.cases[c.push[0]>0?0:2]
  const peer=c.push[0]&&other?.pool[0]
  const transfer=peer&&c.attempts-(c.phaseStart||0)>35&&peer.score>(c.pool[0]?.score??-Infinity)&&c.transfer!==peer.score
  const action=transfer?{...peer.action,foot:c.push[0]>0?'l':'r'}:propose(c)
  if(transfer)c.transfer=peer.score
  const a=await run(c.push,action,2.4)
  const {score,good}=quality(a,c.push)
  const stats={push:c.push,score:Math.round(score),held:a.held,landing:a.landing,lean:a.lean,slip:a.slip,speed:a.tailSpeed}
  if(Number.isFinite(score)){
    c.pool.push({action,score,stats})
    if(!c.best||score>c.best.score)c.best={action,score,stats}
    c.pool.sort((a,b)=>b.score-a.score)
    c.pool.length=Math.min(8,c.pool.length)
  }
  if(good&&a.held===2.4&&a.lean<.14&&a.slip<.11&&a.tailSpeed<.16&&score>=c.pool[0].score-4){
    const unit={...action,sensor:a.sensor,radius:.008,landing:a.landing}
    const predict=decision([...prior,...data.cases.flatMap(b=>b.unit?[b.unit]:[]),unit])
    let valid=true
    for(const warm of [0,150,225,310]){
      const b=await run(c.push,null,warm?12:5,warm,predict)
      if(!b.pass||!quality(b,c.push).good||b.slip>.11||b.foot!==action.foot||b.at!==action.delay){valid=false;break}
    }
    if(valid)c.unit=unit
  }
  c.attempts++
}
try{
  while(data.round<6500){
    const i=data.index
    const c=data.cases[i]??={push:pushes[i],attempts:0,pool:[]}
    if(!c.unit)await train(c)
    data.index=(i+1)%pushes.length
    if(!data.index)data.round++
    save('checkpoint',data)
    save('candidate',{key,units:[...prior,...data.cases.flatMap(c=>c.unit?[c.unit]:[])]})
    status('running')
    if(data.cases.length===pushes.length&&data.cases.every(c=>c.unit))break
  }
}catch(e){if(e!==halt){status('error');throw e}}
finally{lab.dispose()}
status(reason||'complete')

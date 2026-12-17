import {mkdirSync,existsSync,readFileSync,writeFileSync,renameSync,unlinkSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {decision} from '../src/decision.js'
import {limits} from './limits.js'

process.chdir(fileURLToPath(new URL('../',import.meta.url)))
const dir='test-results/landing'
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
for(const src of ['src/stance.js','src/stance.json','src/decision.js','training/response.js','training/landing.js','training/landing-search.js','training/landing-seeds.json','src/steps.json','src/dynamics.js','src/muscle-drive.js','src/physical-model.js'])version.update(readFileSync(src))
const key=version.digest('hex')
const data=existsSync(file('checkpoint.json'))?JSON.parse(readFileSync(file('checkpoint.json'))):{key,episodes:0,round:0,index:0,cases:[]}
if(data.key!==key)throw Error('Training code changed. Archive test-results/landing before starting a new run.')
function save(name,value){
  writeFileSync(file(name+'.tmp'),JSON.stringify(value))
  renameSync(file(name+'.tmp'),file(name+'.json'))
}
function status(state){
  const report={state,time:new Date().toISOString(),pid:process.pid,round:data.round,index:data.index,episodes:data.episodes,
    progress:data.cases.map(c=>({push:c.push,stage:c.stage,best:c.pool[0]?.stats})),verified:data.cases.filter(c=>c.unit).map(c=>[c.push,c.unit.foot,c.unit.delay,c.unit.landing]),...budget.usage()}
  save('status',report)
  console.log(report.time,state,report.episodes,'trials',report.verified.length,'verified',report.corePercent+'% core',report.peakMiB+' MiB',report.thermal)
}
const guard=()=>cancelled?'interrupted':budget.check()
if(guard()){status(guard());process.exit(0)}
status('starting')
const {laboratory}=await import('./response.js')
const lab=laboratory()

const bundled=JSON.parse(readFileSync('src/steps.json')).units
const seeds=JSON.parse(readFileSync('training/landing-seeds.json'))
const {proposeLanding,accepts,rankLanding}=await import('./landing-search.js')
const prior=bundled.filter(u=>!u.balance)
if(!data.cases.length){
  data.cases=seeds.map(seed=>{
    const unit=bundled.find(u=>u.balance&&u.push.every((v,i)=>v===seed.push[i]))
    return {push:seed.push,attempts:0,stage:unit?3:0,pool:[],unit}
  })
}
const horizons=[3,5,8,12]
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
const combined=()=>[...prior,...data.cases.flatMap(c=>c.unit?[c.unit]:[])]
async function train(c,seed){
  const seconds=horizons[c.stage]
  const peer=seed.push[0]&&data.cases[2-data.index]
  const transfer=peer&&peer.stage>=c.stage&&peer.pool[0]&&peer.pool[0].score!==c.lastPeer&&c.attempts%4===2
  const balance=c.replay??(transfer?peer.pool[0].balance:proposeLanding(seed,c))
  if(transfer)c.lastPeer=peer.pool[0].score
  const action={...seed,balance}
  const a=await run(seed.push,action,seconds)
  const score=rankLanding(a,seconds)
  const stats={seconds,held:a.held,speed:a.tailSpeed,slip:a.slip,lean:a.lean,stable:a.stable,pass:a.pass}
  if(!Number.isFinite(score))throw Error('Nonfinite rollout')
  c.attempts++
  delete c.replay
  c.pool.push({balance,score,stats})
  c.pool.sort((a,b)=>b.score-a.score)
  c.pool.length=Math.min(6,c.pool.length)
  if(!accepts(a,seed))return
  if(c.stage<horizons.length-1){
    c.stage++
    c.replay=balance
    c.pool=[]
    return
  }
  // With the full selector active, repeat the complete push and step
  // from fresh stances. A failed transfer must not become a shipped unit.
  const unit={...action,sensor:a.sensor,radius:.008,landing:a.landing}
  const predict=decision([...combined(),unit])
  const checks=[]
  for(const warm of [150,207,350,263]){
    const b=await run(seed.push,null,warm===263?20:12,warm,predict)
    checks.push({warm,held:b.held,slip:b.slip,speed:b.tailSpeed,pass:accepts(b,seed)})
    if(!checks.at(-1).pass){
      c.lastFailure=checks.at(-1)
      const entry=c.pool.find(e=>e.balance===balance)
      if(entry)entry.score-=20
      c.pool.sort((a,b)=>b.score-a.score)
      return
    }
  }
  c.checks=checks
  c.unit=unit
}
try{
  while(data.round<3000){
    const i=data.index,seed=seeds[i]
    const c=data.cases[i]??={push:seed.push,attempts:0,stage:0,pool:[]}
    if(c.unit){
      if(data.cases.every(b=>b.unit))break
      data.index=(i+1)%seeds.length
      if(!data.index)data.round++
      continue
    }
    await train(c,seed)
    data.index=(i+1)%seeds.length
    if(!data.index)data.round++
    save('checkpoint',data)
    save('candidate',{key,units:combined()})
    status('running')
    if(data.cases.length===seeds.length&&data.cases.every(c=>c.unit))break
  }
}catch(e){if(e!==halt){status('error');throw e}}
finally{lab.dispose()}
status(reason||'complete')

// Final audit. Do not select training hyperparameters on these tasks.
import {episode} from './rollout.js'
import policy from '../src/predictor.json' with {type:'json'}
import {mkdirSync,writeFileSync} from 'node:fs'

const tasks=[
  ['Biceps curl','Airplane',10],['Airplane','T-pose',8],
  ['Warrior II','T-pose',7],['Mountain','Biceps curl',5,6],
  ['T-pose','Biceps curl',5,2],['Chair','Mountain',6,1]
]
const until=performance.now()+90000
function check(){
  if(performance.now()>until)throw Error('Audit exceeded 90 s')
}
const results=tasks.map(task=>{
  const baseline=episode(task,{check})
  const neural=episode(task,{policy,check})
  const delta={}
  for(const key of ['effort','work','assistRms','accelRms']){
    delta[key]=100*(neural[key]/baseline[key]-1)
  }
  console.log(task.join(' '),Object.values(delta).map(n=>n.toFixed(2)).join(' '),
    'falls',baseline.falls,neural.falls,'error',baseline.error.toFixed(3),neural.error.toFixed(3))
  return {baseline,neural,delta}
})
mkdirSync('test-results',{recursive:true})
writeFileSync('test-results/audit.json',JSON.stringify(results,null,2))
if(results.some(({baseline:b,neural:n})=>n.falls||n.flight>b.flight+.04||
  n.error>.12||n.error>b.error+.01||n.assistRms>b.assistRms*1.05+1||
  n.accelRms>b.accelRms*1.1+.05||n.footTravel>b.footTravel+.08))process.exitCode=1

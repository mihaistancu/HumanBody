import {writeFileSync,mkdirSync,renameSync} from 'node:fs'
import {episode} from './rollout.js'
import {fit,generator} from './fit.js'
import {inputs,infer} from '../src/neural.js'

const seed=47811,budget=Number(process.env.TRAIN_SECONDS||120)
const deadline=performance.now()+budget*1000
function check(){
  if(!Number.isFinite(deadline)||performance.now()>deadline)throw Error('Time budget exceeded. Existing policy unchanged.')
}
const train=[['Mountain','T-pose',4],['Mountain','Chair',6],['Chair','Mountain',6],
  ['Mountain','Biceps curl',4,4],['Mountain','Airplane',9],['Airplane','Mountain',7],
  ['Mountain','Warrior II',6],['Warrior II','Mountain',6]]
const validation=[['T-pose','Mountain',4],['Mountain','Biceps curl',4,2],['Mountain','Warrior III',9]]
const test=[['T-pose','Airplane',11],['T-pose','Chair',6],['Biceps curl','T-pose',5,1],['Warrior II','Airplane',12],['Biceps curl','Mountain',5,3],['Chair','T-pose',6]]
const rows=[],random=generator(seed)
function examples(spec,save){
  const history=[],samples=[]
  function record(i,x){
    const buf=history[i]??=[]
    buf.push([...x])
    if(buf.length<4)return
    const row=buf.shift()
    // Mean recruitment 20, 40 and 60 ms into the future. Delay labels
    // within this episode only. Keep quiet samples for calibration.
    const future=(buf[0][0]+buf[1][0]+buf[2][0])/3
    if(save&&random()>(Math.max(future,row[0],row[1])>.015 ? .55 : .015))return
    row.push(future-row[0])
    samples.push(row)
  }
  const metrics=episode(spec,{record,check})
  if(save){
    if(metrics.falls||metrics.error>.18)throw Error('Rejected demonstration '+JSON.stringify(metrics))
    for(const row of samples)rows.push(row)
  }
  return {samples,metrics}
}
const demos=train.map(task=>examples(task,true).metrics)
console.log('Training examples',rows.length)
const net=fit(rows,check,seed)
const valid=validation.map(task=>examples(task,false))
function rmse(model){
  let sum=0,count=0
  const h=[]
  for(const {samples} of valid)for(const x of samples){
    sum+=((model?infer(model,x,h):0)-x[inputs])**2
    count++
  }
  return Math.sqrt(sum/count)
}
const prediction={hold:rmse(null),network:rmse(net)}
console.log('Validation RMSE',prediction)
function evaluate(tasks,base,blend){
  const trial=tasks.map(task=>episode(task,{policy:{...net,blend},check}))
  let score=0,safe=true
  trial.forEach((v,i)=>{
    const b=base[i]
    if(v.falls||v.error>.12||v.error>b.error+.01||v.flight>b.flight+.04||v.footTravel>b.footTravel+.08||
      v.assistRms>b.assistRms*1.05+1||v.accelRms>b.accelRms*1.1+.05)safe=false
    for(const key of ['effort','work','assistRms','accelRms'])score+=(v[key]-b[key])/Math.max(.01,b[key])
  })
  console.log({blend,safe,score})
  return {blend,safe,score,trial}
}
const baseline=valid.map(v=>v.metrics)
const candidates=[.25,.5,.75].map(b=>evaluate(validation,baseline,b))
const best=candidates.filter(v=>v.safe).sort((a,b)=>a.score-b.score)[0]
const reference=test.map(task=>episode(task,{check}))
const heldOut=best&&evaluate(test,reference,best.blend)
const passed=!!(prediction.network<prediction.hold&&best?.score<0&&heldOut?.safe&&heldOut.score<0)
const report={seed,train,demos,rows:rows.length,prediction,baseline,candidates,reference,heldOut,passed}
mkdirSync('test-results',{recursive:true})
writeFileSync('test-results/training.json',JSON.stringify(report,null,2))
if(!passed)throw Error('Validation gate failed. Existing policy unchanged. See test-results/training.json')
check()
const out='src/predictor.json'
writeFileSync(out+'.tmp',JSON.stringify({...net,blend:best.blend,seed})+'\n')
renameSync(out+'.tmp',out)
console.log('Saved',out)

import {singleSupportBody} from './rollout.js'
import {previewHold} from '../src/hold-preview.js'
import {archStiffness} from '../src/foot-model.js'
import {writeFileSync,mkdirSync} from 'node:fs'
import {setTimeout as rest} from 'node:timers/promises'
import {vec} from '../src/pose.js'
import assert from 'node:assert/strict'
import {setPriority} from 'node:os'
try{setPriority(10)}catch{}
const regions=['foot_l','arch_l','toes_l','hallux_l']
const results=[]
const padStudy=process.argv.includes('--pad')
const toeStudy=process.argv.includes('--toe')
for(const ratio of padStudy?[0,.5,1,1.5,2,2.5,3,4,5,0]:toeStudy?[0,.05,.1,.2,.3,.4,.5,.75,1,1.5,2,3,4,0]:[.25,.5,.75,.9,.95,1,1.05,1.1,1.25,1.5,2,4,1]){
  const t=performance.now(),stiffness=archStiffness*(toeStudy||padStudy?1:ratio),toeDrive=toeStudy?ratio:0
  let pad
  const sim=singleSupportBody(5.4,{arch:true,hallux:true,pad:padStudy?ratio/1000:0,stiffness},body=>{pad=body.hulls.hallux_l.map(v=>v.split(' ').map(Number))})
  try{
    const preview=previewHold(sim,toeDrive),samples=[]
    while(!preview.reason){
      const f=preview.advance(.02),a=f.angles,sites=f.analysis.sites
      const loads=regions.map(id=>sites.reduce((sum,c)=>sum+(c.loads[id]||0),0))
      const total=loads.reduce((s,n)=>s+n,0)
      assert.ok(Math.abs(total-f.hold.load)<1e-6)
      const cop=sites.filter(c=>c.name==='foot_l'||c.name==='toes_l').reduce((p,c)=>p.addScaledVector(c.at,c.normal),sim.center.multiplyScalar(0))
      const com=sim.center.sub(f.position)
      const gap=total?Math.hypot(com.x-cop.x/total,com.z-cop.z/total)*1000:null
      const toeGap=1000*Math.min(...pad.map(v=>vec(v).applyQuaternion(f.state.world.hallux_l).y+f.state.p.hallux_l.y+f.position.y))
      samples.push({toeGap,time:f.hold.seconds,angle:a.arch_l.extension,loads,total,gap})
    }
    const last=samples.at(-1),window=samples.filter(a=>a.time>.2&&a.time<=1)
    assert.equal(window.length,40)
    const mean=fn=>window.reduce((n,a)=>n+fn(a),0)/window.length
    const force=mean(a=>a.total)
    const pct=regions.map((_,i)=>100*mean(a=>a.loads[i])/force)
    const row={padMm:padStudy?ratio:0,toeDrive,stiffness,meanToeGapMm:mean(a=>a.toeGap),minToeGapMm:Math.min(...window.map(a=>a.toeGap)),stop:last.time,reason:preview.reason,angle:mean(a=>a.angle),force,pct,meanGapMm:mean(a=>a.gap),
      maxToe:Math.max(...samples.map(a=>a.loads[3])),toeContact:samples.filter(a=>a.loads[3]>1).map(a=>a.time),
      maxAngle:Math.max(...samples.map(a=>Math.abs(a.angle))),endGapMm:last.gap}
    results.push(row)
    console.log(padStudy||toeStudy?ratio:stiffness,row.meanToeGapMm.toFixed(2),toeStudy?toeDrive:stiffness,last.time,row.angle.toFixed(2),Math.round(force),pct.map(p=>p.toFixed(2)),row.maxToe.toFixed(1),row.toeContact.length,row.meanGapMm.toFixed(1),last.gap?.toFixed(1))
  }finally{sim.dispose()}
  await rest(Math.ceil(performance.now()-t))
}
assert.deepEqual(results.pop(),results.find(r=>r.stiffness===archStiffness&&!r.toeDrive))
mkdirSync('test-results',{recursive:true})
writeFileSync(padStudy?'test-results/pad-audit.json':toeStudy?'test-results/toe-audit.json':'test-results/arch-audit.json',JSON.stringify({regions,results},null,2))

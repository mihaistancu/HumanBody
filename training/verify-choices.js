import {laboratory} from './response.js'
import {decision} from '../src/decision.js'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {setTimeout as rest} from 'node:timers/promises'

const model=JSON.parse(readFileSync(process.argv[2]||'src/steps.json'))
const lateral=process.argv.includes('--lateral')
const directional=lateral||process.argv.includes('--directions')
const strong=directional?(lateral?[-90,90]:[-90,90,0]).flatMap(x=>[3,4.14,7].map(wait=>[x,x?0:165,wait,true])):[]
const lab=laboratory(),predict=decision(model.units)
const results=[]
try{
  for(const [x,z,wait,step] of [...strong,[0,0,3,false],[0,-35,3.8,false],[22,0,4,false],[0,55,3,false],
    [0,-54,3,true],[0,-50,4.2,true],[0,-58,6,true],[5,-54,3,true],[-5,-54,3,true],
    [10,-54,4.4,true],[-10,-54,4.4,true],[4.5,-53,5,true],[-4.5,-53,5,true],[0,-52,3.6,true],[0,-56,3.6,true]]){
    const t=performance.now()
    const {sensor,...a}=lab.trial([x,z],null,12,Math.round(wait*50),predict)
    const along=z<0?-a.landing?.dz:z>0?a.landing?.dz:Math.sign(x)*a.landing?.dx
    const cross=Math.abs(z?a.landing?.dx:a.landing?.dz)
    const ok=a.pass&&!!a.foot===step&&(!step||(
      along>(z<0?.08:.07)&&cross<along&&(z<0||a.slip<.11)&&(!x||(x>0?'l':'r')===a.foot)))
    results.push({x,z,wait,...a,ok})
    console.log(x,z,a.foot??'-',a.at,Math.round((a.landing?.dx??0)*1000),Math.round((a.landing?.dz??0)*1000),a.held,ok)
    await rest(Math.ceil(performance.now()-t))
  }
}finally{lab.dispose()}
mkdirSync('test-results',{recursive:true})
writeFileSync(lateral?'test-results/lateral-audit.json':directional?'test-results/directions-audit.json':'test-results/decision-audit.json',JSON.stringify(results,null,2))
if(results.some(r=>!r.ok))process.exitCode=1

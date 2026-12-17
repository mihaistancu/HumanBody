import {generator} from './fit.js'

// Preserve the swing, including the late swing pulse at indices 73–88.
// Fit landing, feedback, sustained stance and a short load-acceptance pulse.
const leg=[80,85,12,65,10,75,25,0,80,85,12,65,10,75,25,0]
const scale=[...Array(32).fill(0),...leg,450,.065,140,450,.08,140,...leg,1300,.07,400,
  ...Array(16).fill(0),...leg]
export function proposeLanding(seed,c){
  const n=c.attempts,rng=generator(48919*n+(seed.push[0]+100)*167)
  const initial=[...seed.weights,...Array(16).fill(0)]
  if(!n)return initial
  // Forward touchdown initially drives both heels up. Explore ankle and
  // knee excitation together before refining the load transfer.
  if(!seed.push[0]&&!c.stage&&(n<=40||n%37===0)){
    const ankle=135+185*rng(),knee=115*rng()
    for(const j of [89,97]){
      initial[j+5]=ankle+75*(rng()-.5)
      initial[j+3]=knee+60*(rng()-.5)
      initial[j]=100*(rng()-.5)
    }
    return initial
  }
  const parent=c.pool[Math.floor(rng()**3*c.pool.length)]?.balance??initial
  const rate=[.1,.035,.28,.05,.012,.16,.55,.022][n%8]
  const group=n%5===0?-1:Math.floor(rng()*4)
  return parent.map((v,i)=>{
    const g=i<48?0:i<54||i>=70&&i<73?1:i<70?2:3
    if(!scale[i]||group!==-1&&group!==g)return v
    return v+scale[i]*rate*(rng()+rng()-1)
  })
}

export function accepts(a,seed){
  const [x]=seed.push
  const along=x?Math.sign(x)*a.landing?.dx:a.landing?.dz
  const cross=Math.abs(x?a.landing?.dz:a.landing?.dx)
  return a.pass&&a.foot===seed.foot&&a.at===seed.delay&&along>.07&&cross<along&&a.slip<.11
}
export function rankLanding(a,seconds){
  const drift=Math.max(0,a.slip-.095)
  return 100*(a.held-seconds)-95*a.motion-8*a.imbalance-100*a.slip-650*drift-
    65*Math.min(a.tailSpeed,.6)-80*a.lean-230*Math.max(0,a.lean-.13)-
    .2*a.effort+.12*a.stable+(a.pass?5:0)
}

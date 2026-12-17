import {t as translate,status,numeric} from './i18n.js'
const el=id=>document.getElementById(id)
function set(id,text){
  text=numeric(text)
  const node=el(id)
  if(node.textContent!==text)node.textContent=text
}
const distance=v=>v<.01?(v*1000).toFixed(2)+' mm':(v*100).toFixed(1)+' cm'

export function balanceDisplay(origin,reference){
  const canvas=el('massPlot'),ctx=canvas.getContext('2d')
  let trace=[[0,0]],peak=0,last=-1,step=.04

  el('reference').className=reference?.startsWith('Held ')?'held':''
  return function paint({poseTest:t,analysis,angles},center){
    set('reference',reference?status(reference):translate('Custom pose'))
    const x=center.x-origin.x,y=origin.z-center.z
    const drift=Math.hypot(x,y)
    peak=Math.max(peak,drift)
    if(t.seconds-last>=step-1e-8){
      trace.push([x,y])
      last=t.seconds
      if(trace.length>=800){trace=trace.filter((_,i)=>!(i%2));step*=2}
    }
    const span=[.003,.01,.03,.1,.25,.5,1,2,4].find(v=>v>=peak)||peak
    ctx.setTransform(2,0,0,2,170,102)
    ctx.clearRect(-85,-51,170,102)
    ctx.strokeStyle='#d3e2e0'
    ctx.lineWidth=1
    ctx.beginPath()
    ctx.moveTo(-78,0);ctx.lineTo(78,0);ctx.moveTo(0,-47);ctx.lineTo(0,47)
    ctx.stroke()
    function circle(x,y,r,color,fill){
      ctx.beginPath()
      ctx.arc(x,y,r,0,Math.PI*2)
      if(fill){ctx.fillStyle=color;ctx.fill()}
      else{ctx.strokeStyle=color;ctx.stroke()}
    }
    const scale=43/span
    circle(0,0,43,'#d3e2e0')
    circle(0,0,21.5,'#e1ebe9')
    ctx.beginPath()
    for(const [a,b] of trace)ctx.lineTo(a*scale,b*scale)
    ctx.lineTo(x*scale,y*scale)
    ctx.strokeStyle='#e99a76'
    ctx.lineWidth=1.8
    ctx.stroke()
    circle(0,0,6,'#116a61')
    circle(x*scale,y*scale,4,'#e05420',true)
    set('plotRange','±'+distance(span))
    set('clockTime',t.seconds.toFixed(1)+' s')
    set('currentDrift',distance(drift))
    set('swaySpeed',distance(t.sway)+'/s')
    set('peakDrift',distance(peak))
    set('massHeight',distance(center.y))
    set('overBase',t.margin===null?translate('No contact'):t.margin<.001?translate('Inside'):distance(t.margin)+' '+translate('outside'))
    set('shapeState',t.driftAt==null?translate('In range'):translate('Drift at')+' '+t.driftAt.toFixed(2)+' s')
    set('supportState',status(t.failure||'')|| (t.driftAt!=null?translate('Pose drift'):t.growing?translate('Growing drift'):t.seconds>=t.duration?translate('Holding steady'):translate('Holding')))
    el('supportState').className=t.failure||t.driftAt!=null||t.growing?'drifting':'held'
    const pair=pattern=>['_l','_r'].map(side=>Math.round(analysis.sites.reduce((v,s)=>v+(pattern.test(s.name)&&s.name.endsWith(side)?s.normal:0),0))).join(' / ')+' N'
    const high=analysis.rows.filter(m=>m.value>.95).length
    set('highDrive',high+' / '+analysis.rows.length)
    el('highDrive').className=high?'drifting':''
    el('warriorStats').hidden=!t.orientation
    if(t.orientation){
      const {head,bend,hands,curl}=t.orientation
      const angle=v=>v.toFixed(1)+'°'
      const reverse=t.name==='Reverse Warrior'
      el('handAim').parentElement.hidden=reverse||t.name==='Warrior I'
      el('upperChangeRow').hidden=t.name!=='Warrior I'
      set('upperChange',t.orientation.rotation.map(angle).join(' / '))
      el('jointChangeRow').hidden=el('neckLimitRow').hidden=!reverse
      set('jointChange',angle(t.orientation.joint))
      set('neckLimit',t.orientation.limit.toFixed(2)+' N·m')
      set('headChange',angle(head))
      set('neckBend',angle(bend))
      set('handAim',hands.map(angle).join(' / '))
      set('fingerDrift',angle(curl))
    }
    if(t.shoulder){
      const {offset,rotation,passive,muscle,bias}=t.shoulder
      el('saluteInfo').hidden=t.name!=='Upward Salute'
      set('handOffset',(Math.abs(offset)*100).toFixed(1)+' cm '+(offset<0?translate('back'):translate('ahead')))
      set('armTurn',rotation.map(v=>Math.round(v)+'°').join(' / '))
      set('armBias',bias.toFixed(2))
      set('armMuscle',muscle.toFixed(2))
      set('armStretch',passive.toFixed(2))
    }
    set('pelvisLoad',Math.round(analysis.sites.find(s=>s.name==='pelvis')?.normal||0)+' N')
    set('handsLoad',pair(/^palm_/))
    set('shinLoad',pair(/^shin_/))
    set('feetLoad',pair(/^(foot|toes)_/))
    set('archBends',['l','r'].map(s=>angles['arch_'+s].extension.toFixed(1)+'°').join(' / '))
    set('toeLoads',['l','r'].map(s=>Math.round(analysis.sites.reduce((v,c)=>v+(c.loads['hallux_'+s]||0),0))).join(' / ')+' N')
    set('worstError',distance(t.worst))
    set('rmsError',distance(t.peak))
    const part=t.farthest?.slice(0,-2)
    const names={thigh:'hip',shin:'knee',foot:'ankle',upper_arm:'shoulder',forearm:'elbow',hand:'wrist'}
    set('worstPoint',names[part]?translate((t.farthest.endsWith('_l')?'Left ':'Right ')+names[part]):translate(t.farthest==='head'?'Head':t.farthest==='pelvis'?'Pelvis':t.farthest||'—'))
  }
}

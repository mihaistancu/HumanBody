import points from './equilibria.json' with {type:'json'}
import hold from './hold-preview.json' with {type:'json'}
import stand from './stance.json' with {type:'json'}
import {stance} from './stance.js'
import {footNetwork} from './foot-model.js'

const opposite=id=>id.replace(/_([lr])(?=_|$)/,(_,s)=>s==='l'?'_r':'_l')
const smooth=t=>t<=0?0:t>=1?1:t*t*(3-2*t)
const mix=(a,b,t)=>a+(b-a)*t
export function switchController(sim,[side=.03,front=.037,start=2.2,duration=1.5,width=.065,sag=.014,lift=.12,hip=.04]=[]){
 const e=sim.directEnvironment(),{data:d,axes,feet}=e
 const ids=e.muscles.map(m=>m.ids[0])
 const at=(i,k)=>d.xpos[feet[i]*3+k]
 function config(p,source,mirror=false){
   const units=footNetwork({...source,resolveSupport:true},axes).units
   const drive=mirror?p.drive.map((_,i)=>p.drive[ids.indexOf(opposite(ids[i]))]):p.drive
   const gains=axes.map(({name,id,axis},i)=>{
     const j=mirror?axes.findIndex(a=>a.name===opposite(name)):i
     const sign=mirror&&/^(neck|spine)/.test(id)&&axis!=='flexion'?-1:1
     const [,q,x,z,vx,vz]=units[j]
     const a=source===hold&&axes[j].id==='foot_l'?1.8:1
     return [sign*p.pose[7+j],q,x*a*sign*(mirror?-1:1),z*a*sign,vx*a*sign*(mirror?-1:1),vz*a*sign]
   })
   return {gains,drive}
 }
 const left=config(points.single,hold),both=config(points.mountain,stand),right=config(points.single,hold,true)
 const net={units:axes.map(()=>[0,0,0,0,0,0,[],[]]),outputs:ids.length,resolveSupport:true,restingDrive:new Float64Array(ids.length)}
 const policy=stance(sim,net,e)
 policy.reset(()=>e.initializeRest(points.single))
 const origin=sim.center,offset=origin.x-at(1,0),forward=origin.z-at(1,2)
 let steps=0
 function tick(){
   const time=steps++/50
   const a=smooth((time-1)/2),b=smooth((time-start)/duration)
   const f=(l,m,r)=>mix(mix(l,m,a),r,b)
   const x=f(origin.x,origin.x-width,at(0,0)-offset)
   const z=f(origin.z,origin.z-sag,at(0,2)+forward)
   for(let i=0;i<ids.length;i++)net.restingDrive[i]=f(left.drive[i],both.drive[i],right.drive[i])
   for(let i=0;i<axes.length;i++){
     const u=net.units[i]
     for(let j=0;j<6;j++)u[j]=f(left.gains[i][j],both.gains[i][j],right.gains[i][j])
     const k=axes[i].name
     if(k==='thigh_r_abduction')u[0]+=side*4*a*(1-a)
     if(k==='thigh_r_flexion')u[0]+=front*4*a*(1-a)
     if(k==='foot_r_dorsiflexion')u[0]+=.16*4*a*(1-a)
     if(k==='foot_l_dorsiflexion')u[0]+=lift*4*b*(1-b)
     if(k==='thigh_l_flexion')u[0]+=hip*4*b*(1-b)
     u[0]=-u[0]*u[1]-u[2]*x-u[3]*z
   }
   for(let j=0;j<6;j++)policy.step()
   return {time,x,z,com:sim.center,feet:feet.map((_,i)=>[at(i,0),at(i,1),at(i,2)]),load:feet.map((_,i)=>e.contacts().filter(c=>c.name.endsWith(i?'_l':'_r')).reduce((n,c)=>n+c.normal,0))}
 }
 return {tick,e}
}

export function switchTrial(sim){
 const {tick}=switchController(sim)
 let frames=0,elapsed=0,reason='',shared=false,held=0,phase='Left support'
 return {
   equilibrium:true,switching:true,feedback:true,
   get reason(){return reason},
   advance(dt){
     elapsed+=dt
     while(!reason&&elapsed+1e-10>=.02){
       const {feet,load:[right,left],com,x,z}=tick()
       frames++
       elapsed-=.02
       if(left>70&&right>70)shared=true
       const lifted=right>600&&left<1&&feet[1][1]-feet[0][1]>.03
       held=lifted?held+1:0
       phase=lifted?'Right support':right>600?'Lifting left':right>10?'Sharing load':frames>50?'Lowering right':'Left support'
       if(left+right<300||sim.hipHeight<.81||Math.hypot(com.x-x,com.z-z)>.10)reason='Balance lost'
       else if(frames>=1000)reason=shared&&held>=750?'Switch held':'Incomplete'
     }
     const frame=sim.snapshot()
     frame.transfer={seconds:frames/50,phase,reason,held:held/50}
     return frame
   }
 }
}

export function paintSwitch({seconds,phase,reason,held},analysis,angles,paused){
 const el=id=>document.getElementById('eq'+id)
 const load=side=>analysis.sites.reduce((n,c)=>n+(c.name.endsWith(side)?c.normal:0),0)
 const l=load('_l'),r=load('_r')
 el('Time').textContent=seconds.toFixed(2)+' / 20 s'
 el('Status').textContent=reason||phase
 el('Play').textContent=reason?'Replay':paused?'Play':'Pause'
 el('Load').textContent=Math.round(l)+' / '+Math.round(r)+' N'
 el('Share').style.width=100*l/Math.max(1,l+r)+'%'
 el('Held').textContent=held.toFixed(2)+' s'
 el('Toe').textContent=Math.round(analysis.sites.reduce((n,c)=>n+(c.loads.hallux_l||0),0))+' N'
 el('Arch').textContent=angles.arch_l.extension.toFixed(2)+'°'
}

import {footNetwork} from './foot-model.js'
import {stance} from './stance.js'
import net from './hold-preview.json' with {type:'json'}
import {poses} from './pose.js'

export const holdAngles={...poses.Mountain,thigh_l:{abduction:-5.4},foot_l:{inversion:-5.4},
  thigh_r:{flexion:18},shin_r:{flexion:43},foot_r:{dorsiflexion:8}}

export function previewHold(sim,toeDrive){
  const env=sim.directEnvironment()
  const p=stance(sim,footNetwork(net,env.axes,toeDrive),env),origin=sim.center
  const {feet,data,head}=p.env
  const left=feet[1]*3,right=feet[0]*3
  const x=data.xpos[left],z=data.xpos[left+2]
  let elapsed=0,frames=0,reason=''
  return {
    hold:true,
    get reason(){return reason},
    advance(dt){
      elapsed+=dt
      while(!reason&&elapsed+1e-10>=.02){
        for(let i=0;i<6;i++)p.step()
        elapsed-=.02
        frames++
        const pos=data.xpos,c=sim.center
        if(frames>4&&!sim.balancedOnLeft)reason='Support lost'
        else if(pos[right+1]-pos[left+1]<.025)reason='Right ankle lowered'
        else if(pos[head*3+1]<1.44||sim.hipHeight<.81)reason='Body lowered'
        else if(Math.hypot(c.x-origin.x,c.z-origin.z)>.13)reason='Balance lost'
        else if(Math.hypot(pos[left]-x,pos[left+2]-z)>.06)reason='Foot drift'
        else if(frames>=750)reason='15 s reached'
      }
      const frame=sim.snapshot(),c=sim.center
      const dx=c.x-data.xpos[left],dz=c.z-data.xpos[left+2]
      const load=frame.analysis.sites.filter(a=>/^(foot|toes)_l$/.test(a.name)).reduce((n,a)=>n+a.normal,0)
      const arch=frame.angles.arch_l?.extension
      const toe=frame.angles.hallux_l?frame.analysis.sites.reduce((n,a)=>n+(a.loads.hallux_l||0),0):undefined
      frame.hold={arch,toe,seconds:frames/50,dx,dz,load,gap:data.xpos[right+1]-data.xpos[left+1],reason}
      return frame
    }
  }
}

export function paintHold({arch,toe,seconds,dx,dz,load,gap,reason},paused){
  const set=(id,value)=>document.getElementById(id).textContent=value
  set('archBend',arch==null?'Fixed':arch.toFixed(1)+'°')
  set('toeLoad',toe==null?'Shared':Math.round(toe)+' N')
  set('holdTime',seconds.toFixed(2)+' / 15 s')
  set('holdState',reason||(paused?'Paused':'Balancing'))
  set('holdGap',(gap*100).toFixed(1)+' cm')
  set('holdLoad',Math.round(load)+' N')
  set('holdOffset',(100*Math.hypot(dx,dz)).toFixed(1)+' cm')
  const dot=document.getElementById('massDot')
  dot.setAttribute('cx',50+dx*260)
  dot.setAttribute('cy',50+dz*260)
  document.getElementById('holdPlay').textContent=reason?'Replay':paused?'Play':'Pause'
}

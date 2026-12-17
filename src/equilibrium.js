import points from './equilibria.json' with {type:'json'}
import hold from './hold-preview.json' with {type:'json'}
import stand from './stance.json' with {type:'json'}
import {stance} from './stance.js'
import {footNetwork} from './foot-model.js'

export function equilibriumTrial(sim,single,feedback){
  const env=sim.directEnvironment(),{data,feet}=env
  const rest=single?points.single:points.mountain
  const reset=()=>env.initializeRest(rest)
  reset()
  const origin=sim.center
  // Keep the learned gains, recenter the errors at the fitted pose and
  // increase the supporting ankle's response to sway in single support.
  const net=footNetwork({...(single?hold:stand),resolveSupport:true},env.axes)
  net.restingDrive=rest.drive
  net.units=net.units.map(([,q,x,z,vx,vz],i)=>{
    const scale=single&&env.axes[i].id==='foot_l'?1.8:1
    return [-q*rest.pose[i+7]-scale*(x*origin.x+z*origin.z),q,x*scale,z*scale,vx*scale,vz*scale,[],[]]
  })
  const policy=stance(sim,net,env)
  policy.reset(reset)
  let frames=0,elapsed=0,reason='',peak=0,dx=0,dz=0,pending=null,pushing=0
  return {
    equilibrium:true,single,feedback,
    get reason(){return reason},
    push(x,z){if(!reason&&!pushing)pending=[x,z]},
    advance(dt){
      elapsed+=dt
      while(!reason&&elapsed+1e-10>=.02){
        if(pending&&!pushing){
          pushing=6
          if(feedback)policy.push(...pending,.12)
        }
        for(let i=0;i<6;i++){
          if(feedback)policy.step()
          else{
            data.qfrc_applied[0]=pending?.[0]??0
            data.qfrc_applied[2]=pending?.[1]??0
            env.advanceMuscles()
          }
        }
        if(pushing&&!--pushing)pending=null
        elapsed-=.02
        frames++
        const c=sim.center
        dx=c.x-origin.x
        dz=c.z-origin.z
        peak=Math.max(peak,Math.hypot(dx,dz))
        if(peak>.06||sim.hipHeight<.81)reason='Balance lost'
        else if(single?(!sim.balancedOnLeft||data.xpos[feet[0]*3+1]-data.xpos[feet[1]*3+1]<.025):!sim.feetLoaded)reason='Support lost'
        else if(frames>=750)reason='15 s reached'
      }
      const frame=sim.snapshot()
      frame.equilibrium={dx,dz,peak,reason,seconds:frames/50,pushing}
      return frame
    }
  }
}

export function paintEquilibrium({dx,dz,seconds,peak,reason,pushing},analysis,angles,paused){
  const el=id=>document.getElementById('eq'+id)
  const set=(id,v)=>el(id).textContent=v
  const load=side=>Math.round(analysis.sites.reduce((v,s)=>v+(s.name.endsWith(side)?s.normal:0),0))
  const mm=v=>(1000*v).toFixed(2)+' mm'
  const radius=peak>.01?70:peak>.003?10:3
  set('Scale','±'+radius+' mm')
  el('Dot').setAttribute('cx',85+40000*dx/radius)
  el('Dot').setAttribute('cy',44-40000*dz/radius)
  set('Time',seconds.toFixed(2)+' / 15 s')
  set('Status',reason||(paused?'Paused':pushing?'Pushing':'Holding'))
  set('Drift',mm(Math.hypot(dx,dz)))
  set('Peak',mm(peak))
  set('Load',load('_l')+' / '+load('_r')+' N')
  set('Toe',Math.round(analysis.sites.reduce((v,s)=>v+(s.loads.hallux_l||0),0))+' N')
  set('Arch',angles.arch_l.extension.toFixed(2)+'°')
  set('Play',reason?'Replay':paused?'Play':'Pause')
  el('Push').disabled=!!(pushing||reason)
}

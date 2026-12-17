import {singleSupportBody} from './rollout.js'
import {stance} from '../src/stance.js'
import original from '../src/stance.json' with {type:'json'}
import ankle from './hold-seed.json' with {type:'json'}
export const seed=[...ankle,0,0,0,0,0,0,0,0,0,0]
export const scales=[.35,.35,.4,.35,.3,600,200,650,210,14,16,5,14,4,12,6,0,20,20,6,15,5,10,8,0,500,180,200,75,220,90,120,40,120,50]
export function holdLab(){
  const sim=singleSupportBody(5.4),env=sim.directEnvironment()
  const {data:d,head,feet,muscles}=env
  const pose=d.qpos.slice(),center=sim.center
  const at=i=>d.xpos.slice(3*i,3*i+3)
  const foot=at(feet[1])
  const gravity=d.qfrc_bias.slice()
  // Initial static moment estimate from an upward reaction beneath the COM.
  // Never apply that force to the body. The ground provides actual support.
  for(let j=65;j<72;j++){
    const i=3*(j-5)
    gravity[j]-=70*9.81*(d.xaxis[i+2]*(center.x-d.xanchor[i])-d.xaxis[i]*(center.z-d.xanchor[i+2]))
  }
  const net={resolveSupport:true,units:structuredClone(original.units),outputs:original.outputs}
  const p=stance(sim,net,env)
  function fit(w){
    for(let i=0;i<net.units.length;i++){
      const u=net.units[i],q=original.units[i][1]*w[i<51?0:i<59?1:2]
      // Share lateral and sagittal gains over the five lumbar axes.
      // Velocity inputs allow correction before position error accumulates.
      const lateral=i===60?25:i===52?33:i<15&&i%3===1?27:-1
      const sagittal=i===59?29:i<15&&i%3===0?31:-1
      const x=i===65?w[7]:lateral>=0?w[lateral]:0
      const z=i===64?w[5]:sagittal>=0?w[sagittal]:0
      u[0]=gravity[i+6]*w[i<59?3:4]-q*pose[i+7]-x*(lateral>=0?center.x-.007:center.x)-z*(sagittal>=0?center.z-.013:center.z)+(i>=51?w[i-42]:0)
      u[1]=q;u[2]=x;u[3]=z;u[4]=i===65?w[8]:lateral>=0?w[lateral+1]:0
      u[5]=i===64?w[6]:sagittal>=0?w[sagittal+1]:0
    }
    return net
  }
  function trial(w,seconds,pushes=[]){
    fit(w)
    p.reset()
    let held=0,effort=0,loss=0,tail=0,peak=0,drift=0,clearance=1,off=0
    for(let i=0;i<seconds*50;i++){
      for(const [tick,x,z] of pushes)if(tick===i)p.push(x,z,.12)
      for(let j=0;j<6;j++)p.step()
      const c=sim.center,r=at(feet[0]),l=at(feet[1]),speed=p.speed
      const err=Math.hypot(c.x-center.x,c.z-center.z)
      const gap=r[1]-l[1]
      const slip=Math.hypot(l[0]-foot[0],l[2]-foot[2])
      if(!Number.isFinite(err+speed))throw Error('Nonfinite rollout')
      if(i>=4){
        if(!sim.balancedOnLeft)off++
        clearance=Math.min(clearance,gap)
        drift=Math.max(drift,slip)
      }
      if(off||gap<.025||d.xpos[3*head+1]<1.44||sim.hipHeight<.81||err>.13||slip>.06)break
      peak=Math.max(peak,err)
      if(i>=seconds*50-50)tail=Math.max(tail,speed)
      let cost=0
      for(const m of muscles)cost+=m.value**2
      effort+=cost/50
      loss+=Math.min(.9,err*4+speed*.65+Math.abs(gap-.055)*1.5+slip*4)
      held++
    }
    const pass=held===seconds*50&&tail<.02&&peak<.06&&drift<.035&&clearance>.03
    const score=held-loss+(pass?100:0)-Math.min(10,tail*20)-(pass?.04*effort:0)
    return {pass,held:held/50,peak,tail,clearance,drift,effort,score,off}
  }
  return {trial,fit,dispose:()=>sim.dispose()}
}

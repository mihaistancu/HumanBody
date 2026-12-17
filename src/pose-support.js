import {Quaternion,Vector3} from 'three'

// Find a near-horizontal supporting plane for the physical contact hulls.
// Soft minimum spreads load over nearly coplanar vertices. Its slope
// gradient is the horizontal offset from COM to the weighted support.
export function prepareSupport(sim,e,kneeling=false,tiltLimit=.08){
  const q=e.data.qpos.slice(),drive=e.actions.slice()
  for(const side of ['l','r']){
    const toe=e.axes.findIndex(a=>a.id==='toes_'+side)
    const big=e.axes.findIndex(a=>a.id==='hallux_'+side)
    if(big>=0&&toe>=0){
      const [lo,hi]=e.axes[big].range
      q[big+7]=Math.max(lo*Math.PI/180,Math.min(hi*Math.PI/180,q[toe+7]))
    }
  }
  e.initializeRest({pose:q,drive})
  // For hands-and-knees starts, clear the toes so the shins can
  // actually meet the floor. Bound adjustments to the initial condition.
  if(kneeling){
    const base=q.slice()
    for(let i=0;i<10;i++){
      const points=e.floorSamples()
      for(const side of ['l','r']){
        const knee=points.find(p=>p.id==='shin_'+side)
        const foot=points.find(p=>/^(foot|hallux|toes|arch)_/.test(p.id)&&p.id.endsWith(side))
        const hand=points.find(p=>/^(hand|thumb|index|middle|ring|little)_/.test(p.id)&&p.id.endsWith(side))
        const slope=(hand.at.y-knee.at.y)/(hand.at.z-knee.at.z)
        const gap=knee.at.y+slope*(foot.at.z-knee.at.z)-foot.at.y
        if(gap<.003)continue
        for(const [id,axis,sign] of [['foot','dorsiflexion',-1],['shin','flexion',1]]){
          const j=e.axes.findIndex(a=>a.id===id+'_'+side&&a.axis===axis)
          const limit=e.axes[j].range[sign>0?1:0]*Math.PI/180
          q[j+7]+=sign*Math.min(Math.abs(limit-q[j+7]),Math.min(gap+.004,.025)*(sign>0?1:3))
          if(sign>0)q[j+7]=Math.min(base[j+7]+.18,q[j+7])
        }
      }
      e.initializeRest({pose:q,drive})
    }
  }
  const c=sim.center,all=e.floorSamples(),sites=all.filter(p=>p.at.y<all[0].at.y+.22)
  let a=0,b=0
  for(const softness of [.012,.003,.0006]){
    for(let i=0;i<24;i++){
      let total=0,x=0,z=0,xx=0,xz=0,zz=0,min=Infinity
      for(const s of sites){
        const p=s.at
        s.height=p.y+a*(p.x-c.x)+b*(p.z-c.z)
        min=Math.min(min,s.height)
      }
      for(const s of sites){
        const w=s.weight=Math.exp((min-s.height)/softness)
        const u=s.at.x-c.x,v=s.at.z-c.z
        total+=w;x+=w*u;z+=w*v;xx+=w*u*u;xz+=w*u*v;zz+=w*v*v
      }
      x/=total;z/=total
      for(const s of sites)s.weight/=total
      const reg=.2
      xx=xx/total-x*x+reg*softness
      zz=zz/total-z*z+reg*softness
      xz=xz/total-x*z
      x-=reg*a;z-=reg*b
      const scale=softness/(xx*zz-xz*xz)
      const da=(zz*x-xz*z)*scale,db=(xx*z-xz*x)*scale
      const step=Math.min(1,softness*2/(Math.hypot(da,db)||1))
      if(i===23||Math.hypot(da,db)<1e-10)break
      a+=step*da;b+=step*db
      const cap=Math.max(1,Math.hypot(a,b)/tiltLimit)
      a/=cap;b/=cap
    }
  }
  const rotation=new Quaternion().setFromUnitVectors(new Vector3(a,1,b).normalize(),new Vector3(0,1,0))
  const root=new Vector3().fromArray(q)
  const attitude=rotation.clone().multiply(new Quaternion(q[4],q[5],q[6],q[3]))
  q.set([attitude.w,attitude.x,attitude.y,attitude.z],3)
  for(const s of all)s.at.sub(root).applyQuaternion(rotation).add(root)
  q[1]-=Math.min(...all.map(s=>s.at.y))+.00005
  e.initializeRest({pose:q,drive})
  return {pose:q,drive,sites:sites.filter(s=>s.weight>1e-8)}
}

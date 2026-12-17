import {markerError} from '../src/pose-hold.js'
import {prepareSupport} from '../src/pose-support.js'
import {solve} from './static-fit.js'
export function warriorStart(sim,{align=0,share=.55,cost=20,fit=false,armPenalty=12,neckShift=0,stride=false,heel=0,tilt=.08,offset=0,depth=.0004}={}){
 const e=sim.directEnvironment(),{axes,data:d}=e
 const error=markerError(e)
 const {pose,drive}=prepareSupport(sim,e,false,tilt)
 if(neckShift)for(const [i,a] of axes.entries())if(a.name==='neck_02_flexion')pose[i+7]+=neckShift*Math.PI/180
 const initial=pose.slice()
 const sides=['r','l']
 const sample=()=>{
   e.initializeRest({pose,drive})
   const points=e.floorSamples()
   return sides.map(side=>['foot','arch','hallux','toes'].map(id=>points.find(p=>p.id===id+'_'+side)))
 }
 if(align){
   // Find a stance close to the target, with both heels and forefeet
   // near the support plane and the pelvis over the resultant load.
   const vars=[1,...axes.flatMap(({id},i)=>/^(thigh|shin|foot)_/.test(id)?[i+7]:[])]
   const radius=i=>stride&&/^(foot_|shin_.*rotation|thigh_.*rotation)/.test(axes[i-7].name)?.48:align
   const anchors=sides.flatMap(side=>['shin','foot'].map(id=>e.byId[id+'_'+side]*3))
   const origin=d.xpos.slice()
   const bounds=vars.map(i=>i===1?[pose[1]-.06,pose[1]+.06]:axes[i-7].range.map((v,j)=>j?Math.min(v*Math.PI/180,pose[i]+radius(i)):Math.max(v*Math.PI/180,pose[i]-radius(i))))
   const loss=()=>{
     const [a,b]=sample(),c=sim.center
     const z=p=>p[0].at.z*.6+p[1].at.z*.4
     if(stride){
       const center=(p,k)=>p[0].at[k]*.60+p[1].at[k]*.4
       const moment=k=>center(a,k)*(1-share)+center(b,k)*share-c[k]
       return [...a,...b].map((p,i)=>(p.at.y+depth+(i%4===0?heel:0))*(i%4<2?1:.4))
         .concat(.15*moment('x'),.15*(moment('z')-offset),anchors.flatMap(i=>[0,1,2].map(k=>.08*(d.xpos[i+k]-origin[i+k]))))
     }
     return [...a,...b].map((p,i)=>(p.at.y+depth)*(i%4<2?1:.25)).concat(.25*(z(a)*(1-share)+z(b)*share-c.z-offset))
   }
   for(let it=0;it<10;it++){
     const v=loss(),delta=vars.map(()=>0)
     const J=vars.map(i=>{
       const prev=pose[i]
       pose[i]+=1e-5
       const f=loss()
       pose[i]=prev
       return f.map((x,j)=>(x-v[j])*1e5)
     })
     for(let pass=0;pass<70;pass++)for(let k=0;k<vars.length;k++){
       const i=vars[k],w=i===1?.001:stride?.000005:.00008
       let num=(initial[i]-pose[i]-delta[k])*w,den=w
       J[k].forEach((a,j)=>{num-=a*v[j];den+=a*a})
       const [lo,hi]=bounds[k]
       const step=Math.max(lo-pose[i]-delta[k],Math.min(hi-pose[i]-delta[k],num/den))
       delta[k]+=step
       J[k].forEach((a,j)=>v[j]+=step*a)
     }
     vars.forEach((i,k)=>pose[i]+=.85*delta[k])
   }
   sample()
   pose[1]-=e.floorSamples()[0].at.y+depth
 }
 const feet=sample()
 const sites=feet.flatMap((points,k)=>{
   const w=points.map(p=>Math.exp(-p.at.y/.003)),sum=w.reduce((x,y)=>x+y)
   return points.map((p,i)=>({...p,weight:(k?share:1-share)*w[i]/sum}))
 })
 const goal=e.supportTorque(sites)
 const {actuator_moment:m,moment_colind:col,moment_rowadr:addr,moment_rownnz:count}=d
 for(let i=0;i<drive.length;i++)for(let k=addr[i];k<addr[i]+count[i];k++)goal[col[k]]-=m[k]*e.muscles[i].passive
 for(let it=0;it<120;it++)for(let i=0;i<drive.length;i++){
   let dot=-cost*drive[i],norm=cost
   const gain=e.muscles[i].gain
   for(let k=addr[i];k<addr[i]+count[i];k++){
     const a=m[k]*gain
     dot+=goal[col[k]]*a
     norm+=a*a
   }
   const change=Math.min(1-drive[i],Math.max(-drive[i],dot/norm))
   drive[i]+=change
   for(let k=addr[i];k<addr[i]+count[i];k++)goal[col[k]]-=m[k]*gain*change
 }
 e.initializeRest({pose,drive})
 const rest=fit?solve(e,{search:true,precision:true,armPenalty}):{pose:[...pose],drive:[...drive]}
 e.initializeRest(rest)
 const {max,rms}=error()
 const floor=e.floorSamples()[0].at.y
 return {rest,max,rms,floor}
}

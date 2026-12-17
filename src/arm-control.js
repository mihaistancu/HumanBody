// Free arms only. Re-estimate gravity and passive tension at each sample.
// Use actual leverage, force-length and force-velocity gain. Only the
// bounded excitation is sent to the simulator.
export function armControl(e,{kp=30,kd=2,cost=1,passes=32,reach=0}={}){
 const {data:d,axes,muscles,actions}=e
 const target=d.qpos.slice(),base=actions.slice(),drive=base.slice()
 const residual=new Float64Array(d.qvel.length)
 const arm=axes.flatMap(({id},i)=>/^(upper_arm|scapula|forearm|radius|hand)_/.test(id)?[i+6]:[])
 const hands=arm.map(j=>{
   const side=axes[j-6].id.slice(-1),h=e.byId['hand_'+side]*3
   return {j,h,anchor:3*(j-5),start:d.xpos.slice(h,h+3)}
 })
 const paths=[]
 for(let i=0;i<muscles.length;i++){
   const indices=[]
   for(let k=d.moment_rowadr[i];k<d.moment_rowadr[i]+d.moment_rownnz[i];k++){
     const j=d.moment_colind[k]
     if(arm.includes(j))indices.push([j,k])
   }
   if(indices.length)paths.push({i,indices})
 }
 return ()=>{
   const m=d.actuator_moment
   for(const j of arm)residual[j]=d.qfrc_bias[j]+kp*(target[j+1]-d.qpos[j+1])-kd*d.qvel[j]
   // Jacobian transpose maps the wrist position error into a desired
   // joint moment. No external force is applied to the hand.
   if(reach)for(const {j,h,anchor:a,start} of hands){
     const x=d.xpos,r=d.xanchor,u=d.xaxis
     const dx=x[h]-r[a],dy=x[h+1]-r[a+1],dz=x[h+2]-r[a+2]
     residual[j]+=reach*((start[0]-x[h])*(u[a+1]*dz-u[a+2]*dy)
       +(start[1]-x[h+1])*(u[a+2]*dx-u[a]*dz)
       +(start[2]-x[h+2])*(u[a]*dy-u[a+1]*dx))
   }
   for(const {i,indices} of paths){
     const f=muscles[i].passive+drive[i]*muscles[i].gain
     for(const [j,k] of indices)residual[j]-=f*m[k]
   }
   for(let step=0;step<passes;step++)for(const {i,indices} of paths){
     const gain=muscles[i].gain
     let dot=cost*(base[i]-drive[i]),norm=cost
     for(const [j,k] of indices){
       const a=m[k]*gain
       dot+=a*residual[j]
       norm+=a*a
     }
     const change=Math.max(-drive[i],Math.min(1-drive[i],dot/norm))
     drive[i]+=change
     for(const [j,k] of indices)residual[j]-=change*m[k]*gain
   }
   for(const {i} of paths)actions[i]=drive[i]
 }
}

// Positive torque here increases shoulder flexion. The chest value
// is a component of total muscle torque, not an additional force.
export function shoulderReadout({data:d,axes,byId,muscles}){
 const axis=(side,axis)=>axes.findIndex(a=>a.id==='upper_arm_'+side&&a.axis===axis)+6
 const flex=axis('r','flexion')
 const rotation=['l','r'].map(side=>axis(side,'rotation')+1)
 const initial=d.qpos.slice()
 const chest=muscles.flatMap((m,i)=>/^pectoralis_major_.*_r$/.test(m.ids[0])?[i]:[])
 return ()=>{
   let passive=0
   for(const i of chest){
     const a=d.moment_rowadr[i]
     for(let k=a;k<a+d.moment_rownnz[i];k++){
       if(d.moment_colind[k]===flex)passive+=d.actuator_moment[k]*muscles[i].passive
     }
   }
   const z=id=>d.xpos[byId[id]*3+2]
   return {passive,muscle:d.qfrc_actuator[flex],bias:-d.qfrc_bias[flex],
     offset:z('hand_r')-z('upper_arm_r'),
     rotation:rotation.map(j=>(d.qpos[j]-initial[j])*180/Math.PI)}
 }
}

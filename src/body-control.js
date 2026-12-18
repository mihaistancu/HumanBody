// Joint feedback includes the stance policy's horizontal COM corrections.
// Estimate the load each joint must carry from the previous physics step.
// qfrc_constraint includes friction, normal reactions and joint limits.
// Leave viscous damping in the plant. No force is applied to the root.
export function musclePairs(muscles){
 const ids=muscles.map(m=>m.ids[0])
 return ids.flatMap((id,i)=>{
   const j=ids.indexOf(id.replace(/_r$/,'_l'))
   return j>=0&&j!==i?[[i,j]]:[]
 })
}
export function balanceDrive(values,pairs,strength){
 for(const [r,l] of pairs){
   const shift=(values[l]-values[r])*.5*strength
   values[r]+=shift
   values[l]-=shift
 }
}
export function bodyControl(e,{load=1,cost=12,passes=16,reach=300,filter=.23,feedback=1,axisGain={},axisWeight={},lumbarWeight=0,dampingGain=0,pair=0,pressure=0,footShare=null,verticalShare=0,point=0,overhead=0,armWeight=1,handWeight=1,neckWeight=1,gaze=0}={}){
 const {data:d,actions,muscles,axes,byId}=e
 const base=actions.slice(),drive=base.slice(),target=d.qpos.slice()
 const pairs=musclePairs(muscles)
 const residual=new Float64Array(d.qvel.length),reaction=residual.slice()
 const {actuator_moment:m,moment_colind:col,moment_rowadr:addr,moment_rownnz:count}=d
 const hands=axes.flatMap(({id},i)=>{
   if(!/^(upper_arm|scapula|forearm|radius)_/.test(id))return []
   const h=byId['hand_'+id.at(-1)]*3
   return [{j:i+6,h,a:3*(i+1),start:d.xpos.slice(h,h+3)}]
 })
 // The stance policy includes a static support estimate on unfit
 // poses. The base excitation already includes that estimate.
 const offset=residual.slice()
 const gainByAxis=axes.map(a=>axisGain[a.name]??axisGain[a.id.split('_')[0]]??1)
 const weight=residual.slice().fill(1)
 axes.forEach(({id},i)=>{
   if(/^(hand|radius|index|middle|ring|little)_/.test(id))weight[i+6]=handWeight
   if(/^(upper_arm|forearm|scapula)_/.test(id))weight[i+6]=armWeight
 })
 const wrists=axes.flatMap(({id},i)=>id.startsWith('hand_')?
   [{j:i+6,k:3*(i+1),w:byId[id]*3,f:byId['middle_03_'+id.at(-1)]*3,sign:id.endsWith('_l')?1:-1}]:[])
 const head=byId.head*9,initial=d.xmat.slice(head,head+9)
 const neck=axes.flatMap(({id},i)=>id.startsWith('neck')?[i+6]:[])
 for(const j of neck)weight[j]=neckWeight
 // Prioritize recruitment on axes where competing muscle demands
 // leave a persistent moment error. Never apply the request directly.
 for(const [i,a] of axes.entries()){
   const w=axisWeight[a.name]
   if(Number.isFinite(w)&&w>0)weight[i+6]=w
 }
 // Penalize opposing errors at adjacent lumbar hinges. A multi-joint
 // muscle's contribution is the difference of its two moment arms.
 const lower=axes.findIndex(a=>a.name==='spine_01_flexion')+6
 const upper=axes.findIndex(a=>a.name==='spine_02_flexion')+6
 const couple=lumbarWeight>0&&lower>=6&&upper>=6
 const moment=residual.slice()
 let first=true,imbalance=0,shift=0
 return request=>{
   moment.fill(0)
   for(let i=0;i<drive.length;i++){
     const muscle=muscles[i]
     const f=muscle.passive+base[i]*muscle.gain
     for(let k=addr[i];k<addr[i]+count[i];k++)moment[col[k]]+=m[k]*f
   }
   // Estimate the joint moments needed if only the normal component
   // of the current ground load were available. Blending that estimate
   // reduces dependence on shear at the palms and feet.
   const sites=verticalShare?e.contacts(true):[]
   const vertical=sites.length?e.supportTorque(sites.map(s=>({...s,body:byId[s.joint]}))):null
   for(let j=6;j<residual.length;j++){
     const {id,kd}=axes[j-6]
     const damping=id.startsWith('toes_')?.62*kd:kd
     const spring=d.qfrc_passive[j]+damping*d.qvel[j]
     const balance=d.qfrc_bias[j]-spring
     if(first)reaction[j]=balance-moment[j]
     const contact=vertical?d.qfrc_constraint[j]*(1-verticalShare)+verticalShare*(d.qfrc_bias[j]-d.qfrc_passive[j]-vertical[j]):d.qfrc_constraint[j]
     reaction[j]+=filter*(contact-reaction[j])
     if(first)offset[j]=request[j]
     residual[j]=feedback*gainByAxis[j-6]*(request[j]-offset[j])-dampingGain*damping*d.qvel[j]+load*(balance-reaction[j]-moment[j])
   }
   // Correct slow load transfer using the measured ground reaction lever
   // arms. Both feet must be loaded. Only muscle excitation changes.
   if(footShare){
     const sites=e.contacts()
     const [right,left]=['foot_r','foot_l'].map(id=>sites.find(s=>s.name===id))
     if(right?.normal>10&&left?.normal>10){
       const error=footShare.right*(left.normal+right.normal)-right.normal
       shift+=.04*(Math.max(-20,Math.min(20,error))-shift)
       for(let j=6;j<residual.length;j++){
         const id=axes[j-6].id
         if(!/^(thigh|shin|foot)_/.test(id))continue
         const side=id.endsWith('_r')?1:-1,k=(j-5)*3
         const at=side===1?right.at:left.at
         const lever=d.xaxis[k+2]*(at.x-d.xanchor[k])-d.xaxis[k]*(at.z-d.xanchor[k+2])
         residual[j]-=footShare.gain*shift*side*lever
       }
     }else shift=0
   }
   // Free overhead arms carry their own gravity load. Track the arm angles
   // directly, retaining the shared recruitment solve for shoulder and trunk.
   if(overhead)for(const {j} of hands){
     residual[j]=d.qfrc_bias[j]-moment[j]+overhead*(target[j+1]-d.qpos[j+1])-2*d.qvel[j]
   }
   // Cross the wrist-to-finger vector with the intended lateral direction.
   // Project onto the wrist axes and ask the same muscle solver to correct it.
   if(point)for(const {j,k,w,f,sign} of wrists){
     const x=d.xpos,y=x[f+1]-x[w+1],z=x[f+2]-x[w+2]
     residual[j]+=point*sign*(z*d.xaxis[k+1]-y*d.xaxis[k+2])/Math.hypot(x[f]-x[w],y,z)
   }
   if(gaze){
     // Orientation error from the three local head axes in world space.
     // Convert it into joint requests before bounded muscle recruitment.
     let x=0,y=0,z=0
     for(let k=0;k<3;k++){
       const a=d.xmat[head+k],b=d.xmat[head+k+3],c=d.xmat[head+k+6]
       x+=b*initial[k+6]-c*initial[k+3]
       y+=c*initial[k]-a*initial[k+6]
       z+=a*initial[k+3]-b*initial[k]
     }
     for(const j of neck){
       const k=(j-5)*3
       residual[j]+=gaze*.5*(x*d.xaxis[k]+y*d.xaxis[k+1]+z*d.xaxis[k+2])
     }
   }
   first=false
   if(pressure){
     const sites=e.contacts()
     const load=side=>sites.find(s=>s.name==='palm_'+side)?.normal||0
     imbalance+=.12*((load('l')-load('r'))*.5-imbalance)
   }
   for(const {j,h,a,start} of hands){
     const x=d.xpos,r=d.xanchor,u=d.xaxis
     const dx=x[h]-r[a],dy=x[h+1]-r[a+1],dz=x[h+2]-r[a+2]
     // Request a downward pull on the lighter hand. The environment
     // receives only bounded muscle excitation, never an imposed load.
     if(pressure)residual[j]+=(h===byId.hand_r*3?-1:1)*pressure*imbalance*(u[a+2]*dx-u[a]*dz)
     residual[j]+=reach*((start[0]-x[h])*(u[a+1]*dz-u[a+2]*dy)
       +(start[1]-x[h+1])*(u[a+2]*dx-u[a]*dz)
       +(start[2]-x[h+2])*(u[a]*dy-u[a+1]*dx))
   }
   // Solve all axes jointly, warm-starting with the preceding excitation.
   for(let i=0;i<drive.length;i++){
     const delta=(drive[i]-base[i])*muscles[i].gain
     for(let k=addr[i];k<addr[i]+count[i];k++)residual[col[k]]-=m[k]*delta
   }
   for(let pass=0;pass<passes;pass++)for(let i=0;i<drive.length;i++){
     const gain=muscles[i].gain
     let dot=cost*(base[i]-drive[i]),norm=cost,difference=0
     for(let k=addr[i];k<addr[i]+count[i];k++){
       const a=m[k]*gain
       dot+=a*residual[col[k]]*weight[col[k]]
       norm+=a*a*weight[col[k]]
       if(couple){
         if(col[k]===lower)difference+=a
         if(col[k]===upper)difference-=a
       }
     }
     if(difference){
       dot+=lumbarWeight*difference*(residual[lower]-residual[upper])
       norm+=lumbarWeight*difference*difference
     }
     const change=Math.max(-drive[i],Math.min(1-drive[i],dot/norm))
     drive[i]+=change
     for(let k=addr[i];k<addr[i]+count[i];k++)residual[col[k]]-=change*m[k]*gain
   }
   if(pair)balanceDrive(drive,pairs,pair)
   actions.set(drive)
 }
}

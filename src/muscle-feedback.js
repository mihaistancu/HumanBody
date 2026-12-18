// State displacement in the local quaternion chart around this specific hold.
export function stateError(e,rest,{indices,omit}){
 const {data:d,muscles}=e,n=d.qvel.length,x=new Float64Array(2*n+indices.length)
 const sign=d.qpos[omit]*rest.pose[omit]<0?-1:1
 for(let i=0;i<n;i++){
   const k=i+(i>=omit?1:0)
   x[i]=(k>=3&&k<7?sign:1)*d.qpos[k]-rest.pose[k]
   x[n+i]=d.qvel[i]
 }
 indices.forEach((j,i)=>x[2*n+i]=muscles[j].value-rest.drive[j])
 return x
}
// Scale rising commands so the two activation time constants give the
// same response at the next sensor sample. Falling commands pass through.
export function exciteTo(current,target){
 const ratio=target>current?(1-Math.exp(-.02/.075))/(1-Math.exp(-.02/.036)):1
 return Math.min(1,Math.max(0,current+(target-current)*ratio))
}
export function muscleFeedback(e,rest,law){
 const {indices,gain}=law
 return ()=>{
   const x=stateError(e,rest,law)
   e.actions.set(rest.drive)
   indices.forEach((j,i)=>{
     let target=rest.drive[j]
     const row=gain[i]
     for(let k=0;k<x.length;k++)target-=row[k]*x[k]
     e.actions[j]=exciteTo(e.muscles[j].value,target)
   })
 }
}

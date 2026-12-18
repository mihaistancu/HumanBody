import {check,guard,save} from './pose-observe.js'
import {linearize,regulator} from './local-regulator.js'
import seed from './handstand-seed.json' with {type:'json'}
import {trainingBody} from './rollout.js'
import {markerError} from '../src/pose-hold.js'
import {boundedStep} from './bounded-step.js'
import {balanceDrive,musclePairs} from '../src/body-control.js'
const name='Handstand'
check()
const t=performance.now()
const control={bilateral:true,fingerPaths:true}
const sim=trainingBody(name,{pad:.001,...control}),e=sim.directEnvironment(),{data:d,axes,muscles}=e,error=markerError(e)
const orig=d.qpos.slice(),rad=Math.PI/180
const names=['x','y','z','pitch','yaw','roll',...axes.map(a=>a.name)]
// Symmetric fitting seed taken one second into a previous muscle-only trial.
let {pose:q,drive:u}=structuredClone(seed)
q[0]=q[5]=q[6]=0
let pitch=2*Math.atan2(q[4],q[3])
const params=[{id:'pitch',get:()=>pitch,set:v=>{pitch=v;q[3]=Math.cos(v/2);q[4]=Math.sin(v/2)},lo:Math.PI-.09,hi:Math.PI+.09,cost:120}]
params[0].set(pitch)
for(const [i,a] of axes.entries()){
 if(a.id.endsWith('_l'))continue
 const j=axes.findIndex(b=>b.name===a.name.replace('_r_','_l_'))
 if(i===j&&a.axis!=='flexion'){q[7+i]=0;continue}
 q[7+i]=q[7+j]=(q[7+i]+q[7+j])*.5
 const spine=/neck|spine/.test(a.id),digits=/_01_[rl]/.test(a.id)
 if(digits&& !a.id.startsWith('thumb'))q[7+i]=q[7+j]=-.09
 const r=rad*(spine?5:digits?15:18)
 params.push({id:a.name,get:()=>q[7+i],set:v=>{q[7+i]=q[7+j]=v},lo:Math.max(orig[7+i]-r,(a.range[0]+.5)*rad),hi:Math.min(orig[7+i]+r,(a.range[1]-.5)*rad),cost:spine?220:/thigh|shin/.test(a.id)?90:30})
}
u=u.map(x=>Math.min(x,.9))
const pairs=musclePairs(muscles)
balanceDrive(u,pairs,1)
const groups=muscles.flatMap((m,i)=>pairs.some(a=>a[1]===i)?[]:[pairs.find(a=>a[0]===i)||[i]])
const rows=names.flatMap((s,i)=>i===3||i>=6&&!/_l_/.test(s)&&(!/^(neck|spine)/.test(s)||s.endsWith('flexion'))?[i]:[])
e.initializeRest({pose:q,drive:u})
// Track the support vertex in its own local frame through the fitting
// iterations. Penalize crossing onto a different contact patch.
const samples=e.floorSamples().filter(p=>p.id.endsWith('_r')&&p.at.y<.05)
const local=samples.map(({at,body:b,id})=>{
 const x=d.xpos,r=d.xmat,i=3*b,j=9*b
 const offset=[0,1,2].map(k=>(at.x-x[i])*r[j+k]+(at.y-x[i+1])*r[j+k+3]+(at.z-x[i+2])*r[j+k+6])
 return {id,b,offset,at:()=>{
  return [0,1,2].map(k=>x[i+k]+r[j+k*3]*offset[0]+r[j+k*3+1]*offset[1]+r[j+k*3+2]*offset[2])
 }}
})
const support=local.find(v=>v.id==='hand_r')
const others=local.filter(v=>v!==support)
function evaluate(jac=false){
 d.qpos.set(q)
 e.inverseAtRest()
 const [cx,cy,cz]=support.at()
 // Compression of the reference ground model under half of 70 kg.
 // The unmodified contact solver determines the actual reactions in replay.
 d.qpos[1]-=cy+.001540375
 q[1]=d.qpos[1]
 const {bounds:[lo,hi]}=e.inverseAtRest()
 const r=e.supportTorque([{body:support.b,at:{x:cx,z:cz},weight:.5},{body:e.byId.hand_l,at:{x:-cx,z:cz},weight:.5}])
 // pitch moment on both arms of support
 r[3]=d.qfrc_bias[3]+686.7*(cz-q[2])
 const {actuator_moment:m,moment_colind:col,moment_rowadr:start,moment_rownnz:count}=d
 const cols=[]
 const f=error()
 const penalty=[Math.max(f.max-.091,0)*1000,Math.max(f.rms-.044,0)*2000,Math.min(...others.map(v=>v.at()[1]-.00015),0)*4000]
 for(const group of groups){
   const vec=jac?new Float64Array(r.length):null
   for(const i of group){
    const gain=hi[i]-lo[i],force=lo[i]+gain*u[i]
    for(let k=start[i];k<start[i]+count[i];k++){
     r[col[k]]-=m[k]*force
     if(jac)vec[col[k]]-=m[k]*gain
    }
   }
   if(jac)cols.push(Float64Array.from([...rows.map(j=>vec[j]),...penalty.map(()=>0)]))
 }
 return {r:Float64Array.from([...rows.map(j=>r[j]),...penalty]),cols}
}


const norm=a=>Math.hypot(...a)
const print=(n,r)=>console.log(n,norm(r).toFixed(6),d.ncon,Object.entries([...r]).sort((a,b)=>Math.abs(b[1])-Math.abs(a[1])).slice(0,4).map(([i,v])=>(names[rows[i]]??'posture or contact')+':'+v.toFixed(4)).join(' '))
function floor(){
 e.initializeRest({pose:q,drive:u})
 q[1]-=e.floorSamples().find(p=>p.id==='hand_r').at.y+.00154
}
floor()
// Jointly vary alignment and bounded recruitment. Use moment arms for
// muscle derivatives and finite differences for pose derivatives.
for(let n=0;n<35;n++){
 check()
 const {r,cols}=evaluate(true)
 if(n%10===0)print(n,r)
 if(norm(r)<1e-7)break
 const init=params.map(p=>p.get())
 const J=params.map(({get,set},k)=>{
  const old=get(),h=1e-6
  set(old+h)
  const a=evaluate().r
  set(old)
  return a.map((v,i)=>(v-r[i])/h)
 })
 let ok=false
 for(const factor of [Math.max(.00005,Math.pow(.55,n)),.1,1,10]){
  const columns=params.map(({get,lo,hi,cost},k)=>({v:J[k],lo:lo-get(),hi:hi-get(),cost:factor*cost}))
  for(const [k,[i]] of groups.entries())columns.push({v:cols[k],lo:-u[i],hi:.9-u[i],cost:factor*1.5})
  const dx=boundedStep(r,columns)
  const old=u.slice()
  for(let s=1;s>1e-6;s*=.5){
    params.forEach((p,k)=>p.set(init[k]+s*dx[k]))
    groups.forEach((g,k)=>g.forEach(i=>u[i]=old[i]+s*dx[params.length+k]))
    const next=evaluate().r
    if(norm(next)<norm(r)){ok=true;break}
  }
  if(ok)break
  params.forEach((p,k)=>p.set(init[k]))
  u=old
 }
 if(!ok)break
}
print('end',evaluate().r)
const rest={pose:q,drive:u,fitLengths:true}
e.initializeRest(rest)
if(d.ncon!==2||error().max>=.1||error().rms>=.05||Math.hypot(...d.qacc)>.1)
 throw Error('Static seed needs contact and pose review')
const restCPU=async start=>{await guard.rest(start);check()}
await restCPU(t)
const {A,B,indices,omit}=await linearize(e,rest,restCPU,.003,5)
const n=d.qvel.length
// Balance root position/orientation, joint errors, velocity, activation
// and changes in excitation over the predicted motion.
const Q=A.map((_,j)=>j<3?10:j<6?8:j<n?1:j<2*n?.0025:.0001)
const gain=await regulator(A,B,Q,indices.map(()=>.1),restCPU)
control.linear={indices,omit,gain}
sim.dispose()
save('handstand-candidate.json',{control,rest})
console.log('Candidate saved for independent unassisted replay.')

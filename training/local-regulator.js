import {stateError,exciteTo} from '../src/muscle-feedback.js'

const matrix=(n,m=n)=>Array.from({length:n},()=>new Float64Array(m))
const transpose=a=>Array.from(a[0],(_,i)=>Float64Array.from(a,row=>row[i]))
const add=(a,b)=>a.map((r,i)=>r.map((v,j)=>v+b[i][j]))
function mul(a,b){
 const c=matrix(a.length,b[0].length)
 for(let i=0;i<a.length;i++){
   const ci=c[i],ai=a[i]
   for(let j=0;j<b.length;j++){
    const bj=b[j],v=ai[j]
    if(v)for(let k=0;k<ci.length;k++)ci[k]+=v*bj[k]
   }
 }
 return c
}
function solve(a,b){
 const n=a.length
 for(let i=0;i<n;i++){
   let p=i
   for(let j=i+1;j<n;j++)if(Math.abs(a[j][i])>Math.abs(a[p][i]))p=j
   for(const t of [a,b]){const tmp=t[p];t[p]=t[i];t[i]=tmp}
   const ai=a[i],bi=b[i]
   if(!Number.isFinite(ai[i])||Math.abs(ai[i])<1e-14)throw Error('Singular feedback fit')
   for(let j=i+1;j<n;j++){
    const aj=a[j],bj=b[j],v=aj[i]/ai[i]
    if(v){
     for(let k=i+1;k<n;k++)aj[k]-=v*ai[k]
     for(let k=0;k<bi.length;k++)bj[k]-=v*bi[k]
    }
   }
 }
 for(let i=n-1;i>=0;i--){
  const bi=b[i]
  for(let j=i+1;j<n;j++){
    const v=a[i][j],bj=b[j]
    for(let k=0;k<bi.length;k++)bi[k]-=v*bj[k]
  }
  for(let k=0;k<bi.length;k++)bi[k]/=a[i][i]
 }
 return b
}
function sym(a){
 for(let i=0;i<a.length;i++)for(let j=0;j<i;j++)a[i][j]=a[j][i]=(a[i][j]+a[j][i])/2
 return a
}
// Discrete Riccati equation via structured doubling. R is diagonal.
export async function regulator(A,B,Q,R,restCPU){
 const br=B.map(r=>r.map((x,j)=>x/R[j]))
 let a=A,g=mul(br,transpose(B)),h=matrix(A.length)
 Q.forEach((v,i)=>h[i][i]=v)
 for(let k=0;k<14;k++){
  const t=performance.now()
  const w=mul(g,h)
  w.forEach((r,i)=>r[i]++)
  const both=solve(w,a.map((r,i)=>{
    const row=new Float64Array(2*r.length)
    row.set(r)
    row.set(g[i],r.length)
    return row
  }))
  const z=both.map(r=>r.subarray(0,a.length)),p=both.map(r=>r.subarray(a.length))
  const at=transpose(a)
  g=sym(add(g,mul(mul(a,p),at)))
  h=sym(add(h,mul(mul(at,h),z)))
  a=mul(a,z)
  await restCPU(t)
  if(a.every(r=>r.every(v=>Math.abs(v)<1e-9)))break
 }
 const bt=mul(transpose(B),h),w=mul(bt,B)
 R.forEach((v,i)=>w[i][i]+=v)
 return solve(w,mul(bt,A)).map(row=>Array.from(row))
}

// Evaluate the actual unassisted six-substep dynamics at perturbed initial
// states. No perturbation or state reset occurs during a scored hold.
// The symmetric derivative is meaningful only on the current contact patch.
export async function linearize(e,rest,restCPU,cut=.0002,scale=1){
 const {data:d,muscles,actions}=e
 const indices=rest.drive.flatMap((v,i)=>v>cut&&v<1-cut?[i]:[])
 let omit=3
 for(let j=4;j<7;j++)if(Math.abs(rest.pose[j])>Math.abs(rest.pose[omit]))omit=j
 const chart={indices,omit},n=d.qvel.length,m=indices.length,N=2*n+m
 const A=matrix(N),B=matrix(N,m)
 function flow(i,step){
  const pose=rest.pose.slice(),drive=rest.drive.slice()
  if(i<n){
    const j=i+(i>=omit?1:0)
    pose[j]+=step
    if(j>=3&&j<7)pose[omit]=Math.sign(pose[omit])*Math.sqrt(1-pose.slice(3,7).reduce((s,x,k)=>s+(k+3===omit?0:x*x),0))
  }else if(i>=2*n&&i<N)drive[indices[i-2*n]]+=step
  e.initializeRest({pose,drive,fitLengths:true})
  if(i>=n&&i<2*n)d.qvel[i-n]+=step
  for(const j of indices)actions[j]=exciteTo(muscles[j].value,rest.drive[j]+(i>=N&&indices[i-N]===j?step:0))
  for(let k=0;k<6;k++)e.advanceMuscles()
  return stateError(e,rest,chart)
 }
 let t=performance.now()
 for(let i=0;i<N+m;i++){
   const h=scale*(i<n?1e-7:1e-5)
   const hi=flow(i,h),lo=flow(i,-h)
   for(let k=0;k<N;k++)if(i<N)A[k][i]=(hi[k]-lo[k])/(2*h)
   else B[k][i-N]=(hi[k]-lo[k])/(2*h)
   if(i%40===39){await restCPU(t);t=performance.now()}
 }
 await restCPU(t)
 e.initializeRest(rest)
 return {A,B,...chart}
}

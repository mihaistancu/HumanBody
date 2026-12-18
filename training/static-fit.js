import assert from 'node:assert/strict'
function evaluate(env,u,columns=false){
  const {required:r,bounds:[low,high]}=env.inverseAtRest()
  const {actuator_moment:m,moment_colind:col,moment_rowadr:start,moment_rownnz:count}=env.data
  const J=[]
  for(let i=0;i<u.length;i++){
    const gain=high[i]-low[i],force=low[i]+gain*u[i]
    if(columns)J.push(new Float64Array(r.length))
    for(let k=start[i];k<start[i]+count[i];k++){
      r[col[k]]-=m[k]*force
      if(columns)J[i][col[k]]-=m[k]*gain
    }
  }
  return {r,J}
}
const norm=v=>Math.hypot(...v)
export function solve(env,{search=false,precision=false,armPenalty=12,clearance={}}={}){
 const {data:d,axes}=env,q=d.qpos
 const u=search?env.actions.slice():new Float64Array(env.actions.length)

 const vars=[1,...axes.map((_,i)=>7+i)]
 const radius=precision ? .16 : .06
 const limits=vars.map(i=>i===1?[q[i]-.01,q[i]+.01]:axes[i-7].range.map((a,j)=>j?Math.min((a-(clearance[axes[i-7].name]??0))*Math.PI/180,q[i]+radius):Math.max((a+(clearance[axes[i-7].name]??0))*Math.PI/180,q[i]-radius)))
 if(search){
   for(const [k,i] of vars.entries()){
     const [lo,hi]=limits[k]
     if(lo>hi)throw Error('Seed outside joint limits')
     q[i]=Math.max(lo,Math.min(hi,q[i]))
   }
 }
 const frozen=new Set()
 for(let iter=0;iter<35;iter++){
   const {r,J}=evaluate(env,u,true)
   if(search&&(norm(r)<1e-6||!precision&&(iter>=8&&norm(r)>2||iter>=16&&norm(r)>.01)))break
   const n=r.length,p=vars.length

   const A=vars.map((i,k)=>{
     if(frozen.has(i)){const col=new Float64Array(n+p);col[n+k]=1;return col}
     const v=q[i],h=1e-7
     q[i]=v+h
     const a=evaluate(env,u).r
     q[i]=v
     const x=new Float64Array(n+p)
     for(let j=0;j<n;j++)x[j]=(a[j]-r[j])/h
     // A small bend in the spine can move a raised hand by several
     // centimeters. Penalize upstream changes more in the overhead fit.
     const axial=i===1||/^(spine|neck)/.test(axes[i-7].id)
     const leg=i>1&&/^(thigh|shin|foot|arch|toes|hallux)_/.test(axes[i-7].id)
     x[n+k]=precision?(axial?240:leg?40:armPenalty):iter<4?30:iter<12?3:.1
     return x
   })
   const B=[...A,...J,r].map(v=>{const x=new Float64Array(n+p);x.set(v);return x})
   // Eliminate pose increments with orthogonal reflections.
   for(let i=0;i<p;i++){
     const v=B[i].slice(i)
     v[0]+=Math.sign(v[0]||1)*norm(v)
     const scale=norm(v)
     for(let k=0;k<v.length;k++)v[k]/=scale
     for(let j=i;j<B.length;j++){
       const b=B[j]
       let s=0
       for(let k=0;k<v.length;k++)s+=v[k]*b[i+k]
       for(let k=0;k<v.length;k++)b[i+k]-=2*s*v[k]
     }
   }
   const b=B.at(-1),next=u.slice(),penalty=iter<4?.1:iter<12?.001:1e-7
   const sparse=J.map((_,i)=>{
     const a=B[p+i],idx=[]
     let den=penalty
     for(let j=p;j<b.length;j++)if(Math.abs(a[j])>1e-12){idx.push(j);den+=a[j]*a[j]}
     return {idx,den,a}
   })
   for(let pass=0;pass<150;pass++)for(let i=0;i<u.length;i++){
     const {idx,den,a}=sparse[i]
     let dot=penalty*next[i]
     for(const j of idx)dot+=a[j]*b[j]
     const change=Math.max(-next[i],Math.min(1-next[i],-dot/den))
     next[i]+=change
     for(const j of idx)b[j]+=change*a[j]
   }
   const delta=new Float64Array(p)
   for(let i=p-1;i>=0;i--){
     let s=b[i]
     for(let j=i+1;j<p;j++)s+=B[j][i]*delta[j]
     for(let j=0;j<u.length;j++)s+=B[p+j][i]*(next[j]-u[j])
     delta[i]=-s/B[i][i]
   }
   // Keep the remaining search directions usable when a hinge is
   // already against a bound. Recompute the step on the free axes.
   let blocked=false
   vars.forEach((i,k)=>{
     if((q[i]===limits[k][0]&&delta[k]<0)||(q[i]===limits[k][1]&&delta[k]>0)){
       frozen.add(i)
       blocked=true
     }
   })
   if(blocked)continue
   const old=q.slice()
   let improved=false
   for(let scale=1;scale>1e-7;scale*=.5){
     vars.forEach((i,k)=>q[i]=Math.max(limits[k][0],Math.min(limits[k][1],old[i]+scale*delta[k])))
     const trial=u.map((v,i)=>v+scale*(next[i]-v))
     if(norm(evaluate(env,trial).r)<norm(r)){u.set(trial);improved=true;break}
     q.set(old)
   }
   if(search&&!improved)break
 }
 const {r}=evaluate(env,u)
 if(!search&&!(norm(r)<1e-5))throw Error('Static fit unresolved '+norm(r)+' '+vars.filter((i,k)=>limits[k].includes(q[i])).map(i=>axes[i-7]?.name))
 assert.ok(u.every(a=>a>=0&&a<=1))
 assert.ok(vars.every((i,k)=>q[i]>=limits[k][0]&&q[i]<=limits[k][1]))
 return {pose:[...q],drive:[...u],forceError:norm(r.slice(0,3)),momentError:norm(r.slice(3))}
}

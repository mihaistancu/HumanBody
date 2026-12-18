// Minimize ||r + J dx||² + ||diag(cost) dx||² within a box containing zero.
// Solve the small dual problem. Clipped coordinates drop out of the Hessian.
export function solveSPD(A,b){
 const n=b.length,x=b.slice()
 for(let i=0;i<n;i++){
   const ai=A[i]
   for(let j=0;j<=i;j++){
     let s=ai[j]
     for(let k=0;k<j;k++)s-=ai[k]*A[j][k]
     if(i===j)ai[i]=Math.sqrt(s)
     else ai[j]=s/A[j][j]
   }
   for(let k=0;k<i;k++)x[i]-=ai[k]*x[k]
   x[i]/=ai[i]
 }
 for(let i=n-1;i>=0;i--){
   for(let k=i+1;k<n;k++)x[i]-=A[k][i]*x[k]
   x[i]/=A[i][i]
 }
 return x
}
export function boundedStep(r,columns){
 const n=r.length,y=new Float64Array(n),dx=new Float64Array(columns.length)
 const data=columns.map(({v,cost,lo,hi})=>{
   const idx=[]
   for(let i=0;i<v.length;i++)if(v[i])idx.push(i)
   return {idx,v,c:cost*cost,lo,hi}
 })
 const dot=(u,v)=>{let s=0;for(let i=0;i<n;i++)s+=u[i]*v[i];return s}
 function dual(y,g,A){
   let val=.5*dot(y,y)-dot(r,y)
   if(g)for(let i=0;i<n;i++){g[i]=y[i]-r[i];A[i][i]=1}
   for(let j=0;j<data.length;j++){
    const {v,c,lo,hi,idx}=data[j]
    let t=0
    for(const i of idx)t-=v[i]*y[i]
    const z=t/c,a=dx[j]=Math.min(hi,Math.max(lo,z))
    val+=a*(t-.5*c*a)
    if(!g)continue
    for(const i of idx){
     g[i]-=a*v[i]
     if(z<lo||z>hi)continue
     const w=v[i]/c
     for(const k of idx){if(k>i)break;A[i][k]+=w*v[k]}
    }
   }
   return val
 }
 for(let iter=0;iter<80;iter++){
   const g=new Float64Array(n),A=Array.from(g,()=>new Float64Array(n)),f=dual(y,g,A)
   if(dot(g,g)<1e-16)break
   const dir=solveSPD(A,g),s=dot(g,dir)
   let a=1
   while(a>1e-12&&dual(y.map((v,i)=>v-a*dir[i]))>f-a*.0001*s)a*=.5
   for(let i=0;i<n;i++)y[i]-=a*dir[i]
   if(s<1e-20)break
 }
 dual(y)
 return dx
}

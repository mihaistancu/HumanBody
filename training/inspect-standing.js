import {trainingBody} from './rollout.js'
import {read} from './pose-observe.js'
const name=process.argv[2]||'Reverse Warrior'
const x=read('tune-'+name.replaceAll(' ','-')+'.json')
for(const row of x.rows.filter(r=>r.params.reach===350&&r.rest.momentError<8).slice(0,4)){
 const {control,rest}=row,s=trainingBody(x.name,{pad:.001,...control}),e=s.directEnvironment()
 e.initializeRest(rest)
 const d=e.data,{required,bounds:[lo,hi]}=e.inverseAtRest()
 console.log(row.params,row.r.time)
 for(const [i,a] of e.axes.entries()){
 const j=i+6
 let r=required[j],low=0,high=0
 for(const [k,m] of e.muscles.entries())for(let b=d.moment_rowadr[k];b<d.moment_rowadr[k]+d.moment_rownnz[k];b++)if(d.moment_colind[b]===j){
 const u=d.actuator_moment[b]
 r-=u*(lo[k]+rest.drive[k]*(hi[k]-lo[k]))
 low+=Math.min(lo[k]*u,hi[k]*u)
 high+=Math.max(lo[k]*u,hi[k]*u)
 }
 if(Math.abs(r)>.38)console.log(a.name,[r,required[j],low,high].map(v=>v.toFixed(2)))
 }
 s.dispose()
}

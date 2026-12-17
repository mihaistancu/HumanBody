import {trainingBody} from './rollout.js'
import {poseHold} from '../src/pose-hold.js'
import lib from '../src/verified-holds.json' with {type:'json'}
import {check,guard} from './pose-observe.js'
for(const name of ['Warrior I','Star','Warrior II','Mountain']){
 check()
 const start=performance.now(),{rest,control}=lib[name]??{}
 const s=trainingBody(name,{pad:.001,...control}),p=poseHold(s,name,rest,true,90,control)
 const end=name==='Warrior I'?90:20
 let prev=s.center.clone(),length=0,count=0,lo=Infinity,hi=-Infinity,forces=[]
 for(let i=1;i<=end*50;i++){
 const {analysis:a}=p.advance(.02),c=s.center
 const dx=c.x-prev.x,dz=c.z-prev.z
 length+=Math.hypot(dx,dz)*1000
 prev=c.clone()
 lo=Math.min(lo,c.z);hi=Math.max(hi,c.z)
 forces.push(a.sites.find(x=>x.name==='foot_r')?.normal||0)
 if(i%250===0){
 check()
 const mean=forces.reduce((a,b)=>a+b)/forces.length
 console.log(name,i/50,(length/5).toFixed(3),((hi-lo)*1000).toFixed(3),mean.toFixed(1),Math.sqrt(forces.reduce((a,b)=>a+(b-mean)**2,0)/forces.length).toFixed(2))
 length=0;lo=Infinity;hi=-Infinity;forces=[]
 }
 }
 s.dispose()
 await guard.rest(start)
}
console.log(guard.usage())

import {trial,guard,read,save,check} from './pose-observe.js'
import {eligible} from './hold-check.js'
const name='Warrior II'
const {rest,control}=read('warrior-control.json').verified
const rows=[]
for(const handWeight of [20,80,240,6])for(const hand of [1,4,10]){
 check()
 const start=performance.now()
 const body={...control.body,handWeight,axisGain:{...control.body.axisGain,hand,radius:hand,index:hand,middle:hand,little:hand,ring:hand}}
 const r=trial(name,{body},rest,false,false,15)
 console.log(handWeight,hand,r.time,r.hands,r.near)
 if(r.time===15)rows.push({body,r})
 await guard.rest(start)
}
const score=r=>r.hands.twist+r.hands.curl+4*r.near
for(const {body} of rows.sort((a,b)=>score(a.r)-score(b.r)).slice(0,4)){
 check()
 let start=performance.now()
 const r=trial(name,{body},rest,false,true)
 console.log(body.handWeight,r.time,r.reason,r.hands,r.near)
 if(eligible(name,r,90)&&r.near<11&&score(r)<105){
   await guard.rest(start)
   check()
   start=performance.now()
   const replay=trial(name,{body},rest,true)
   if(eligible(name,replay,90)){
     save('warrior-hands.json',{rest,control:{body},r:replay})
     break
   }
 }
 await guard.rest(start)
}
console.log(guard.usage())

import {MathUtils} from 'three'

// A pressure transfer can change the instantaneous estimate in one frame.
// Filter the display only, keeping the solver and numerical readouts intact.
export function activationDisplay(){
  const muscles=new Map()
  let initialized=false,previous
  function update(rows,threshold,now,immediate=false){
    const dt=previous===undefined?1000/60:MathUtils.clamp(now-previous,0,50)
    for(const m of muscles.values())m.target=0
    for(const {ids,value} of rows){
      for(const id of ids){
        if(!muscles.has(id))muscles.set(id,{level:0,strength:0,target:0})
        const m=muscles.get(id)
        m.target=Math.max(m.target,value)
      }
    }
    let changing=false
    function ease(from,to){
      if(!initialized||immediate)return to
      const next=to+(from-to)*Math.exp(-dt/(to>from?80:140))
      if(Math.abs(next-to)<.0008)return to
      changing=true
      return next
    }
    for(const m of muscles.values()){
      m.level=ease(m.level,m.target)
      // Ease opacity separately so even a jump across the whole band
      // (or a change to the threshold) cannot expose deeper layers at once.
      m.strength=ease(m.strength,MathUtils.smoothstep(m.target,threshold*.4,threshold))
    }
    initialized=true
    previous=changing?now:undefined
    return changing
  }
  return {muscles,update}
}

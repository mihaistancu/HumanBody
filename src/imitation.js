// Normalized radial basis regression over endpoint landmarks and phase.
// Each temporal center fits a local weighted mean of teacher observations.
export function fitImitation(demos,stride=5){
  const frames=demos[0].rows.length
  const centers=demos.map(({input,rows})=>{
    const weights=[]
    for(let i=0;i<frames;i+=stride){
      const out=Array(rows[0].length).fill(0)
      let total=0
      for(let j=Math.max(0,i-stride);j<Math.min(frames,i+stride);j++){
        const w=Math.exp(-2*((i-j)/stride)**2)
        total+=w
        for(let k=0;k<out.length;k++)out[k]+=w*rows[j][k]
      }
      weights.push(out.map(x=>x/total))
    }
    return {input,weights}
  })
  return {centers,frames,stride}
}

export function inferMovement(model,input){
  const {centers,stride}=model
  const logits=centers.map(c=>-6*c.input.reduce((sum,v,i)=>sum+(input[i]-v)**2,0))
  const max=Math.max(...logits)
  const mix=logits.map(x=>Math.exp(x-max))
  return tick=>{
    const out=new Float64Array(centers[0].weights[0].length)
    const phase=tick/stride
    let total=0
    for(const [j,{weights}] of centers.entries()){
      for(let i=Math.max(0,Math.floor(phase)-2);i<Math.min(weights.length,Math.floor(phase)+4);i++){
        const a=mix[j]*Math.exp(-2*(i-phase)**2)
        total+=a
        for(let k=0;k<out.length;k++)out[k]+=a*weights[i][k]
      }
    }
    return out.map(v=>v/total)
  }
}

// Feedforward imitation plus the existing signed stance units responding
// to differences between observed motion and the predicted body state.
export function exciteMovement(env,net,row,prev,center,gains){
  const {actions,data:d}=env,n=d.qpos.length
  const dx=center.x-row[n],dz=center.z-row[n+1]
  const vx=d.qvel[0]-50*(row[0]-prev[0]),vz=d.qvel[2]-50*(row[2]-prev[2])
  for(let i=0;i<actions.length;i++)actions[i]=row[n+2+i]*gains[0]
  for(let i=0;i<net.units.length;i++){
    const [,q,x,z,u,v,minus,plus]=net.units[i]
    const axis=i<51?1:2
    const a=(i>=51?(gains[6+i-51]??0):0)+q*(d.qpos[7+i]-row[7+i])*gains[axis]+
      (x*dx+z*dz)*gains[3]+(u*vx+v*vz)*gains[4]-
      gains[5]*(d.qvel[6+i]-50*(row[7+i]-prev[7+i]))
    const paths=a>0?plus:minus
    for(let k=0;k<paths.length;k+=2)actions[paths[k]]+=Math.abs(a)*paths[k+1]
  }
}

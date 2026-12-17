// Radial basis classifier over the last 240 ms of measured horizontal
// center velocity. Outside the learned neighborhoods it chooses to wait.
// The action is a set of muscle policy weights, not a foot trajectory.
export function decision(units){
  return history=>{
    let best=Math.exp(-.5),winner=null
    for(const unit of units){
      let distance=0
      for(let j=0;j<history.length;j++)distance+=(history[j]-unit.sensor[j])**2
      const response=Math.exp(-.5*distance/(unit.radius**2))
      if(response>best){best=response;winner=unit}
    }
    return winner?.foot?winner:null
  }
}

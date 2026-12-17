export const activationPercent=row=>Math.round(row.value*100)
// Divide the continuous legend into three equal display bands.
export const activationLabel=row=>row.value<1/3?'Low':row.value<2/3?'Moderate':'High'

// Each simulation updates its muscle objects in place. Stable sort keeps
// the previous frame's order for ties, including across the top-five cutoff.
export function activationOrder(muscles){
  const rows=muscles.slice()
  return ()=>rows.sort((a,b)=>activationPercent(b)-activationPercent(a))
}

import results from './pose-results.json' with {type:'json'}
import verified from './verified-holds.json' with {type:'json'}
export const passed=label=>/^Held (60|90) s$/.test(label)
export default {...results,...Object.fromEntries(Object.keys(verified).map(name=>[name,'Held '+(verified[name].duration??90)+' s']))}

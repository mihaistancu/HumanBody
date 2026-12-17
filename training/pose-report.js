import {readFileSync,writeFileSync} from 'node:fs'
import {poses} from '../src/pose.js'
import assert from 'node:assert/strict'
const rows=JSON.parse(readFileSync('test-results/holds-60.json'))
assert.deepEqual(Object.keys(rows),Object.keys(poses),'Run the full pose audit first')
const labels={},counts={}
for(const [name,{reason,seconds,driftAt}] of Object.entries(rows)){
  assert.ok(reason&&Number.isFinite(seconds))
  if(reason==='Held 60 s')assert.equal(seconds,60)
  counts[reason]=(counts[reason]??0)+1
  labels[name]=reason==='Held 60 s'?reason:reason+' '+seconds.toFixed(2)+' s'
  if(driftAt!==null)labels[name]+=' · Pose drift '+driftAt.toFixed(2)+' s'
}
console.log(counts)
writeFileSync('src/pose-results.json',JSON.stringify(labels,null,2)+'\n')

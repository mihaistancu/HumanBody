import {readFileSync,writeFileSync} from 'node:fs'
const model=JSON.parse(readFileSync('test-results/choices/candidate.json'))
// Restrict early triggers so mild diagonal pushes have time to separate.
model.units=model.units.filter(u=>u.delay<=10&&Math.abs(u.landing.dx)<.01).map(({sensor,foot,weights,delay})=>({
  sensor,foot,weights,radius:delay===6?.0045:.009
}))
writeFileSync('test-results/selected.json',JSON.stringify(model))

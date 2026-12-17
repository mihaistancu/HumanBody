import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {eligible} from './hold-check.js'
import assert from 'node:assert/strict'
const path='test-results/equilibrium/',name='Warrior II'
const read=file=>JSON.parse(readFileSync(file))
const file='src/verified-holds.json',records=read(file)
const entry=existsSync(path+'warrior-hands.json')?read(path+'warrior-hands.json'):read(path+'warrior-control.json').verified
assert.ok(eligible(name,entry.r,90))
records[name]={control:entry.control,rest:entry.rest,before:.14,high:entry.r.sustained.length}
writeFileSync(file,JSON.stringify(records,null,2)+'\n')
console.log(Object.keys(records).length)

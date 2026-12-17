import {execFileSync} from 'node:child_process'
import {existsSync} from 'node:fs'
import {setTimeout as sleep} from 'node:timers/promises'
import {setPriority} from 'node:os'

export function limits(seconds,stop,strict){
  if(!Number.isFinite(seconds)||seconds<1||seconds>7200)throw Error('Use 1–7200 seconds')
  try{setPriority(10)}catch{}
  const start=Date.now(),cpu=process.cpuUsage()
  let checked=0,power='unavailable',thermal='unavailable'
  function usage(){
    const elapsed=Math.max(1,Date.now()-start)
    const {user,system}=process.cpuUsage(cpu)
    return {elapsed:Math.round(elapsed/1000),corePercent:Math.round((user+system)/10/elapsed),
      peakMiB:Math.ceil(process.resourceUsage().maxRSS/1024),power,thermal}
  }
  function check(){
    if(existsSync(stop))return 'stop requested'
    if(Date.now()-start>=seconds*1000)return 'time budget reached'
    if(usage().peakMiB>800)return 'memory limit'
    if(Date.now()-checked>=15000){
      checked=Date.now()
      if(process.platform==='darwin'){
        try{
          const read=flag=>execFileSync('/usr/bin/pmset',['-g',flag],{encoding:'utf8',timeout:3000,stdio:['ignore','pipe','ignore']})
          power=read('batt').includes('AC Power')?'AC':'battery'
          const lines=read('therm')
          thermal=/No thermal warning level has been recorded/.test(lines)&&/No performance warning level has been recorded/.test(lines)?'no warnings':'warning or unknown'
        }catch{thermal='unavailable'}
      }
      if(strict&&(power!=='AC'||thermal!=='no warnings'))return 'power or thermal guard'
      if(usage().elapsed>30&&usage().corePercent>65)return 'CPU budget exceeded'
    }
    return ''
  }
  async function rest(since){
    const ms=performance.now()-since
    await sleep(Math.ceil(ms*1.1))
  }
  return {usage,check,rest}
}

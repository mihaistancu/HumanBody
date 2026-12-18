// Launch a single checkpointed issue search independently of the terminal.
import {spawn,execFileSync} from 'node:child_process'
import {openSync,closeSync,existsSync,mkdirSync,unlinkSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
const cwd=fileURLToPath(new URL('../',import.meta.url))
const dir=cwd+'test-results/equilibrium/'
mkdirSync(dir,{recursive:true})
const lock=dir+'launch.lock'
const fd=openSync(lock,'wx')
try{
  if(existsSync(dir+'STOP'))throw Error('Search paused by STOP')
  const jobs=execFileSync('ps',['-ax','-o','pid,user,command'],{encoding:'utf8'})
  if(jobs.split('\n').some(line=>/^\s*\d+\s+\S+\s+\S*node\s+.*training\/continuous-search\.js\s+--issues/.test(line)))throw Error('Issue search already running')
  const log=openSync(dir+'issue-tuner.log','a')
  try{
    const child=spawn(process.execPath,['training/continuous-search.js','--issues'],{
      cwd,detached:true,stdio:['ignore',log,log],env:{PATH:'/usr/bin:/bin'}
    })
    child.unref()
    console.log('Started issue search',child.pid)
  }finally{closeSync(log)}
}finally{closeSync(fd);unlinkSync(lock)}

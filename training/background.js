import {spawn} from 'node:child_process'
import {openSync,mkdirSync,closeSync,existsSync,readFileSync,renameSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
const cwd=fileURLToPath(new URL('../',import.meta.url))
const task=['directions','landing','imitation','hold'].includes(process.argv[2])?process.argv[2]:'choices'
const dir=cwd+'test-results/'+task+'/'
mkdirSync(dir,{recursive:true})
if(existsSync(dir+'STOP'))throw Error('Remove the STOP flag to resume')
if(!existsSync(dir+'pid')&&existsSync(dir+'status.json')&&JSON.parse(readFileSync(dir+'status.json')).state==='complete'){
  renameSync(dir,cwd+'test-results/'+task+'-complete-'+Date.now())
  mkdirSync(dir,{recursive:true})
}
const log=openSync(dir+'run.log','a')
const child=spawn(process.execPath,['--max-old-space-size=512','training/'+task+'.js'],{
  cwd,detached:true,stdio:['ignore',log,log],env:{PATH:'/usr/bin:/bin',CHOICE_SECONDS:process.env.CHOICE_SECONDS||'5400'}
})
child.unref()
closeSync(log)
console.log('Launched',child.pid,'• check',dir+'status.json')

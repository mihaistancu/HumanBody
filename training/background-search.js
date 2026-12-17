import {fileURLToPath} from 'node:url'
process.chdir(fileURLToPath(new URL('../',import.meta.url)))
console.log('Resuming pose verification',new Date().toISOString(),process.pid)
await import('./equilibrium-search.js')

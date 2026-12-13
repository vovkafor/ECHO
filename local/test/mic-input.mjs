// Check input independently of acoustic loopback. No audio or speech is retained.
import {_electron as electron} from 'playwright-core'
import {mkdtemp} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'

if(!process.argv.includes('--devices')) throw Error('Use --devices to enable microphone capture')
const profile=await mkdtemp(path.join(tmpdir(),'echo-mic-'))
const instance=await electron.launch({
  executablePath:path.resolve(process.env.ECHO_OUTPUT||'artifacts','ECHO-darwin-arm64/ECHO.app/Contents/MacOS/ECHO'),
  args:['--user-data-dir='+profile], timeout:30000
})
try {
  await instance.firstWindow()
  const stats=await instance.evaluate(async({app,systemPreferences})=>{
    if(!await systemPreferences.askForMediaAccess('microphone')) throw Error('No microphone access')
    const load=process.getBuiltinModule('node:module').createRequire(app.getAppPath()+'/main.cjs')
    const {MicrophoneCapture}=load('./audio.node')
    const mic=new MicrophoneCapture(null)
    let packets=0,errors=0
    try{
      mic.start((err,chunk)=>{
        if (err) errors++
        if (chunk?.length) packets++
      },()=>{})
      await new Promise(resolve=>setTimeout(resolve,6500))
    }finally{mic.stop()}
    return {packets,errors}
  })
  console.log(stats)
  assert.ok(stats.packets>0 && !stats.errors)
}finally{await instance.close()}

import {chromium} from 'playwright-core'
import {mkdtemp,stat,readFile,rm} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
if(!process.argv.includes('--devices'))throw Error('Explicit --devices required')
const dir=await mkdtemp(path.join(tmpdir(),'echo-window-'))
const binary=path.resolve(process.env.ECHO_OUTPUT||'artifacts','ECHO-darwin-arm64/ECHO.app/Contents/MacOS/ECHO')
execFileSync('/usr/bin/open',['-n',path.resolve(binary,'../../..'),'--args','--echo-fixture','--user-data-dir='+dir,'--remote-debugging-address=127.0.0.1','--remote-debugging-port=0'])
let port
for(let i=0;!port&&i<100;i++){
 await new Promise(resolve=>setTimeout(resolve,200))
 port=await readFile(path.join(dir,'DevToolsActivePort'),'utf8').then(s=>s.split('\n')[0]).catch(()=>null)
}
assert.ok(port)
const app=await chromium.connectOverCDP('http://127.0.0.1:'+port)
const p=app.contexts()[0].pages()[0] || await app.contexts()[0].waitForEvent('page')
try{
 p.on('console',msg=>{if(msg.text().startsWith('test-event'))console.log(msg.text())})
 await p.waitForFunction(()=>window.assistant)
 await p.evaluate(()=>{
   document.title='ECHO Test · France'
   document.body.innerHTML='<div style="font-size:44px;padding:120px;background:#142135;height:100vh;color:white;">What is the capital of France?</div>'
   window.events=[]
   window.assistant.subscribe(e=>{window.events.push(e);if(e.type!=='partial')console.log('test-event',e.type,e.source||e.code||'')})
 })
 for(const [locale,voice,phrase,pattern] of [
   ['en-US','Samantha','What is the capital of France? What is the capital of France?',/France|capital/i],
   ['ru-RU','Milena','Какая столица Франции? Какая столица Франции?',/Франц|столиц/i]
 ]){
   if(process.argv.includes('--once') && locale!=='en-US')break
   const id=randomUUID(), mic=process.argv.includes('--mic')
   const sample=path.join(dir,'test.wav')
   execFileSync('/usr/bin/say',['-o',sample,'--file-format=WAVE','--data-format=LEI16@22050','-v',voice,phrase])
   console.log('begin',locale);await p.evaluate(params=>window.assistant.begin(params),{id,locale,mic});console.log('ready')
   await p.mouse.click(115,155)
   await p.waitForTimeout(1300)
   await p.evaluate(async data=>{
     const ctx = new AudioContext()
     const source=ctx.createBufferSource()
     source.buffer=await ctx.decodeAudioData(Uint8Array.from(atob(data),x=>x.charCodeAt(0)).buffer)
     source.connect(ctx.destination)
     await Promise.race([ctx.resume(),new Promise((_,reject)=>setTimeout(()=>reject(Error('Audio blocked')),4000))])
     source.start()
     await new Promise(r=>source.onended=r)
     await ctx.close()
   },(await readFile(sample)).toString('base64'))
   await p.waitForTimeout(2800)
   const saved=await p.evaluate(()=>window.assistant.end())
   const events=await p.evaluate(()=>window.events.splice(0))
   const file=path.join(dir,'Recordings',id+'.mp4')
   const size=await stat(file).then(f=>f.size).catch(()=>0)
   const result={locale,saved,size,signals:events.filter(e=>e.type==='signal').map(e=>e.source),ocr:events.some(e=>e.type==='screen'&&/capital of France/i.test(e.text)),speech:events.some(e=>e.source==='system'&&e.type==='line'&&pattern.test(e.text)),warnings:events.filter(e=>e.type==='warning').map(e=>[e.code,e.detail])}
   console.log(JSON.stringify(result))
   if(size) {
     const info=execFileSync('/usr/bin/swift',['-e','import AVFoundation; let a=AVURLAsset(url:URL(fileURLWithPath:CommandLine.arguments[1]));print(a.duration.seconds,a.tracks(withMediaType:.video).count,a.tracks(withMediaType:.audio).count)',file],{stdio:['ignore','pipe','ignore']}).toString().trim()
     console.log('Duration, video and audio tracks:',info)
     const [duration,video,audio]=info.split(' ').map(Number)
     if(!(duration>5&&video&&audio))process.exitCode=1
   }
   if(!saved||!result.ocr||!result.speech||!size||mic&&!result.signals.includes('mic'))process.exitCode=1
 }
} finally {await p.evaluate(()=>{void window.assistant.quit()}).catch(()=>{});await app.close();await new Promise(r=>setTimeout(r,800));await rm(dir,{force:true,recursive:true,maxRetries:4})}

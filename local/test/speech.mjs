// Run the app through Launch Services so macOS assigns privacy prompts to its bundle.
// Only use an isolated, disposable profile. Report booleans, never raw transcript data.
import {chromium} from 'playwright-core'
import {mkdtemp,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {setTimeout as sleep} from 'node:timers/promises'
import assert from 'node:assert/strict'
if(!process.argv.includes('--devices')) throw Error('Requires explicit --devices for microphone and system audio')
const exec=promisify(execFile)
const profile=await mkdtemp(path.join(tmpdir(),'echo-speech-'))
const bundle=path.resolve(process.env.ECHO_OUTPUT||'artifacts','ECHO-darwin-arm64/ECHO.app')
await exec('/usr/bin/open',['-n',bundle,'--args','--user-data-dir='+profile,'--remote-debugging-address=127.0.0.1','--remote-debugging-port=0'])
let port
for(let n=0;!port && n<100;n++){
  await sleep(200)
  port=await readFile(path.join(profile,'DevToolsActivePort'),'utf8').then(s=>s.split('\n')[0]).catch(()=>null)
}
assert.ok(port)
const browser=await chromium.connectOverCDP('http://127.0.0.1:'+port)
let page
try {
  for(let n=0;n<50 && !page;n++){
    page=browser.contexts()[0].pages().find(p=>p.url().endsWith('/app/index.html'))
    await sleep(200)
  }
  assert.ok(page)
  await page.evaluate(()=>{window.segments=[];window.assistant.subscribe(e=>{if(e.speech)window.segments.push(e.speech)})})
  const lang=process.argv.includes('--english')?'en-US':'ru-RU'
  if(lang!=='ru-RU') await page.evaluate(async language=>{
    const {config}=await window.assistant.load()
    await window.assistant.save({config:{...config,language},keys:{}})
  },lang)
  const sample = path.join(profile,'example.aiff')
  const phrase=lang==='ru-RU'?['Milena','Сегодня хорошая погода. Проверка звука. Сегодня хорошая погода.']:['Samantha','Today is a beautiful day. Sound test. Today is a beautiful day.']
  await exec('/usr/bin/say',['-o',sample,'-v',...phrase])
  for(const source of process.argv.includes('--system-only')?['system']:['system','mic']){
    await page.evaluate(()=>window.segments.length=0)
    console.log('Testing',source,lang)
    await page.evaluate(source=>window.assistant.record(source),source)
    try {
      await sleep(4300)
      {
        await exec('/usr/bin/afplay',[sample],{timeout:12000})
        await sleep(2000)
      }
    } finally {
      await page.evaluate(()=>window.assistant.record(''))
    }
    await sleep(5500)
    const report=await page.evaluate(()=>{
      const text=window.segments.join(' ')
      return {transcribed:!!text,phrase:/погода|проверка|звука|сегодня|sound|beautiful|today/i.test(text)}
    })
    console.log(source,lang,report)
    if(!report.phrase)process.exitCode=1
  }
}finally{
  await page?.evaluate(()=>window.assistant.quit()).catch(()=>{})
  await browser.close()
}

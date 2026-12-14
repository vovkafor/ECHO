// Exercise the same buttons, IPC, native recorder and persistence as the installed app.
// --echo-fixture uses an ECHO window. --picker requires the synthetic slide app’s exact window ID. Never fall
// back to capturing an arbitrary window or desktop in an unattended test.
import {once} from 'node:events'
import {chromium} from 'playwright-core'
import {mkdtemp,stat,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {execFileSync,spawn} from 'node:child_process'
import {setTimeout as sleep} from 'node:timers/promises'
import assert from 'node:assert/strict'

if(!process.argv.includes('--devices'))throw Error('Explicit --devices required')
const picker=process.argv.includes('--picker')
const mic=process.argv.includes('--mic')
const dir=await mkdtemp(path.join(tmpdir(),'echo-window-'))
const bundle=path.resolve(process.env.ECHO_OUTPUT||'artifacts','ECHO-darwin-arm64/ECHO.app')
const run=(name,args)=>execFileSync(name,args,{timeout:30000})
console.log('Opening isolated test profile',dir)
let browser,page,external,windowID
try {
  if(picker){
    run('/usr/bin/swiftc',['-module-cache-path',path.join(tmpdir(),'echo-swift'),'test/slide.swift','-o',path.join(dir,'ECHO Test')])
    const sample=path.join(dir,'test.wav')
    run('/usr/bin/say',['-o',sample,'--file-format=WAVE','--data-format=LEI16@22050','-v','Samantha','What is the capital of France?'])
    external=spawn(path.join(dir,'ECHO Test'),[sample],{stdio:['pipe','pipe','inherit']})
    windowID=String((await once(external.stdout,'data',{signal:AbortSignal.timeout(10000)}))[0]).trim()
    assert.match(windowID,/^\d+$/)
  }
  run('/usr/bin/open',['-n',bundle,'--args',...(picker?['--echo-test-window-id='+windowID]:['--echo-fixture']),'--user-data-dir='+dir,'--remote-debugging-address=127.0.0.1','--remote-debugging-port=0'])
  let port
  for(let i=0;!port&&i<100;i++){
    await sleep(200)
    port=await readFile(path.join(dir,'DevToolsActivePort'),'utf8').then(s=>s.split('\n')[0]).catch(()=>null)
  }
  assert.ok(port)
  const endpoint='http://127.0.0.1:'+port
  // Electron exposes the debugging port before the two renderers finish loading.
  for(let i=0;i<80;i++){
    const targets=await fetch(endpoint+'/json/list').then(r=>r.json()).catch(()=>[])
    if(targets.some(t=>t.url.endsWith('/app/index.html')))break
    if(i===79)console.log('Pending renderers',targets.map(t=>[t.type,t.url.slice(0,25)]))
    await sleep(200)
  }
  browser=await chromium.connectOverCDP(endpoint)
  let slide
  for(let i=0;(!page||(!slide&&!picker))&&i<120;i++){
    const pages=browser.contexts().flatMap(ctx=>ctx.pages())
    page=pages.find(p=>p.url().endsWith('/app/index.html'))
    slide=pages.find(p=>p.url().startsWith('data:text/html'))
    if(i%25===0)console.log('Waiting for app',pages.map(p=>p.url().slice(0,20)))
    await sleep(200)
  }
  assert.ok(page&&(picker||slide),'Missing ECHO window')
  page.setDefaultTimeout(45000)
  page.on('pageerror',e=>console.error('Renderer error',e.message))
  page.on('console',msg=>{if(msg.text().startsWith('test-event'))console.log(msg.text())})
  const el=selector=>page.locator(selector)
  const load=()=>page.evaluate(async()=>(await window.assistant.load()).session.rooms[0].sessions)
  await el('#go').waitFor()
  await page.evaluate(()=>{
    window.events=[]
    window.assistant.subscribe(e=>{
      if(e.type)console.log('test-event',e.type,e.source||e.code||'',e.detail||'')
      window.events.push(e)
    })
  })
  await el('#mic').setChecked(mic)
  for(const [locale,voice,phrase,pattern] of [
    ['en','Samantha','What is the capital of France?',/France|capital/i],
    ['ru','Milena','Какая столица Франции?',/Франц|столиц/i]
  ]){
    if((picker||process.argv.includes('--once'))&&locale==='ru')break
    await el('#speech').selectOption(locale)
    await el('#language').selectOption(locale)
    if(!picker)await slide.evaluate(()=>{document.body.style.background='#123765';document.body.textContent='What is the capital of France?'})
    const sample=path.join(dir,'test.wav')
    if(!picker)run('/usr/bin/say',['-o',sample,'--file-format=WAVE','--data-format=LEI16@22050','-v',voice,phrase])
    await page.evaluate(()=>window.events.splice(0))
    await page.bringToFront()
    console.log('Click Go',locale)
    await el('#go').click()
    await page.waitForFunction(()=>document.querySelector('.recording')||document.querySelector('.home .warning'),null,{timeout:125000})
    if(!await el('.recording').count())throw Error(await el('.home .warning').innerText())
    console.log('REC')
    await page.bringToFront()
    const sessionStarted=Date.now()
    if(picker)external.stdin.write('play\n')
    await page.waitForFunction(()=>window.events.some(e=>e.type==='screen'&&/France/i.test(e.text)))
    await page.waitForFunction(()=>window.events.some(e=>e.type==='line'&&e.source==='system'),null,{timeout:15000}).catch(()=>{})
    await el('.spoken').filter({hasText:/Paris|Париж/i}).waitFor({timeout:25000}).catch(()=>{})
    await sleep(Math.max(0,6000-(Date.now()-sessionStarted)))
    if(picker)external.stdin.write('change\n')
    else await slide.evaluate(()=>{document.body.style.background='#653121';document.body.textContent='What is the capital of Italy?'})
    await page.waitForFunction(()=>window.events.some(e=>e.type==='screen'&&/Italy/i.test(e.text)))
    await el('.spoken').filter({hasText:/Rome|Рим/i}).waitFor({timeout:25000}).catch(()=>{})
    await sleep(1500)
    await page.bringToFront()
    await el('#end').click()
    await el('.details').waitFor()
    await page.waitForFunction(()=>!document.querySelector('.room').disabled)
    const [row]=await load()
    const report=await page.evaluate(pattern=>{
      const events=window.events
      return {signals:events.filter(e=>e.type==='signal').map(e=>e.source),
        speech:events.some(e=>e.source==='system'&&e.type==='line'&&new RegExp(pattern,'i').test(e.text)),
        finished:events.some(e=>e.type==='finished'),warnings:events.filter(e=>e.type==='warning').map(e=>e.code)}
    },pattern.source)
    const text=row.turns.map(v=>v.text).join(' ')
    console.log('Slide matches',row.turns.map(v=>({first:/France|Франц/i.test(v.question),second:/Italy/i.test(v.question),paris:/Paris|Париж/i.test(v.text),rome:/Rome|Рим/i.test(v.text)})))
    console.log('Session',locale,{...report,video:row.recording,lines:row.lines.length,notes:row.notes.length,answers:row.turns.length,paris:/Paris|Париж/i.test(text),rome:/Rome|Рим/i.test(text)})
    assert.ok(row.recording&&report.finished)
    const file=path.join(dir,'Recordings',row.id+'.mp4')
    assert.ok((await stat(file)).size>1000)
    const info=JSON.parse(run('/usr/bin/swift',['-suppress-warnings','test/verify-movie.swift',file]))
    console.log('MP4',info)
    assert.ok(info.video===1&&info.audio>=1&&info.duration>=5&&info.differentFrames&&info.audible)
    assert.ok(row.notes.trim()&&report.speech&&report.signals.includes('system'))
    if(mic)assert.ok(report.signals.includes('mic'))
    assert.ok(/Paris|Париж/i.test(text)&&/Rome|Рим/i.test(text))
    await page.getByText('MP4',{exact:true}).waitFor()
    await el('.details button').first().click()
  }
  await page.reload()
  await el('.entry').first().click()
  await page.getByText('MP4',{exact:true}).waitFor()
  assert.ok((await load())[0].notes)
  console.log('PASS reload, notes and video link')
}finally{
  external?.stdin.end()
  if(page&&!page.isClosed()) await page.evaluate(()=>{void window.assistant.quit()}).catch(()=>{})
  else if(browser){
    const session=await browser.newBrowserCDPSession().catch(()=>null)
    await session?.send('Browser.close').catch(()=>{})
  }
  await browser?.close().catch(()=>{})
  await sleep(800)
  await rm(dir,{force:true,recursive:true,maxRetries:5})
}

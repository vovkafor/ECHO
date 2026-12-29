import {isolatedStore} from "./profile.mjs"
import {_electron as electron} from 'playwright-core'
import {mkdtemp} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {createServer} from 'node:http'
import {once} from 'node:events'
import assert from 'node:assert/strict'

const profile = await mkdtemp(path.join(tmpdir(),'echo-'))
const server = createServer(async(req,res)=>{
  let data = ''
  for await (const part of req) data+=part
  const {model} = JSON.parse(data)
  if (model === 'missing') return res.writeHead(429).end()
  const frame = {model:'mock-local',choices:[{delta:{content:'Проверка пройдена'},finish_reason:'stop'}]}
  res.writeHead(200,{'Content-Type':'text/event-stream'}).end('data: '+JSON.stringify(frame)+'\n\ndata: [DONE]\n')
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
let app
try {
  const packaged = process.argv.includes('--packaged')
  app = await electron.launch({
    executablePath:path.resolve(packaged ? (process.env.ECHO_OUTPUT||'artifacts')+'/ECHO-darwin-arm64/ECHO.app/Contents/MacOS/ECHO' : 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),
    args:[...packaged ? [] : ['out'],'--user-data-dir='+profile],timeout:15000
  })
  const page = await app.firstWindow()
  await isolatedStore(app)
  page.setDefaultTimeout(6000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  const button = name=>page.getByRole('button',{name,exact:true}).click()
  const shot = async name=>{
    await page.waitForTimeout(420)
    if (await page.locator('.overlay').count()) {
      const rect = await page.locator('.overlay').boundingBox()
      assert.equal(rect.y,0,name+' top')
      assert.ok(rect.height <= 1+await page.evaluate(()=>innerHeight),name+' clipped')
    }
    assert.doesNotMatch(await page.locator('body').innerText(),/natively|glasscube/i)
    await page.screenshot({path:path.join(profile,name+'.png'),scale:'css',omitBackground:true})
  }
  console.log(profile)
  const el=css=>page.locator(css)
  await el('#go').waitFor()
  await shot('home')
  const wave=()=>el('.echo-wave path').first().getAttribute('d')
  const before=await wave()
  await page.waitForTimeout(250)
  assert.notEqual(await wave(),before)
  for(const privacy of [true,false]){
    console.log('protection',privacy);await el('#privacy').click()
    assert.equal(await el('#privacy').getAttribute('aria-pressed'),String(privacy))
    assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].isContentProtected()),privacy)
  }
  await el('#interface').selectOption('uk')
  assert.equal(await el('#go').innerText(),'Почати')
  await el('#interface').selectOption('en')
  await el('#add').click()
  await el('.modal input').fill('Algebra')
  await el('.modal select').selectOption('study')
  await button('Create')
  assert.equal(await el('h1').innerText(),'Algebra')
  assert.equal(await el('#documents').count(),0)
  await el('#style').selectOption('custom')
  await el('textarea').fill('One simple example')
  await el('#capture').uncheck()
  await page.evaluate(async port=>{
    const {config}=await window.assistant.load()
    await window.assistant.save({config:{...config,engine:'compatible',port,local:'missing, mock'},keys:{}})
  },server.address().port)
  await el('#go').click()
  await el('#reply').hover()
  const hint = el('[role=tooltip]:popover-open')
  await hint.waitFor()
  assert.equal(await hint.innerText(),await el('#reply').getAttribute('aria-description'))
  await page.keyboard.press('Escape')
  await hint.waitFor({state:'hidden'})
  await el('#reset').focus()
  await hint.waitFor()
  assert.equal(await hint.innerText(),await el('#reset').getAttribute('aria-description'))
  assert.equal(await el('#reset').evaluate(e=>e.offsetTop),await el('#reply').evaluate(e=>e.offsetTop))
  await el('#prompt').fill('What is 4+5?')
  await el('#send').click()
  await el('.model').filter({hasText:/mock-local/}).waitFor()
  await shot('answer')
  await el('#continue').hover()
  await hint.waitFor()
  const answer = await el('.spoken').boundingBox()
  assert.ok((await hint.boundingBox()).y>=answer.y+answer.height)
  await page.keyboard.press('Escape')
  // Custom style stays with the model. Numeric answers for brief mode run in practice.mjs.
  await el('#prompt').fill('A test suite ran 200 tests with 14 failing. What percent passed?')
  await el('#send').click()
  await page.waitForFunction(()=>!document.querySelector('#prompt').value)
  assert.match(await el('.model').innerText(),/mock-local/)
  await el('#reset').click()
  assert.equal(await el('.spoken').count(),0)
  const id=await page.evaluate(async()=>(await window.assistant.load()).session.rooms.at(-1).sessions[0].id)
  const send=data=>app.evaluate(({BrowserWindow},event)=>BrowserWindow.getAllWindows()[0].webContents.send('local:event',event),{session:id,...data})
  await send({type:'line',source:'system',text:'What is the answer?'})
  await el('.spoken').waitFor()
  await el('#reset').click()
  await send({type:'screen',text:'What is the capital of Italy?'})
  await el('.spoken').waitFor()
  await el('#end').click()
  await el('.details article').first().waitFor()
  await page.getByText('Notes',{exact:true}).waitFor()
  await shot('notes')
  await page.reload()
  await el('.entry').first().waitFor()
  assert.equal(await el('textarea').inputValue(),'One simple example')
  await el('.room').first().click()
  assert.equal(await el('.entry').count(),0)
  await el('#documents').click()
  await el('.modal textarea').first().fill('A private test profile')
  await el('.modal .row button').first().click()
  await el('#settings').click()
  await shot('settings')
  await button('Save')
  assert.deepEqual(errors,[])
  console.log('UI, auto replies, reset, room persistence, notes, fallback passed')
} finally { await app?.close();server.close() }

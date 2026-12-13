// End-to-end local model tests with synthetic data, no screen or microphone access.
import {_electron as electron} from 'playwright-core'
import {mkdtemp} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import {isolatedStore} from './profile.mjs'

const profile=await mkdtemp(path.join(tmpdir(),'echo-practice-'))
const app=await electron.launch({
  executablePath:path.resolve(process.env.ECHO_OUTPUT||'artifacts','ECHO-darwin-arm64/ECHO.app/Contents/MacOS/ECHO'),
  args:['--user-data-dir='+profile],timeout:20000
})
try{
  const page=await app.firstWindow()
  await isolatedStore(app)
  page.setDefaultTimeout(30000)
  const el=css=>page.locator(css)
  const rooms=el('.room')
  const begin=async i=>{
    await rooms.nth(i).click()
    await el('#capture').uncheck()
    await el('#go').click()
    await el('#prompt').waitFor()
  }
  const ask=async(input,re)=>{
    const start=Date.now()
    await el('#prompt').fill(input)
    await el('#send').click()
    await page.waitForFunction(()=>document.querySelector('#prompt').value==='' && !document.querySelector('#send').disabled)
    const response=await el('.spoken').innerText()
    console.log(Date.now()-start,response)
    assert.match(response,re)
  }
  const finish=async()=>{
    await el('#end').click()
    await el('.details article').first().waitFor()
    await page.waitForFunction(()=>!document.querySelector('.room').disabled)
  }
  await el('#documents').click()
  await el('.modal textarea').first().fill('Maya. I led QA for Northwind. I reduced pipeline time by 37 percent using Pytest and parallel execution.')
  await el('.modal .row button').first().click()
  await begin(0)
  await ask('How did you speed up testing?',/parallel|37|pytest/i)
  await ask('What percent did you save?',/37/)
  await ask('A test suite ran 200 tests with 14 failing. What percent passed?',/93%/)
  await finish()
  await begin(1)
  await ask('Сколько будет 12 умножить на 11?',/132|сто тридцать два/)
  await ask('Как вычислить долю успешных проверок, если 3 из 60 провалились?',/95/)
  await finish()
  await begin(2)
  const id=await page.evaluate(async()=>(await window.assistant.load()).session.rooms[2].sessions[0].id)
  for(const [source,text] of [
    ['system','Решили выпустить версию в пятницу. Мария отвечает за тесты до четверга.'],
    ['mic','Остаётся открытый вопрос с бюджетом.'],
    ['system','Кто отвечает за тесты?']
  ])await app.evaluate(({BrowserWindow},event)=>BrowserWindow.getAllWindows()[0].webContents.send('local:event',event),{type:'line',source,text,session:id})
  await el('.model').waitFor()
  await page.waitForFunction(()=>!document.querySelector('#send').disabled)
  const reply=await el('.spoken').innerText()
  console.log('auto',reply)
  assert.match(reply,/Мари/)
  await finish()
  const notes=await el('.details article').first().innerText()
  console.log('notes',notes)
  assert.match(notes,/Мари/)
  assert.match(notes,/четвер/)
  assert.match(notes,/пятниц/)
  assert.match(notes,/бюджет/)
  assert.doesNotMatch(notes,/Northwind|37%|Pytest/i)
}finally{await app.close()}

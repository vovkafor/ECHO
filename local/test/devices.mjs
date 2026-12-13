import {isolatedStore} from './profile.mjs'
import {_electron as electron} from 'playwright-core'
import {mkdtemp,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {setTimeout as sleep} from 'node:timers/promises'
import assert from 'node:assert/strict'
const exec=promisify(execFile)
const profile=await mkdtemp(path.join(tmpdir(),'echo-capture-'))
const app=await electron.launch({
  executablePath:path.resolve(process.env.ECHO_OUTPUT||'artifacts','ECHO-darwin-arm64/ECHO.app/Contents/MacOS/ECHO'),
  args:['--user-data-dir='+profile],timeout:20000
})
try {
  app.on('console',msg=>{if(/chunk.*bytes|Detected sample rate/i.test(msg.text()))console.log(msg.text().match(/(?:Chunk|Emitting chunk|Detected sample rate)[^\n]{1,42}/i)?.[0])})
  const page=await app.firstWindow()
  await isolatedStore(app)
  page.setDefaultTimeout(10000)
  await page.locator('#documents').click()
  await page.locator('.modal textarea').first().waitFor()
  const test=async fn=>app.evaluate(fn)
  const fixture='ECHO Test 7349'
  const txt=path.join(profile,'fixture.txt')
  await writeFile(txt,fixture)
  await writeFile(txt+'.md',fixture)
  for(const ext of ['rtf','docx']) await exec('/usr/bin/textutil',['-convert',ext,'-output',txt+'.'+ext,txt])
  const pdf=await test(async({BrowserWindow})=>{
    const win=new BrowserWindow({show:false,webPreferences:{sandbox:true}})
    await win.loadURL('data:text/html,<h1>ECHO Test 7349</h1>')
    const data=await win.webContents.printToPDF({})
    win.destroy()
    return data.toString('base64')
  })
  await writeFile(txt+'.pdf',Buffer.from(pdf,'base64'))
  for(const ext of ['','.md','.rtf','.docx','.pdf']){
    await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({filePaths:[file]})},txt+ext)
    const field=page.locator('.modal textarea').first()
    await field.fill('')
    await page.getByRole('button',{name:'Из файла'}).first().click()
    await page.waitForFunction(()=>document.querySelector('.modal textarea').value.length>0)
    assert.equal((await field.inputValue()).trim(),fixture)
    console.log('PASS import',ext||'.txt')
  }
  if(process.argv.includes('--devices')){
    // Never persist or print any live audio, OCR output or desktop pixels.
    await page.locator('.modal textarea').first().fill('')
    await test(async({BrowserWindow,screen})=>{
      const {x,y}=screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
      const win=new BrowserWindow({x:x+50,y:y+60,width:780,height:390,alwaysOnTop:true,webPreferences:{sandbox:true}})
      await win.loadURL('data:text/html,<h1>ECHO Test 7349</h1>')
      win.setAlwaysOnTop(true,'screen-saver')
      win.show()
    })
    await sleep(800)
    const started=Date.now()
    const screen = await page.evaluate(async()=>{
      try{
        const text=await window.assistant.capture('screen')
        return {read:!!text,fixture:text.includes('7349')}
      }catch{return {read:false}}
    })
    console.log('OCR',screen,Date.now()-started,'ms')
    await test(({BrowserWindow})=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().startsWith('data:'))?.destroy())
    assert.ok(screen.fixture,'No OCR match on the test window')
  }
}finally{await app.close()}

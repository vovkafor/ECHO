import {_electron as electron} from 'playwright-core'
import {mkdtemp,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
const profile=await mkdtemp(path.join(tmpdir(),'echo-vision-'))
const animal=path.join(profile,'photo.png')
execFileSync('/usr/bin/sips',['-s','format','png','/Library/User Pictures/Animals/Zebra.heic','--out',animal])
const app=await electron.launch({
  executablePath:path.resolve('artifacts/ECHO-darwin-arm64/ECHO.app/Contents/MacOS/ECHO'),
  args:['--user-data-dir='+profile],timeout:20000
})
try {
  const page=await app.firstWindow()
  page.setDefaultTimeout(15000)
  await page.getByRole('button',{name:'Начать',exact:true}).click()
  let i=0
  async function ask(q,expected) {
    await page.getByAltText('Снимок').waitFor()
    const field=page.locator('.composer textarea')
    await field.fill(q)
    const t=Date.now()
    await field.press('Enter')
    const card=page.locator('article').nth(i++)
    await card.locator('button').waitFor({timeout:95000})
    const text=await card.locator('.ai-response-card').innerText()
    assert.match(await card.locator('small').innerText(),/ollama · qwen3-vl:4b/)
    assert.equal(await page.getByAltText('Снимок').count(),0)
    console.log('vision',Date.now()-t,'ms',expected.test(text)?'PASS':'REVIEW')
    assert.ok(expected.test(text))
  }
  for (const [file,q,re] of [[path.resolve('cube.png'),'Какой формы внешний контур логотипа? Назови многоугольник одним словом.',/шестиуголь|гексагон|hexagon/i],[animal,'Какое животное на фото? Одно слово.',/зебр/i]]) {
    await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({filePaths:[file]})},file)
    await page.getByTitle('Открыть фото').click()
    await ask(q,re)
  }
  if (process.argv.includes('--devices')) {
    // Cover the entire display with a known fixture before capturing. Do not save the screen.
    await app.evaluate(async({BrowserWindow,screen},data)=>{
      const bounds=screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).bounds
      const win=new BrowserWindow({...bounds,frame:false,enableLargerThanScreen:true,webPreferences:{sandbox:true}})
      await win.loadURL('data:text/html,<body style="display:grid;place-items:center;margin:0;height:100vh"><img style="height:90vh" src="data:image/png;base64,'+data+'">')
      win.setAlwaysOnTop(true,'screen-saver')
      win.show()
    },(await readFile(animal)).toString('base64'))
    await page.waitForTimeout(650)
    try {
      await page.evaluate(()=>document.querySelector('[title^="Снимок экрана"]').click())
      await page.getByAltText('Снимок').waitFor()
    } finally {
      await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().startsWith('data:'))?.destroy())
    }
    await ask('Какое животное в центре экрана? Ответь одним словом.',/зебр/i)
  }
}finally{await app.close()}

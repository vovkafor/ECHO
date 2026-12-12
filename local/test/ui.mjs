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
    executablePath:path.resolve(packaged ? 'artifacts/ECHO-darwin-arm64/ECHO.app/Contents/MacOS/ECHO' : 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),
    args:[...packaged ? [] : ['out'],'--user-data-dir='+profile],timeout:15000
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(6000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  const button = name=>page.getByRole('button',{name,exact:true}).click()
  const shot = async name=>{
    await page.waitForTimeout(420)
    if (await page.locator('.overlay-root').count()) {
      const rect = await page.locator('.overlay-root').boundingBox()
      assert.equal(rect.y,0,name+' top')
      assert.ok(rect.height <= 1+await page.evaluate(()=>innerHeight),name+' clipped')
    }
    assert.doesNotMatch(await page.locator('body').innerText(),/natively|glasscube/i)
    await page.screenshot({path:path.join(profile,name+'.png'),scale:'css',omitBackground:true})
  }
  console.log(profile)
  await page.getByRole('heading',{name:'ECHO',exact:true}).waitFor()
  await page.evaluate(()=>document.fonts.ready)
  assert.ok(await page.evaluate(()=>document.fonts.check('600 40px Unbounded')))
  const planned=page.getByRole('button',{name:/Полная расшифровка/})
  assert.ok(await planned.isDisabled())
  await page.getByText('Coming soon').waitFor()
  assert.doesNotMatch(await page.locator('body').innerText(),/My ECHO|Profile Intelligence|Meeting modes/i)
  await shot('dashboard')
  await page.locator('.echo-later').focus()
  await shot('soon')
  await page.keyboard.press('Tab')
  const size=await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].getBounds())
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(780,520))
  await shot('small')
  assert.ok(await page.locator('.echo-records').evaluate(e=>e.scrollWidth<=e.clientWidth && e.scrollHeight<=e.clientHeight+1))
  await app.evaluate(({BrowserWindow},size)=>BrowserWindow.getAllWindows()[0].setBounds(size),size)
  await page.getByRole('switch').click()
  assert.equal(await page.getByRole('switch').getAttribute('aria-checked'),'true')
  await page.getByRole('switch').click()
  await button('CV и вакансия')
  await page.locator('.pair textarea').first().waitFor()
  await button('Close')
  await page.getByRole('button',{name:'Начать',exact:true}).click()
  await page.locator('.composer').waitFor()
  assert.equal(await page.locator('.tools select option').count(),7)
  const check = async () => {
    const text = await page.locator('body').innerText()
    assert.doesNotMatch(text,/upgrade|license|trial|subscription|billing|платный|подписк|(^| )опрос/i)
    assert.equal(await page.evaluate(()=>document.body.scrollWidth>innerWidth),false)
  }
  await check()
  await shot('overlay')
  console.log('overlay',page.viewportSize(),await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].getBounds()))
  await button('Hide')
  await shot('collapsed')
  assert.equal(await page.evaluate(()=>innerWidth),180)
  await button('Show')
  await button('Контекст')
  await shot('context')
  await button('Свернуть')
  await button('CV и вакансия')
  await check()
  await shot('career')
  await button('Сравнить')
  await page.locator('aside').filter({hasText:'Добавьте текст CV'}).waitFor()
  await page.getByRole('dialog').getByRole('button',{name:'Настройки'}).click()
  await shot('settings')
  await check()
  await page.locator('select').first().selectOption('compatible')
  await page.getByLabel('Порт').fill(String(server.address().port))
  await page.getByLabel('Модели в порядке').fill('missing, fallback')
  await button('Сохранить настройки')
  await page.getByPlaceholder(/Спросить/).fill('Тест')
  await page.getByPlaceholder(/Спросить/).press('Enter')
  await page.getByText('Проверка пройдена').waitFor()
  await page.locator('article').getByText('compatible · mock-local').waitFor()
  await page.locator('summary').click()
  await page.getByText(/HTTP 429/).waitFor()
  await page.getByAltText('ECHO',{exact:true}).click()
  await page.getByRole('heading',{name:'ECHO',exact:true}).waitFor()
  await page.getByText('Продолжить').waitFor()
  await shot('history')
  await page.reload()
  await page.getByRole('button',{name:'Начать',exact:true}).click()
  await page.locator('footer span').filter({hasText:'missing'}).waitFor()
  // Intercept the entire transport inside this isolated test process. No external requests.
  await app.evaluate(()=>{
    process.env.OPENAI_API_KEY = 'test-only'
    globalThis.fetch = async (url,options)=>{
      if(url.startsWith('http://127.0.0.1:')) return new Response('',{status:503})
      if(url!=='https://api.openai.com/v1/chat/completions' ||
         options.headers.Authorization !== 'Bearer test-only' ||
         JSON.parse(options.body).model !== 'demo') throw Error('Unexpected request')
      const content=options.body.includes('long-response-test')
        ? '```js\n'+'const example = 42;\n'.repeat(50)+'```' : 'Ответ тестового сервера'
      const packet = {model:'simulated',choices:[{delta:{content},finish_reason:'stop'}]}
      return new Response('data: '+JSON.stringify(packet)+'\n\ndata: [DONE]\n')
    }
  })
  await button('Настройки')
  await page.getByRole('checkbox').check()
  await page.getByLabel('Цепочка провайдер/модель').fill('openai/demo')
  await button('Сохранить настройки')
  await page.getByPlaceholder(/Спросить/).fill('Проверка резерва')
  await page.getByPlaceholder(/Спросить/).press('Enter')
  await page.getByText('Ответ тестового сервера').waitFor()
  await page.locator('article').getByText('openai · simulated').waitFor()
  await shot('simulated')
  await page.getByAltText('ECHO',{exact:true}).click()
  await button('Выбрать режим')
  await shot('modes')
  await button('Close')
  await page.getByPlaceholder('Найти запись или спросить ECHO').first().click()
  const search=page.getByPlaceholder('Найти запись или спросить ECHO')
  await search.fill('Вопрос из поиска')
  await shot('search')
  await search.press('Enter')
  await page.locator('article').nth(1).locator('small').getByText('openai · simulated').waitFor()
  await shot('result')
  assert.equal(await page.locator('article').count(),2,'one card per submitted query')
  await page.locator('article').last().getByText('Вопрос из поиска').waitFor()
  await check()
  await page.locator('.composer textarea').fill('long-response-test')
  await page.locator('.composer textarea').press('Enter')
  await page.locator('article pre').waitFor()
  await shot('wide')
  assert.equal(await page.evaluate(()=>innerWidth),780)
  assert.ok(await page.locator('.output').evaluate(el=>el.scrollHeight>el.clientHeight))
  await button('Контекст')
  await shot('wide-context')
  assert.ok(await page.locator('.output').evaluate(el=>{
    const view=el.getBoundingClientRect()
    const code=el.querySelector('pre').getBoundingClientRect()
    return code.top>=view.top && code.top<view.bottom
  }),'latest answer should be visible')
  await check()
  assert.deepEqual(errors,[])
  console.log('PASS',profile)
} finally {
  await app?.close()
  server.close()
}

import {codexReply,codexAvailable} from './codex.mjs'
import {partnerTask} from './partner.mjs'
import {startUpdates} from './update.mjs'
import {recorder} from './recorder.mjs'
import {liveTask, instantReply, liveProvider} from './live.mjs'
import {app, BrowserWindow, ipcMain, safeStorage, Menu, screen, shell, systemPreferences} from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {answer, defaults, routes, providers, warm} from './router.mjs'
import {capture, record, stopAudio} from './capture.mjs'
import {task,restoreDeadlines} from './tasks.mjs'
import {modes} from './modes.mjs'

app.setName('ECHO')
const root = app.commandLine.getSwitchValue('user-data-dir') || path.join(app.getPath('appData'), app.getName())
app.setPath('userData',root)
const url = pathToFileURL(path.join(__dirname,'index.html')).href
let secondary, win, active, fixture
const send = payload => {
  if (win && !win.isDestroyed()) win.webContents.send('local:event',payload)
}
const meeting=recorder(root,send)
const file = name => path.join(root,name+'.json')
function read(name, fallback) {
  if (!fs.existsSync(file(name))) return fallback
  return JSON.parse(fs.readFileSync(file(name),'utf8'))
}
function write(name, value) {
  const temp = file(name)+'.tmp'
  fs.writeFileSync(temp,JSON.stringify(value),{mode:0o600})
  fs.renameSync(temp,file(name))
}

const encrypt = value => {
  if (!safeStorage.isEncryptionAvailable()) throw Error('Недоступно шифрование Keychain')
  return safeStorage.encryptString(value).toString('base64')
}
const decrypt = value => safeStorage.decryptString(Buffer.from(value,'base64'))
function settings() {
  const {config,keys} = read('router',{config:defaults,keys:{}})
  return {codexAvailable,hasDemo:fs.existsSync(path.join(__dirname,'demo.mp4')),config:{...defaults,...config},hasKeys:Object.keys(providers).filter(k=>keys[k] || process.env[providers[k][1]])}
}

let floating = false, launcherBounds, overlayBounds, protectedContent = false
function layout({overlay, height, wide, privacy, folded}) {
  if (protectedContent !== !!privacy) {
    protectedContent = !!privacy
    win.setContentProtection(protectedContent)
  }
  const bounds = win.getBounds()
  const switching = !!overlay !== floating
  if (switching) {
    if (overlay) launcherBounds = bounds
    else overlayBounds = bounds
    floating = !!overlay
    win.setMinimumSize(1,1)
    win.setWindowButtonVisibility(!floating)
    win.setAlwaysOnTop(floating, 'floating')
    win.setVisibleOnAllWorkspaces(floating,{visibleOnFullScreen:floating})
    win.setResizable(!floating)
    if (!floating) {
      win.setBounds(launcherBounds)
      win.setMinimumSize(780,520)
      return
    }
  }
  if (!floating) return
  const anchor = switching ? overlayBounds : bounds
  const area = screen.getDisplayMatching(anchor || launcherBounds).workArea
  const width = Math.min(area.width,folded ? 248 : wide ? 780 : 600)
  const h = Math.min(area.height,Math.max(42,Math.ceil(Number(height) || 200)))
  const cx = anchor ? anchor.x + anchor.width/2 : area.x + area.width/2
  const x = Math.max(area.x,Math.min(Math.round(cx-width/2),area.x+area.width-width))
  const y = Math.max(area.y,Math.min(anchor?.y ?? area.y+14,area.y+area.height-h))
  win.setBounds({x,y,width,height:h})
}

const handlers = {
  begin:data=>{
    if(app.commandLine.hasSwitch('echo-fixture')&&(!fixture||fixture.isDestroyed()))throw Error('Missing test window')
    const check=app.commandLine.getSwitchValue('echo-test-window-id')
    if(app.commandLine.hasSwitch('echo-test-window-id')&&(!/^\d+$/.test(check)||!app.commandLine.hasSwitch('user-data-dir')))
      throw Error('Invalid test window')
    void warm(settings().config).catch(()=>{})
    return meeting.begin(data,win,fixture,check)
  },
  end:meeting.end,video:meeting.video,
  screenAccess:()=>systemPreferences.getMediaAccessStatus('screen')==='granted',
  screenSettings:()=>shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'),
  layout,
  load() {
    const options = {...settings(),modes:Object.keys(modes)}
    try {
      const saved = read('rooms',null) ?? read('session',null)
      return {...options,session:saved ? JSON.parse(decrypt(saved)) : {}}
    } catch {
      return {...options,session:{},notice:'Сохранённая сессия недоступна. Проверьте Связку ключей, прежде чем перезаписывать данные.'}
    }
  },
  save({config,keys}) {
    const clean = Object.fromEntries(Object.keys(defaults).map(k=>[k,config[k]]))
    routes(clean)
    routes({...clean,engine:'ollama',local:clean.vision,cloud:false})
    const stored = read('router',{keys:{}}).keys
    for (const name of Object.keys(providers)) {
      if (keys[name] === null) delete stored[name]
      else if (keys[name]?.trim()) stored[name] = encrypt(keys[name].trim())
    }
    write('router',{config:clean,keys:stored})
    return settings()
  },
  store(data) {
    if (data === null) fs.rmSync(file('rooms'),{force:true})
    else write('rooms',encrypt(JSON.stringify(data)))
  },
  async codex(data){
    secondary?.abort()
    if(!data)return
    const job=secondary=new AbortController()
    try{return await codexReply(data,job.signal)}
    finally{if(secondary===job)secondary=null}
  },
  async run(data) {
    if (active) throw Error('Дождитесь ответа или остановите генерацию')
    const {config,keys} = read('router',{config:defaults,keys:{}})
    const mode = Object.hasOwn(modes,data.mode) && modes[data.mode]
    if (!mode && !data.live) throw Error('Выберите режим')
    if(data.live&&data.frameSession)data.image=meeting.frame(data.frameSession)
    const provider=liveProvider(data)
    const computed=!provider.openaiOnly&&!data.partner&&data.live&&instantReply(data)
    if(computed)return {text:computed,source:"ECHO",private:true,failures:[]}
    const request = data.partner ? partnerTask(data) : data.live ? liveTask(data) : task(data,mode)
    if(data.live && data.context && !request.format)request.format=text=>restoreDeadlines(text,data.context)
    let draft=''
    active = new AbortController()
    try {
      return await answer({...request,...provider,config,progress:event=>{
        if(event.start)draft=''
        if(request.preview&&event.delta){
          draft+=event.delta
          if(/\s/.test(event.delta))send({preview:request.preview(draft),requestId:data.requestId})
        }else if(!request.buffered||!event.delta)send({...event,requestId:data.requestId})
      },signal:active.signal,
        keyFor:name=> keys[name] ? decrypt(keys[name]) : process.env[providers[name][1]]})
    } finally { active = null }
  },
  stop:()=>active?.abort(),
  record:source=>record(source,settings().config.language,send),
  capture:source=>capture(source,win),
  hide:()=>win.hide(),
  quit:()=>app.quit()
}

function register() {
  for (const [name,fn] of Object.entries(handlers)) ipcMain.handle('local:'+name, (e,arg)=>{
    if (e.sender !== win.webContents || e.senderFrame?.url !== url || e.senderFrame !== win.webContents.mainFrame)
      throw Error('Недопустимый источник IPC')
    return fn(arg)
  })
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {label:'ECHO',submenu:[{role:'quit'}]},
    {role:'editMenu'}
  ]))
}

app.whenReady().then(async()=>{
  win = new BrowserWindow({
    titleBarStyle:'hiddenInset',trafficLightPosition:{x:19,y:23},
    width:1200,height:800,minWidth:780,minHeight:520,
    transparent:true,backgroundColor:'#00000000',hasShadow:false,show:false,
    webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,preload:path.join(__dirname,'preload.cjs')}
  })
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  win.webContents.on('will-navigate',e=>e.preventDefault())
  let closing=false
  win.on('close',event=>{
    if(!meeting.active)return
    event.preventDefault()
    if(closing)return
    closing=true
    active?.abort();secondary?.abort()
    void meeting.end().finally(()=>win.close())
  })
  if(app.commandLine.hasSwitch('echo-fixture')&&app.commandLine.hasSwitch('user-data-dir')){
    fixture=new BrowserWindow({width:740,height:380,show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}})
    await fixture.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(
      '<title>ECHO Test</title><body style="margin:0;background:#123765;color:white;display:grid;place-items:center;font:36px system-ui;height:100vh">What is the capital of France?</body>'))
    fixture.showInactive()
    win.once('closed',()=>fixture?.destroy())
  }
  register()
  startUpdates(app,()=>meeting.active||!!active)
  await win.loadURL(url)
  void warm(settings().config).catch(()=>{})
  win.show()
})
app.on('activate',()=>win?.show())
app.on('window-all-closed',()=>app.quit())
app.on('before-quit',()=>{
  active?.abort();secondary?.abort()

  void stopAudio()
})

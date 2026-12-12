import {app, BrowserWindow, globalShortcut, ipcMain, safeStorage, Menu, screen} from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {answer, defaults, routes, providers, warm} from './router.mjs'
import {capture, record, stopAudio} from './capture.mjs'
import {task} from './tasks.mjs'
import {modes} from './modes.mjs'

app.setName('ECHO')
const root = app.commandLine.getSwitchValue('user-data-dir') || path.join(app.getPath('appData'), app.getName())
app.setPath('userData',root)
const url = pathToFileURL(path.join(__dirname,'index.html')).href
let win, active
const send = payload => {
  if (win && !win.isDestroyed()) win.webContents.send('local:event',payload)
}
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
  return {config:{...defaults,...config},hasKeys:Object.keys(providers).filter(k=>keys[k] || process.env[providers[k][1]])}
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
  const width = Math.min(area.width,folded ? 180 : wide ? 780 : 600)
  const h = Math.min(area.height,Math.max(42,Math.ceil(Number(height) || 200)))
  const cx = anchor ? anchor.x + anchor.width/2 : area.x + area.width/2
  const x = Math.max(area.x,Math.min(Math.round(cx-width/2),area.x+area.width-width))
  const y = Math.max(area.y,Math.min(anchor?.y ?? area.y+14,area.y+area.height-h))
  win.setBounds({x,y,width,height:h})
}

const handlers = {
  layout,
  load() {
    const options = {...settings(),modes:Object.keys(modes)}
    try {
      const saved = read('session',null)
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
    if (data === null) fs.rmSync(file('session'),{force:true})
    else write('session',encrypt(JSON.stringify(data)))
  },
  async run(data) {
    if (active) throw Error('Дождитесь ответа или остановите генерацию')
    const {config,keys} = read('router',{config:defaults,keys:{}})
    const mode = Object.hasOwn(modes,data.mode) && modes[data.mode]
    if (!mode) throw Error('Выберите режим')
    const request = task(data,mode)
    active = new AbortController()
    try {
      return await answer({...request,config,progress:event=>send({...event,requestId:data.requestId}),signal:active.signal,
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
  const toggle = () => win.isVisible() ? win.hide() : win.show()
  const shortcuts = [
    ['Command+Shift+Space',toggle],
    ['Command+Shift+J',()=>{win.show();send({shortcut:'job'})}],
    ['Command+Shift+U',()=>{win.show();send({shortcut:'cv'})}]
  ]
  const missed = shortcuts.filter(([key,fn])=>!globalShortcut.register(key,fn))
  if (missed.length) win.webContents.once('did-finish-load',()=>send({notice:'Заняты сочетания '+missed.map(s=>s[0]).join(', ')}))
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {label:'ECHO',submenu:[{label:'Показать оверлей',click:()=>win.show()},{role:'quit'}]},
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
  register()
  await win.loadURL(url)
  void warm(settings().config).catch(()=>{})
  win.show()
})
app.on('activate',()=>win?.show())
app.on('window-all-closed',()=>app.quit())
app.on('before-quit',()=>{
  active?.abort()
  globalShortcut.unregisterAll()
  void stopAudio()
})

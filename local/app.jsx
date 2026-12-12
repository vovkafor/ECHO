import React, {useState, useEffect, useLayoutEffect, useRef} from 'react'
import {createRoot} from 'react-dom/client'
import Markdown from 'react-markdown'
import gfm from 'remark-gfm'
import {Camera, ImagePlus, ArrowRight, AudioLines, Check, ChevronDown, Clipboard, Copy, FileUp, MessageSquare, Mic, Monitor, Save, SlidersHorizontal, Square, Trash2, X, RefreshCw, Pencil, HelpCircle, Zap, LayoutGrid, FlaskConical, UserSearch, Keyboard, Info, ScanText} from 'lucide-react'
import {motion} from 'framer-motion'
import TopPill from '../src/components/ui/TopPill'
import RollingTranscript from '../src/components/ui/RollingTranscript'
import {getOverlayAppearance} from '../src/lib/overlayAppearance'
import cube from './cube.png'
function BrandIcon({size=21}) {
  return <img src={cube} alt="" width={size} height={size} className="rounded-md"/>
}
import Launcher from './Launcher'

const api = window.assistant
const empty = {cv:'',interviewNotes:'',job:'',context:'',custom:'',mode:'Ассистент',history:[],results:[]}
const labels = {ask:'Спросить',clarify:'Прояснить',summary:'Конспект',reply:'Что ответить',follow:'Уточнить',cv:'Разбор CV',job:'Анализ вакансии',match:'Сравнить'}
const errorText = e => e.message.replace(/^Error invoking remote method .*?: Error: /,'')
function Settings({initial, onSave}) {
  const [draft,set] = useState(initial.config)
  const [keys,setKeys] = useState({})
  const field = (name,title,type='text') => <label>{title}
    <input type={type} value={draft[name]} onChange={e=>set({...draft,[name]:type==='number'? Number(e.target.value):e.target.value})}/>
  </label>
  return <div className="scroll settings">
    <h2>Модели на Mac</h2>
    <div className="grid">
      <label>Сервер<select value={draft.engine} onChange={e=>{
        const engine = e.target.value
        set({...draft,engine,port:engine === 'ollama'?11434:1234})
      }}><option value="ollama">Ollama</option><option value="compatible">OpenAI-совместимый</option></select></label>
      {field('port','Порт 127.0.0.1','number')}
      {field('timeout','На попытку, сек.','number')}
    </div>
    {field('local','Модели в порядке запуска, через запятую')}
    {field('vision','Изображения · локальная Ollama')}
    <p>Снимки и фото обрабатываются на Mac. Изображение прикрепляется к одному вопросу.</p>
    <p>При сбое запрос повторяется с начала на следующей модели. Порядок слева направо.</p>
    <label>Язык распознавания речи<select value={draft.language} onChange={e=>set({...draft,language:e.target.value})}>
      {['ru-RU','en-US','it-IT','uk-UA','fr-FR','es-ES','de-DE'].map(l=><option key={l}>{l}</option>)}</select></label>
    <hr/>
    <label className="row"><input type="checkbox" checked={draft.cloud} onChange={e=>set({...draft,cloud:e.target.checked})}/>Разрешить облачный резерв</label>
    <p>После сбоя всех локальных моделей запрос и его контекст, включая тексты документов, могут уйти провайдерам. Возможны расходы по вашему ключу.</p>
    {draft.cloud && <>
      {field('backups','Цепочка провайдер/модель, через запятую')}
      {field('remoteTimeout','На облачную попытку, сек.','number')}
      {['openrouter','groq','openai'].map(name=><label key={name}>{name}
        <div className="row"><input type="password" autoComplete="off" value={keys[name]??''}
          placeholder={keys[name]===null?'Будет удалён из настроек':initial.hasKeys.includes(name)?'Ключ подключён':'API-ключ'}
          onChange={e=>setKeys({...keys,[name]:e.target.value})}/>
          <button title="Удалить сохранённый ключ" onClick={()=>setKeys({...keys,[name]:null})}><Trash2/></button></div></label>)}
    </>}
    <button className="primary" onClick={()=>onSave({config:draft,keys})}><Check/>Сохранить настройки</button>
    <hr/><p>ECHO · 2.7.0 · AGPLv3<br/>⌘ ⇧ Space — скрыть или показать. ⌘ ⇧ U — CV из буфера. ⌘ ⇧ J — вакансия из буфера.</p>
  </div>
}

function App(){
  const [info,setInfo] = useState()
  const [tab,setTab] = useState('chat')
  const [session,setSession] = useState(empty)
  const [image,attach] = useState('')
  const [input,setInput] = useState('')
  const [notice,setNotice] = useState('')
  const [busy,setBusy] = useState(false)
  const [stream,setStream] = useState(null)
  const [audio,setAudio] = useState('')
  const [expanded,setExpanded] = useState(false)
  const [active,setActive] = useState(false)
  const [floating,setFloating] = useState(false)
  const [folded,fold] = useState(false)
  const [detail,selectDetail] = useState(null)
  const [privacy,setPrivacy] = useState(false)
  const [opacity,setOpacity] = useState(()=>Number(localStorage.getItem('overlayOpacity')) || .8)
  const shell = useRef()
  const overlay = floating && tab==='chat'
  const appearance = getOverlayAppearance(opacity,'dark')
  const wide = !!(stream?.text || session.history.at(-1)?.text)?.includes('```')
  const [pending,setPending] = useState(false)
  const [cancelled,setCancelled] = useState(false)
  const speech = useRef({})
  const output = useRef()
  const activeRequest = useRef(null)
  const chat = tab === 'chat'
  const group = chat ? 'history':'results'
  const change = patch=>setSession(old=>({...old,...('cv' in patch ? {interviewNotes:''}:{}),...patch}))
  async function capture(source,key) {
    setNotice('')
    try {
      const text = await api.capture(source)
      if (!text) return
      if (key==='image') {attach(text);setExpanded(false);return}
      setSession(old=>({...old,...(key==='cv'?{interviewNotes:''}:{}),[key]:[old[key],text].filter(Boolean).join('\n')}))
      setExpanded(true)
    } catch(e){setNotice(errorText(e))}
  }
  useEffect(()=>{
    api.load().then(data=>{
      if (data.notice) setNotice(data.notice)
      setInfo(data)
      change(data.session)
    }).catch(e=>setNotice(errorText(e)))
    return api.subscribe(e=>{
      if (e.shortcut) {
        setTab('career')
        fold(false)
        capture('clipboard',e.shortcut)
      }
      if (e.notice || e.audioError) setNotice(e.notice || e.audioError)
      if (e.audioEnded || e.audioError) setAudio('')
      if (e.speech) {
        const last = speech.current[e.id]
        const value = (e.source==='mic'?'Микрофон · ':'Система · ')+e.speech
        speech.current[e.id] = value
        setSession(old=>({...old,context:last && old.context.endsWith(last)
          ? old.context.slice(0,-last.length)+value : [old.context,value].filter(Boolean).join('\n')}))
      }
      // IPC progress can arrive after the final invoke result, especially on fast responses.
      if (!e.requestId || e.requestId !== activeRequest.current) return
      if (e.start) setStream({source:e.start,text:''})
      if (e.failure) setStream({source:e.failure,text:''})
      if (e.delta) setStream(old=>old && {...old,text:old.text+e.delta})
    })
  },[])
  useEffect(()=>{
    if (output.current && stream) output.current.scrollTop = output.current.scrollHeight
  },[stream])
  // Measure only after React has committed the final card. Scrolling the page
  // itself would move the top pill while Electron resizes the window.
  useLayoutEffect(()=>{
    const list = output.current
    if (!busy && list?.lastElementChild) {
      list.scrollTop += list.lastElementChild.getBoundingClientRect().top-list.getBoundingClientRect().top-6
    }
  },[session[group].length,tab,busy,folded,overlay,wide])
  async function run(action,query=input) {
    const started = Date.now()
    if (activeRequest.current) return
    activeRequest.current = crypto.randomUUID()
    setBusy(true);setCancelled(false);setNotice('');setExpanded(false)
    const question = action==='ask'? query || (image?'Изображение':'Контекст') : labels[action]
    try {
      const photo = overlay ? image : ''
      const result = await api.run({...session,action,input:query,image:photo,requestId:activeRequest.current})
      setSession(old=>({...old,[group]:[...old[group],{question,mode:session.mode,date:new Date().toISOString(),elapsed:Date.now()-started,...result}]}))
      if (photo) attach('')
      if (chat) setInput(old => old===query ? '' : old)
    } catch(e) {
      if (!/AbortError|aborted/i.test(e.message)) setNotice(errorText(e))
      setExpanded(true)
    } finally {activeRequest.current=null;setBusy(false);setStream(null)}
  }
  async function record(source) {
    if (pending) return
    setPending(true);setNotice('')
    try {await api.record(source);setAudio(source)}
    catch(e) {setAudio('');setNotice(errorText(e))}
    finally {setPending(false)}
  }
  async function save(settings) {
    try {
      const result = await api.save(settings)
      setInfo({...info,...result});setTab('chat');setNotice('Настройки сохранены')
    } catch(e){setNotice(errorText(e))}
  }
  async function store(clear) {
    try {
      await api.store(clear?null:session)
      if (clear) {attach('');setSession(empty);setInput('');setExpanded(false);setActive(false);setFloating(false);setTab('chat')}
      setNotice(clear?'Сессия удалена':'Сессия сохранена на этом Mac')
    }catch(e){setNotice(errorText(e))}
  }
  function editor(key,title,placeholder) {
    return <div className="editor">
      <div className="row"><b>{title}</b><small>{session[key].length || ''}</small><span/>
      {Object.entries({file:[FileUp,'Файл'],clipboard:[Clipboard,'Буфер'],screen:[Monitor,'Экран']}).map(([source,[Icon,name]])=>
        <button title={name} aria-label={name+' · '+title} key={source} onClick={()=>capture(source,key)}><Icon/></button>)}
      <button title="Очистить поле" onClick={()=>change({[key]:''})}><X/></button></div>
      <textarea value={session[key]} placeholder={placeholder} onChange={e=>change({[key]:e.target.value})}/>
    </div>
  }
  function open(name,item) {
    if (busy && name!=='detail') return
    if (name==='detail') selectDetail(item)
    setTab(name)
    setNotice('')
  }
  function start() {
    setActive(true)
    setFloating(true)
    setTab('chat')
    fold(false)
  }
  function home(end=false) {
    if(end){
      if(audio) void record('')
      if(busy) void api.stop()
      setActive(false)
    }
    attach('')
    setFloating(false)
    setTab('chat')
    fold(false)
  }
  function clear() {
    if (window.confirm('Очистить тексты, историю и сохранённую сессию?')) void store(true)
  }
  useLayoutEffect(()=>{
    if(!info) return
    const element = shell.current
    if(!overlay || !element) {
      api.layout({overlay:false,privacy})
      return
    }
    const resize=()=>api.layout({overlay:true,height:element.offsetHeight,wide,privacy,folded:folded&&!audio})
    resize()
    const observer=new ResizeObserver(resize)
    observer.observe(element)
    return ()=>observer.disconnect()
  },[overlay,folded,wide,!!info,privacy,!!audio])
  useEffect(()=>{
    const key = e=>{
      if (e.key==='Escape' && !busy) {
        if (!chat) setTab('chat')
        else if (overlay) expanded ? setExpanded(false) : fold(!folded)
      }
      if (overlay && e.metaKey && e.shiftKey && e.code==='KeyH') {
        e.preventDefault()
        fold(false)
        capture(e.altKey?'snapshot':'screen',e.altKey?'image':'context')
      }
    }
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  },[chat,overlay,expanded,folded,busy])
  useEffect(()=>{
    if(notice && /сохранен|сохранён|сохранена|удалена/i.test(notice)){
      const timer = setTimeout(()=>setNotice(''),3000)
      return ()=>clearTimeout(timer)
    }
  },[notice])
  if(!info) return <div className="bg-bg-primary text-white h-full p-12">{notice||'ECHO'}</div>
  const turns = tab==='detail'?[detail]:session[group]
  const status = notice && <aside className="row notice">{notice}<span/><button onClick={()=>setNotice('')}><X size={14}/></button></aside>
  const recording = audio && <button className="stop" onClick={()=>record('')}><Square size={11} fill="currentColor"/> {audio==='mic'?'Микрофон':'Система'} · Остановить</button>
  const cancel = busy && <button className="stop" disabled={cancelled} onClick={()=>{setCancelled(true);api.stop()}}><Square size={12}/>Остановить</button>
  const models = [...new Set(info.config.local.split(',').map(t=>t.trim()))]
  const results = (turns.length>0 || busy) && <div className="output no-drag selectable" ref={output}>
    {[...turns,...(stream?[stream]:[])].map((t,i)=><article key={i}>
      {t.question && <h3>{t.question}</h3>}
      <div className="row source"><small>{t.source}</small><span/>
        {t.question && <button title="Скопировать" onClick={()=>navigator.clipboard.writeText(t.text)}><Copy size={13}/></button>}</div>
      {!!t.failures?.length && <details><summary>Предыдущие попытки</summary>{t.failures.join('\n')}</details>}
      <div className="ai-response-card markdown-content">
        {t.text ? <Markdown remarkPlugins={[gfm]} skipHtml components={{a:({children})=><>{children}</>,img:()=>null}}>{t.text}</Markdown> : <p className="animate-pulse">•••</p>}
      </div>
    </article>)}
  </div>
  const actions = [['reply',Pencil,'What to answer?'],['clarify',MessageSquare,'Clarify'],['summary',RefreshCw,'Recap'],['follow',HelpCircle,'Follow Up Question'],['ask',Zap,'Answer']]
  const saveButton = <button className="tool-icon" title="Сохранить тексты и ответы на Mac" disabled={busy} onClick={()=>store(false)}><Save size={14}/></button>
  if (overlay) return <div ref={shell} style={{maxHeight:window.screen.availHeight}} data-interface-theme="default" className="overlay-root flex flex-col items-center gap-2 overlay-text-primary font-sans">
    <TopPill expanded={!folded} onToggle={()=>fold(!folded)} onLogoClick={()=>home()} onQuit={()=>home(true)} appearance={appearance}/>
    {recording}
    {!folded && <motion.div initial={{opacity:0,y:5}} animate={{opacity:1,y:0}} transition={{duration:.18}}
      className="relative w-full backdrop-blur-2xl border rounded-[24px] overflow-hidden flex flex-col draggable-area overlay-shell-surface overlay-text-primary" style={appearance.shellStyle}>
      {status}
      {(audio||session.context) && !expanded && <RollingTranscript text={session.context.split('\n').at(-1) || 'Listening…'} isActive={!!audio} surfaceStyle={appearance.transcriptStyle}/>}
      {expanded && <div className="context-box no-drag">
        {editor('context','Контекст','Текст, документ, речь или снимок экрана…')}
        <input placeholder="Свои инструкции для режима" value={session.custom} onChange={e=>change({custom:e.target.value})}/>
      </div>}
      {results}
      {image && <div className="row no-drag px-4 py-2 text-xs shrink-0">
        <img className="rounded-md h-10 w-16 object-contain" alt="Снимок" src={'data:image/jpeg;base64,'+image}/>
        <span>Изображение · только на Mac · для одного вопроса</span>
        <button title="Убрать изображение" disabled={busy} onClick={()=>attach('')}><X size={16}/></button>
      </div>}
      <div className="flex flex-nowrap justify-center items-center gap-1.5 px-4 py-3">
        {actions.map(([action,Icon,label])=><button key={action} aria-label={labels[action]} title={labels[action]}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium border transition-all active:scale-95 duration-200 interaction-base interaction-press whitespace-nowrap shrink-0 overlay-chip-surface overlay-text-interactive"
          style={appearance.chipStyle} disabled={busy} onClick={()=>run(action)}><Icon className="w-3 h-3 opacity-70"/>{label}</button>)}
      </div>
      <div className="p-3 pt-0">
        <div className="composer relative group">
          <textarea rows={1} data-testid="overlay-chat-input" aria-label="Спросить" placeholder="Спросить ассистента" value={input}
            className="w-full border focus:ring-1 rounded-xl pl-3 pr-10 py-2.5 focus:outline-none transition-all text-[13px] leading-relaxed overlay-input-surface"
            style={appearance.inputStyle} onChange={e=>setInput(e.target.value)} onKeyDown={e=>{
              if(e.key==='Enter' && !e.shiftKey && !e.nativeEvent.isComposing){e.preventDefault(); if(!e.repeat)run('ask')}
            }}/>
          {!input && <div className="absolute left-3 top-1/2 -translate-y-1/2 flex items-center gap-1.5 pointer-events-none text-[13px] overlay-text-muted">
            <span>Ask anything on screen or conversation, or</span>
            {['⌘','⇧','H'].map(k=><kbd key={k} className="px-1.5 py-0.5 rounded border text-[10px] min-w-[20px] text-center overlay-control-surface" style={appearance.controlStyle}>{k}</kbd>)}
            <span>for screen text</span>
          </div>}
          <span className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none opacity-30 text-[10px]">↵</span>
        </div>
        <footer className="flex items-center justify-between mt-3 px-0.5">
          <div className="flex items-center gap-1.5">
            <label className="model relative flex items-center gap-2 px-3 py-1.5 border rounded-lg text-xs font-medium w-[115px] overlay-control-surface overlay-text-interactive" style={appearance.controlStyle}>
              <span className="truncate min-w-0 flex-1">{models[0]}</span><ChevronDown size={14}/>
              <select title="Model" value={models[0]} disabled={busy} onChange={e=>{
                const first=e.target.value
                save({config:{...info.config,local:[first,...models.filter(id=>id!==first)].join(', ')},keys:{}})
              }}>{models.map(m=><option key={m}>{m}</option>)}</select>
            </label>
            <div className="w-px h-3 mx-1" style={appearance.dividerStyle}/>
            <button aria-label="Настройки" title="Settings" className="tool-icon" style={appearance.iconStyle} disabled={busy} onClick={()=>open('settings')}><SlidersHorizontal size={14}/></button>
            <button aria-label={expanded?'Свернуть':'Контекст'} title="Context" className={'tool-icon '+(expanded?'selected':'')} onClick={()=>setExpanded(!expanded)}><Clipboard size={14}/></button>
            <button title="Screen text · ⌘ ⇧ H" className="tool-icon" onClick={()=>capture('screen','context')}><ScanText size={14}/></button>
            <button title="Снимок экрана · ⌘ ⇧ ⌥ H" className="tool-icon" disabled={busy} onClick={()=>capture('snapshot','image')}><Camera size={15}/></button>
            <button title="Открыть фото" className="tool-icon" disabled={busy} onClick={()=>capture('photo','image')}><ImagePlus size={15}/></button>
            <button title="Микрофон" disabled={pending||!!audio} className="tool-icon" onClick={()=>record('mic')}><Mic size={14}/></button>
            <button title="Система" disabled={pending||!!audio} className="tool-icon" onClick={()=>record('system')}><AudioLines size={14}/></button>
            <button aria-label="CV и вакансия" title="Profile Intelligence" className="tool-icon" disabled={busy} onClick={()=>open('career')}><UserSearch size={14}/></button>
            {saveButton}
            <label className="tools tool-icon relative" title={session.mode}><LayoutGrid size={14}/>
              <select title="Meeting mode" value={session.mode} onChange={e=>change({mode:e.target.value})}>{info.modes.map(m=><option key={m}>{m}</option>)}</select>
            </label>
          </div>
          <div className="flex items-center gap-2">
            {!busy && <span className="badge text-[10px] overlay-text-muted">{image?'Vision':session.mode.includes('интервью')||session.mode==='Собеседование'?session.cv.trim()?'CV · Mac':'Нет CV':info.config.cloud?'Mac + облако':'Локально'}</span>}
            {busy?cancel:<button title="Send" disabled={!input.trim()&&!session.context.trim()&&!image} onClick={()=>run('ask')}
              className="w-7 h-7 rounded-full flex items-center justify-center interaction-base interaction-press bg-[#007AFF] text-white hover:bg-[#0071E3] disabled:bg-transparent"><ArrowRight size={14}/></button>}
          </div>
        </footer>
      </div>
    </motion.div>}
  </div>

  const pages = [['general',Monitor,'General'],['settings',FlaskConical,'AI Providers'],['modes',LayoutGrid,'Modes'],['career',UserSearch,'Profile Intelligence'],['keys',Keyboard,'Shortcuts'],['about',Info,'About']]
  return <>
    <Launcher model={models[0]} session={session} active={active} open={open} start={start} ask={query=>{if(!busy && query.trim()){start();run('ask',query)}}}
      privacy={privacy} setPrivacy={setPrivacy} audio={audio} stopAudio={()=>record('')} save={()=>store(false)} clear={clear} busy={busy} locked={!chat}/>
    {chat&&notice&&<div className="toast">{status}</div>}
    {tab!=='chat' && <div className="settings-scrim" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)setTab('chat')}}>
      <motion.div role="dialog" aria-modal="true" initial={{opacity:0,scale:.98}} animate={{opacity:1,scale:1}} className="flex w-full max-w-4xl h-[80vh] rounded-2xl border border-border-subtle shadow-2xl overflow-hidden relative">
        <div className="sidebar w-64 bg-bg-sidebar flex flex-col border-r border-border-subtle p-6">
          <h2 className="font-semibold text-gray-400 text-xs uppercase tracking-wider mb-2">Settings</h2>
          <nav className="space-y-1">{pages.map(([id,Icon,label])=><button key={id} disabled={busy} aria-label={id==='settings'?'Настройки':id==='career'?'CV и вакансия':label}
            className={'w-full text-left px-3 py-2 rounded-lg text-sm font-medium transition-colors flex items-center gap-3 '+(tab===id?'bg-bg-item-active text-text-primary':'text-text-secondary hover:text-text-primary hover:bg-bg-item-active/50')}
            onClick={()=>open(id)}><Icon size={16}/>{label}</button>)}</nav>
          <div className="mt-auto flex items-center text-text-secondary gap-2 text-xs"><BrandIcon/>ECHO {saveButton}</div>
        </div>
        <div className="panel flex flex-col flex-1 min-w-0 bg-bg-main">
          <div className="flex items-center gap-3 px-6 py-4 border-b border-white/5">
            <h2 className="text-lg font-semibold flex-1">{pages.find(([id])=>id===tab)?.[2] || 'Session'}</h2>
            {recording}
            <button aria-label="Close" className="tool-icon" disabled={busy} onClick={()=>setTab('chat')}><X size={18}/></button>
          </div>
          {status}
          {tab==='settings' && <Settings initial={info} onSave={save}/>}
          {tab==='general' && <div className="settings scroll">
            <h2>Overlay opacity</h2>
            <div className="row"><input type="range" min=".35" max="1" step=".01" value={opacity} onChange={e=>{setOpacity(+e.target.value);localStorage.setItem('overlayOpacity',e.target.value)}}/>{Math.round(opacity*100)}%</div>
            <div className="p-5 my-5 rounded-[24px] border text-sm" style={appearance.shellStyle}>Ask anything on screen or conversation</div>
            <button className="button" onClick={()=>setPrivacy(!privacy)}><Monitor size={15}/>{privacy?'Disable':'Enable'} screen capture protection</button>
            <p>Защита окна зависит от приложения для демонстрации экрана.</p>
            <hr/><button className="button text-red-400" disabled={!!audio} onClick={clear}><Trash2 size={14}/>Удалить сессию</button>
          </div>}
          {tab==='modes' && <div className="settings scroll">
            {info.modes.map((m,i)=><button key={m} className="mode" onClick={()=>change({mode:m})}>
              <LayoutGrid size={16}/><span>{['General','Looking for work','Technical Interview','Sales','Recruiting','Team Meet','Lecture'][i]}</span>
              {session.mode===m && <Check size={18} className="text-blue-400"/>}
            </button>)}
            <label>Custom instructions<input value={session.custom} onChange={e=>change({custom:e.target.value})}/></label>
            <button className="primary" onClick={start}>Start ECHO <ArrowRight size={15}/></button>
          </div>}
          {tab==='keys' && <div className="settings scroll">{[['⌘ K','Search or ask'],['⌘ ⇧ Space','Hide / Show'],['⌘ ⇧ H','Screen text in overlay'],['⌘ ⇧ ⌥ H','Screenshot for Vision'],['⌘ ⇧ U','CV from clipboard'],['⌘ ⇧ J','Job from clipboard'],['Enter','Send'],['Esc','Close / Collapse']].map(([key,title])=><div className="mode" key={key}><span>{title}</span><kbd>{key}</kbd></div>)}</div>}
          {tab==='about' && <div className="settings scroll"><BrandIcon size={48}/><h2>ECHO</h2><p>Версия 2.7.0 · AGPLv3 · Apple Silicon</p><p>{info.config.local}</p></div>}
          {tab==='career' && <>
            <div className="career">
              <div className="row text-xs text-text-secondary mb-2"><span>Резюме используется в интервью на Mac. В Team Meet оно не передаётся.</span>
              <button className="button" disabled={busy} onClick={()=>store(false)}>Сохранить сессию</button></div>
              <div className="pair">{editor('cv','Резюме','Вставьте CV или откройте файл')}{editor('job','Вакансия','Добавьте описание роли')}</div>
              {session.cv.trim() && <details className="text-xs mt-2 text-text-secondary">
                <summary>Текст для интервью {session.interviewNotes?.trim()?'· используется вместо CV':'· используется CV'}</summary>
                <p className="my-2">Короткая версия для устных ответов. При изменении CV сбрасывается. Для анализа используется полный документ.</p>
                <div className="editor"><textarea aria-label="Текст для интервью" value={session.interviewNotes||''} onChange={e=>change({interviewNotes:e.target.value})}/></div>
              </details>}
              <div className="row actions">{['cv','job','match'].map(key=><button className={key==='match'?'primary':'button'} disabled={busy} key={key} onClick={()=>run(key)}>{labels[key]}</button>)}</div>
            </div>
            {cancel}
          </>}
          {(tab==='career'||tab==='detail') && results}
        </div>
      </motion.div>
    </div>}
  </>
}
createRoot(document.querySelector('#root')).render(<App/>)

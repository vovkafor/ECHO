import React,{useLayoutEffect,useEffect,useState,useRef,useReducer} from 'react'
import {createRoot} from 'react-dom/client'
import {ArrowUp,ChevronDown,ChevronUp,ShieldCheck,Eye,RotateCcw,Square,Plus,Image,Monitor,X,FileImage,MessageCircleQuestion} from 'lucide-react'
import Launcher from './Launcher'
import cube from './cube.png'
import {speechTime} from './rooms.mjs'
import {Controller} from './controller.mjs'

const api=window.assistant
function Overlay({c,brand,notice}){
  const {t}=c
  const [tools,setTools]=useState(false)
  const [,tick]=useReducer(x=>x+1,0)
  const output=useRef()
  useEffect(()=>{const id=setInterval(tick,1000);return ()=>clearInterval(id)},[])
  useLayoutEffect(()=>{
    if(output.current)output.current.scrollTop=output.current.scrollHeight
  },[c.answer])
  const warnings={
    mic:t('Нет доступа к микрофону. Записывается только звук окна или системы.','No microphone access. Only window or system audio is captured.','Немає доступу до мікрофона. Записується лише звук вікна чи системи.'),
    picker:t('Выберите окно в диалоге macOS. Запишется только это окно.','Choose a window in the macOS picker. Only that window will be captured.','Оберіть вікно в діалозі macOS. Запишеться лише це вікно.'),
    recording:t('Ошибка записи MP4','MP4 recording failed','Помилка запису MP4'),
    capture:t('Запись не началась. Разрешите запись экрана и звука для ECHO в macOS. Доступен чат.','Recording did not start. Allow screen and audio access in macOS. Chat is available.','Запис не почався. Дозвольте запис екрана й звуку в macOS. Чат доступний.'),
    interrupted:t('Запись остановлена системой','Recording stopped by macOS','Запис зупинено системою'),
    recognition:t('Сбой распознавания речи','Speech recognition interrupted','Збій розпізнавання мовлення'),
    locale:t('Для языка нет локальной модели речи Apple','Apple offline speech unavailable for this language','Немає локальної моделі мовлення Apple'),
    speech:t('Разрешите распознавание речи в macOS','Allow Speech Recognition in macOS','Дозвольте розпізнавання мовлення в macOS'),
    ocr:t('Не удалось прочитать экран','Cannot read screen','Не вдалося прочитати екран'),
    empty:t('Напишите вопрос или дождитесь речи','Type a question or wait for speech','Напишіть запитання або дочекайтеся мовлення')
  }
  const disabled=c.starting||c.finishing
  const fold=()=>{c.folded=!c.folded;c.render()}
  const ask=t('Задать вопрос','Ask a question','Поставити запитання')
  const stop=t('Завершить','End session','Завершити')
  const latest=c.partial.system||c.partial.mic||c.live.lines.at(-1)?.text
  return <div className="float">
    <header>
      {brand}
      <small className={c.rec?'recording':''}>{c.starting||c.finishing?'…':(c.rec?'● REC  ':'')+speechTime(c.elapsed)}</small>
      <button onClick={fold} title={t('Свернуть или раскрыть','Collapse or expand','Згорнути або розгорнути')}>{c.folded?<ChevronDown/>:<ChevronUp/>}</button>
      <button id="end" className="stop" title={stop} aria-label={stop} disabled={disabled} onClick={()=>c.finish()}><Square size={14} fill="currentColor"/></button>
    </header>
    {!c.folded&&<section>
      {notice}
      {[...c.warnings].map(key=><p className="warning" key={key}>{warnings[key]||key}</p>)}
      {latest&&<p className="subtitle">{latest}</p>}
      {(c.answer||c.request)&&<div className="spoken" ref={output} aria-live="polite">{c.answer||'…'}</div>}
      <div className="actions row">
        <button className="primary" disabled={!!c.request||disabled} id="reply" onClick={()=>c.ask()}><MessageCircleQuestion/>{t('Что ответить?','What to answer?','Що відповісти?')}</button>
        <button id="clarify" disabled={!!c.request||disabled} onClick={()=>c.input.trim()?c.ask():c.ask('clarify')}>{ask}</button>
        <span/>
        <button id="reset" disabled={disabled} onClick={()=>c.reset()}><RotateCcw/>{t('Сбросить','Reset','Скинути')}</button>
      </div>
      {tools&&<div className="row attach">
        {Object.entries({screen:[Monitor,t('Текст экрана','Screen text','Текст екрана')],snapshot:[Image,t('Снимок','Screenshot','Знімок')],photo:[FileImage,t('Фото','Photo','Фото')]}).map(([key,[Icon,label]])=><button key={key} onClick={()=>{setTools(false);c.capture(key)}}><Icon/>{label}</button>)}
      </div>}
      <form className="row composer" onSubmit={e=>{e.preventDefault();c.ask()}}>
        <button type="button" aria-label={t('Прикрепить','Attach','Прикріпити')} onClick={()=>setTools(!tools)}><Plus/></button>
        {c.image&&<button type="button" onClick={()=>{c.image='';c.render()}}><Image/><X/></button>}
        <input id="prompt" aria-label={ask} placeholder={t('Ваш вопрос…','Your question…','Ваше запитання…')} value={c.input} onChange={e=>{c.input=e.target.value;c.render()}}/>
        <button type="submit" id="send" disabled={disabled||!!c.request} aria-label={t('Отправить','Send','Надіслати')}><ArrowUp/></button>
      </form>
      {c.model&&<small className="model">{c.model}</small>}
    </section>}
  </div>
}
function App(){
  const [,render]=useReducer(v=>v+1,0)
  const [c]=useState(()=>new Controller(render))
  const box=useRef()
  useEffect(()=>{c.load().catch(e=>c.fail(e));return c.unsubscribe},[])
  const overlay=!!c.live
  useLayoutEffect(()=>{
    if(!c.data)return
    document.documentElement.lang=c.data.lang
    const measure=()=>api.layout({overlay,folded:c.folded,privacy:c.data.privacy,height:box.current?.offsetHeight})
    measure()
    const observer=new ResizeObserver(measure)
    if(overlay)observer.observe(box.current)
    return ()=>observer.disconnect()
  },[!!c.data,c.data?.privacy,c.data?.lang,overlay,c.folded])
  if(!c.data)return <div className="home">{c.error}</div>
  const t=c.t=(ru,en,uk)=>({ru,en,uk})[c.data.lang]
  const privacy=c.data.privacy
  const label=privacy?t('Защита окна','Window protection','Захист вікна'):t('Видно всем','Visible to all','Видно всім')
  const title=label+' · '+t('Защита не гарантирует скрытие во всех программах показа экрана.','Some screen sharing apps may still capture ECHO.','Захист не гарантує приховування в усіх програмах показу екрана.')
  const brand=<button className="brand" id="privacy" title={title} aria-label={title} aria-pressed={privacy} onClick={()=>c.save(c.data,{privacy:!privacy})}>
    <img src={cube} alt=""/>{!overlay&&<b>ECHO</b>}
    <em>{privacy?<ShieldCheck/>:<Eye/>}{!overlay&&label}</em>
  </button>
  const notice=c.error&&<div className="warning row">{c.error}<span/><button onClick={()=>{c.error='';c.render()}}><X/></button></div>
  const View=overlay?Overlay:Launcher
  return <div ref={box} className={'echo '+(overlay?'overlay':'desktop')}><View {...{c,brand,notice}}/></div>
}
createRoot(document.getElementById('root')).render(<App/>)

import Replay from './Replay.jsx'
import React,{useLayoutEffect,useEffect,useState,useRef,useReducer} from 'react'
import {createRoot} from 'react-dom/client'
import {ArrowUp,ChevronDown,ChevronUp,ShieldCheck,Eye,RotateCcw,Square,Plus,Image,Monitor,X,FileImage,MessageCircleQuestion,StepForward,MessageSquarePlus,Code2,ChevronLeft,ChevronRight,AudioLines} from 'lucide-react'
import Launcher from './Launcher'
import cube from './cube.png'
import {speechTime} from './rooms.mjs'
import {codeCue} from './live.mjs'
import {Controller} from './controller.mjs'

const api=window.assistant
// A native popover stays above dialogs and out of the measured Electron layout.
function Hints(){
  const ref=useRef()
  useEffect(()=>{
    const tip=ref.current
    let timer,active
    function hide(){
      clearTimeout(timer)
      active=null
      tip.hidePopover()
    }
    function show(e){
      const target=e.target.closest('button,[aria-description]')
      if(target===active)return
      hide()
      if(!target||target.title||innerHeight<90)return
      const text=target.getAttribute('aria-description')||target.getAttribute('aria-label')
      if(!text)return
      active=target
      timer=setTimeout(()=>{
        if(!target.isConnected)return
        const rect=target.getBoundingClientRect()
        tip.textContent=text
        tip.showPopover()
        const x=rect.left+(rect.width-tip.offsetWidth)/2
        tip.style.left=Math.max(6,Math.min(x,innerWidth-tip.offsetWidth-6))+'px'
        const top=rect.top-tip.offsetHeight-8
        const below=rect.bottom+8, limit=innerHeight-tip.offsetHeight-5
        const preferBelow=target.closest('.actions')&&below<=limit
        tip.style.top=(preferBelow||top<5?Math.min(below,limit):top)+'px'
      },e.type==='focusin'?0:330)
    }
    const escape=e=>{if(e.key==='Escape')hide()}
    const events={pointerover:show,focusin:show,focusout:hide,pointerdown:hide,scroll:hide,keydown:escape,mouseleave:hide}
    for(const [name,fn] of Object.entries(events))document.addEventListener(name,fn,name==='scroll')
    window.addEventListener('blur',hide)
    return ()=>{
      clearTimeout(timer)
      for(const [name,fn] of Object.entries(events))document.removeEventListener(name,fn,name==='scroll')
      window.removeEventListener('blur',hide)
    }
  },[])
  return <div ref={ref} className="echo-hint" popover="manual" role="tooltip"/>
}
function Overlay({c,brand,notice}){
  const {t}=c
  const [tools,setTools]=useState(false)
  const [,tick]=useReducer(x=>x+1,0)
  const output=useRef()
  useEffect(()=>{const id=setInterval(tick,1000);return ()=>clearInterval(id)},[])
  useLayoutEffect(()=>{
    const current=output.current?.querySelector('[aria-current]')
    if(current)current.scrollIntoView({block:'nearest'})
    else if(output.current&&c.karaoke&&c.read)output.current.scrollTop=output.current.scrollHeight
  },[c.read,c.answer,c.folded,c.karaoke])
  const warnings={
    mic:t('Нет доступа к микрофону. Записывается только звук окна или системы.','No microphone access. Only window or system audio is captured.','Немає доступу до мікрофона. Записується лише звук вікна чи системи.'),
    picker:t('Выберите экран или окно в диалоге macOS.','Choose a screen or window in the macOS picker.','Оберіть екран або вікно в діалозі macOS.'),
    recording:t('Ошибка записи MP4','MP4 recording failed','Помилка запису MP4'),
    capture:t('Запись не началась. Разрешите запись экрана и звука для ECHO в macOS. Доступен чат.','Recording did not start. Allow screen and audio access in macOS. Chat is available.','Запис не почався. Дозвольте запис екрана й звуку в macOS. Чат доступний.'),
    interrupted:t('Запись остановлена системой','Recording stopped by macOS','Запис зупинено системою'),
    recognition:t('Сбой распознавания речи','Speech recognition interrupted','Збій розпізнавання мовлення'),
    locale:t('Для языка нет локальной модели речи Apple','Apple offline speech unavailable for this language','Немає локальної моделі мовлення Apple'),
    speech:t('Разрешите распознавание речи в macOS','Allow Speech Recognition in macOS','Дозвольте розпізнавання мовлення в macOS'),
    ocr:t('Не удалось прочитать экран','Cannot read screen','Не вдалося прочитати екран'),
    empty:t('Напишите вопрос или дождитесь речи','Type a question or wait for speech','Напишіть запитання або дочекайтеся мовлення')
  }
  const extra=!c.request&&c.cursor>=c.turnIndex&&c.live.turns[c.cursor]?.codex
  const disabled=c.starting||c.finishing
  const fold=()=>{c.folded=!c.folded;c.render()}
  const ask=t('Задать вопрос','Ask a question','Поставити запитання')
  const stop=t('Завершить','End session','Завершити')
  const latest=c.cursor>=c.turnIndex&&c.cursor<c.live.turns.length-1?c.lastQuestion:c.caption||c.partial.system||c.newQuestion||c.lastQuestion||c.live.lines.at(-1)?.text
  const back=t('Назад','Back','Назад'),forward=t('Вперёд','Forward','Далі')
  const foldLabel=c.folded?t('Развернуть подсказки','Expand answers','Розгорнути підказки'):t('Свернуть до таймера','Collapse to timer','Згорнути до таймера')
  const endHint=t('Завершить и сохранить конспект','End session and save notes','Завершити й зберегти конспект')
  return <div className="float">
    <header>
      {brand}
      <small className={c.rec?'recording':''}>{c.starting||c.finishing?'…':(c.rec?'● REC  ':'')+speechTime(c.elapsed)}</small>
      <button onClick={fold} aria-label={foldLabel} aria-expanded={!c.folded} title={c.folded?foldLabel:undefined}>{c.folded?<ChevronDown/>:<ChevronUp/>}</button>
      <button id="end" className="stop" title={c.folded?endHint:undefined} aria-description={endHint} aria-label={stop} disabled={c.finishing} onClick={()=>c.finish()}><Square size={14} fill="currentColor"/></button>
    </header>
    {!c.folded&&<section>
      {notice}
      {[...c.warnings].map(key=><p className="warning" key={key}>{warnings[key]||key}</p>)}
      <div className="row live-meta"><AudioLines/>{c.rec?t('Запись','Recording','Запис'):t('Чат','Chat','Чат')}{c.rec&&c.room.mic&&<button id="karaoke" aria-pressed={c.karaoke} aria-description={t('Подсвечивать слова, которые вы читаете вслух','Highlight words as you read aloud','Підсвічувати слова, які ви читаєте вголос')} onClick={()=>c.save(c.room,{karaoke:!c.karaoke})}>{t('Караоке','Karaoke','Караоке')} {c.karaoke?'✓':'–'}</button>}<span/>
        {c.info.codexAvailable&&!c.liveOpenAI&&<button disabled={disabled} aria-pressed={!!c.hybrid} aria-description={t('Второй ответ через подписку ChatGPT','Second answer via ChatGPT plan','Друга відповідь через підписку ChatGPT')} onClick={()=>c.setHybrid(!c.hybrid)}>Codex {c.secondary?'…':c.hybrid?'✓':'–'}</button>}
        {c.model&&<small className="model">{c.model}</small>}</div>
      {c.live.turns.length-c.turnIndex>1&&<div className="row history">
        <button disabled={disabled||!!c.request||c.cursor<=c.turnIndex} aria-label={back} aria-description={t('Вернуться к предыдущему ответу','Return to the previous answer','Повернутися до попередньої відповіді')} onClick={()=>c.move(-1)}><ChevronLeft/></button>
        <small>{c.cursor-c.turnIndex+1} / {c.live.turns.length-c.turnIndex}</small>
        <button disabled={disabled||!!c.request||c.cursor>=c.live.turns.length-1} aria-label={forward} aria-description={t('Перейти к следующему ответу','Go to the next answer','Перейти до наступної відповіді')} onClick={()=>c.move(1)}><ChevronRight/></button>
      </div>}
      {latest&&<p className="subtitle" title={latest}>{latest}</p>}
      {(c.answer||c.request)&&<div className={'spoken'+(codeCue(c.lastQuestion||'')?' code':'')} ref={output} aria-live="polite">{!c.answer?'…':!c.rec||!c.karaoke?c.answer:c.answer.split(/(\s+)/).map((part,i)=>
        i%2?part:<span key={i} className={i/2<c.read?'read':''} aria-current={i/2===c.read?'step':undefined}>{part}</span>)}</div>}
      {c.codexError&&c.hybrid&&<small>{t('Codex недоступен. Проверьте вход через ChatGPT.','Codex unavailable. Check ChatGPT sign-in.','Codex недоступний. Перевірте вхід через ChatGPT.')}</small>}
      {extra&&<details key={c.cursor}><summary>{extra.source}</summary><div className="spoken">{extra.text}</div></details>}
      <div className="actions row">
        <button className="primary" disabled={!!c.request||disabled} id="reply" aria-description={t('Ответить на введённый или последний услышанный вопрос','Answer the typed or last spoken question','Відповісти на введене або останнє почуте запитання')} onClick={()=>c.ask()}><MessageCircleQuestion/>{t('Ответить','Answer','Відповісти')}</button>
        <button id="continue" aria-description={c.canExtend?t('Добавить пример или деталь к текущему ответу','Add an example or detail to this answer','Додати приклад або деталь до цієї відповіді'):t('Доступно после готового ответа','Available once the answer is ready','Доступно після готової відповіді')} disabled={!c.canExtend} onClick={()=>c.extend()}><StepForward/>{c.extending?'…':t('Продолжить','Continue','Продовжити')}</button>
        <button id="new-question" aria-description={t('Перейти к новому вопросу. К прежнему можно вернуться','Answer the next question and keep the previous answer','Перейти до нового питання зі збереженням попередньої відповіді')}  disabled={(!c.newQuestion&&(!c.input.trim()||!!c.request))||disabled} onClick={()=>c.answerNew()}><MessageSquarePlus/>{c.pending&&c.request?t('В очереди','Queued','У черзі'):t('Новый вопрос','New question','Нове питання')}</button>
        <button id="code" aria-description={t('Разобрать код с экрана, фото или из вопроса','Analyze code on screen, in a photo or in your question','Розібрати код з екрана, фото або запитання')} disabled={disabled||!!c.request} onClick={()=>c.ask('code')}><Code2/>{t('Код','Code','Код')}</button>
        <span/>
        <button id="reset" aria-label={t('Сбросить','Reset','Скинути')} aria-description={t('Очистить подсказки и контекст. Запись сохранится','Clear answers and context. Keep the recording','Очистити підказки й контекст. Запис залишиться')} disabled={disabled} onClick={()=>c.reset()}><RotateCcw/></button>
      </div>
      {tools&&<div className="row attach">
        {Object.entries({screen:[Monitor,t('Текст экрана','Screen text','Текст екрана')],snapshot:[Image,t('Снимок','Screenshot','Знімок')],photo:[FileImage,t('Фото','Photo','Фото')]}).map(([key,[Icon,label]])=><button key={key} aria-description={{screen:t('Распознать текст на дисплее','Read text on the display','Розпізнати текст на дисплеї'),snapshot:t('Снять экран и приложить изображение','Capture and attach your screen','Зняти екран і додати зображення'),photo:t('Выбрать изображение на Mac','Choose an image on this Mac','Вибрати зображення на Mac')}[key]} onClick={()=>{setTools(false);c.capture(key)}}><Icon/>{label}</button>)}
      </div>}
      <form className="row composer" onSubmit={e=>{e.preventDefault();c.ask()}}>
        <button type="button" aria-expanded={tools} aria-description={t('Добавить фото, текст или снимок экрана','Attach a photo, screen text or screenshot','Додати фото, текст чи знімок екрана')} aria-label={t('Прикрепить','Attach','Прикріпити')} onClick={()=>setTools(!tools)}><Plus/></button>
        {c.image&&<button type="button" aria-label={t('Убрать изображение','Remove image','Прибрати зображення')} onClick={()=>{c.image='';c.render()}}><Image/><X/></button>}
        <input id="prompt" aria-label={ask} placeholder={t('Ваш вопрос…','Your question…','Ваше запитання…')} value={c.input} onChange={e=>{c.input=e.target.value;c.render()}}/>
        <button type="submit" id="send" disabled={disabled||!!c.request} aria-label={t('Отправить','Send','Надіслати')}><ArrowUp/></button>
      </form>
    </section>}
  </div>
}
function App(){
  const [,render]=useReducer(v=>v+1,0)
  const [c]=useState(()=>new Controller(render))
  const box=useRef()
  useEffect(()=>{c.load().catch(e=>c.fail(e));return c.unsubscribe},[])
  const overlay=!!(c.live||c.replay)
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
  const brand=<button className="brand" id="privacy" title={overlay&&c.folded?title:undefined} aria-description={(privacy?t('Отключить защиту','Disable protection','Вимкнути захист'):t('Включить защиту','Enable protection','Увімкнути захист'))+' · '+title} aria-label={label} aria-pressed={privacy} onClick={()=>c.save(c.data,{privacy:!privacy})}>
    <img src={cube} alt=""/>{!overlay&&<b>ECHO</b>}
    <em>{privacy?<ShieldCheck/>:<Eye/>}{!overlay&&label}</em>
  </button>
  const notice=c.error&&<div role="alert" className="warning row">{c.error}<span/><button aria-label={t('Закрыть сообщение','Dismiss message','Закрити повідомлення')} onClick={()=>{c.error='';c.render()}}><X/></button></div>
  const View=c.replay?Replay:overlay?Overlay:Launcher
  return <div ref={box} className={'echo '+(overlay?'overlay':'desktop')}><View {...{c,brand,notice}}/><Hints/></div>
}
createRoot(document.getElementById('root')).render(<App/>)

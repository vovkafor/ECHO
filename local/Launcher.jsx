import Partner from './Partner.jsx'
import React,{useState,useEffect,useRef} from 'react'
import {Plus,Settings2,Check,Play,Trash2,FileText,ChevronRight,X,PenLine,BriefcaseBusiness,GraduationCap,MessagesSquare,Monitor,Mic,Sparkles,Video,ChevronDown,Clock3} from 'lucide-react'
import {languages,speechTime} from './rooms.mjs'
import Markdown from 'react-markdown'
import gfm from 'remark-gfm'

// Two mirrored wave fronts, like an echo decaying away from its source.
function EchoWave() {
  const [phase,tick]=useState(0)
  useEffect(()=>{
    if(matchMedia('(prefers-reduced-motion: reduce)').matches)return
    let frame,last=0
    function animate(time){
      if(time-last>42){last=time;tick(time*.00135)}
      frame=requestAnimationFrame(animate)
    }
    frame=requestAnimationFrame(animate)
    return ()=>cancelAnimationFrame(frame)
  },[])
  return <svg aria-hidden="true" className="echo-wave" viewBox="0 0 620 144" fill="none">
    <defs>
      <linearGradient id="trace" x1="0" x2="1" y1="0" y2="0">
        <stop stopColor="#7994cc" stopOpacity="0"/>
        <stop offset=".26" stopColor="#6dcec7"/>
        <stop offset=".52" stopColor="#b3ffee"/>
        <stop offset=".77" stopColor="#809cea"/>
        <stop offset="1" stopColor="#938aed" stopOpacity="0"/>
      </linearGradient>
    </defs>
    {Array.from({length:24},(_,i)=>{
      const u=i/23
      const points=Array.from({length:156},(_,j)=>{
        const x=j*4-310
        const a=Math.exp(-(x*x)/17500)
        const y=72+a*(Math.sin(x/34+2.5*u+phase)*51+Math.sin(x/17-2.1*u-phase*.72)*14)+(u-.5)*10*a
        return (j?'L':'M')+j*4+' '+y.toFixed(2)
      }).join(' ')
      return <path key={i} d={points} stroke="url(#trace)" strokeWidth={i===0||i===23?1.1:.75} opacity={.23+Math.abs(u-.5)*.7}/>
    })}
  </svg>
}

const api=window.assistant
const icons={interview:MessagesSquare,study:GraduationCap,work:BriefcaseBusiness}
const Select=({value,options,onChange,label,id,name})=><label>{label}<span className="select-box"><select aria-label={name||label} id={id} value={value} onChange={e=>onChange(e.target.value)}>{Object.entries(options).map(([v,name])=><option key={v} value={v}>{name}</option>)}</select><ChevronDown/></span></label>
function Settings({c}){
  const t=c.t
  const [draft,set]=useState(c.info.config)
  const [keys,setKeys]=useState({})
  const field=(k,name,type='text')=><label>{name}<input type={type} value={draft[k]} onChange={e=>set({...draft,[k]:type==='number'?Number(e.target.value):e.target.value})}/></label>
  async function save(){
    try{
      const info=await api.save({config:draft,keys})
      Object.assign(c.info,info);c.panel='';c.error='';c.render()
    }catch(e){c.fail(e)}
  }
  return <div className="stack">
    <div className="fields">
      <Select label={t('Сервер','Server','Сервер')} value={draft.engine} onChange={engine=>set({...draft,engine,port:engine==='ollama'?11434:1234})} options={{ollama:'Ollama',compatible:'OpenAI-compatible · local'}}/>
      {field('port',t('Порт','Port','Порт'),'number')}{field('timeout',t('Таймаут, с','Timeout, s','Тайм-аут, с'),'number')}
    </div>
    {field('local',t('Модели по приоритету, через запятую','Model priority, comma-separated','Моделі за пріоритетом, через кому'))}
    {field('vision',t('Фото и снимки экрана','Photos and screenshots','Фото та знімки екрана')+' · Ollama')}
    <label className="toggle"><input type="checkbox" checked={draft.cloud} onChange={e=>set({...draft,cloud:e.target.checked})}/>{t('Облачный резерв для анализа документов','Cloud fallback for document analysis','Хмарний резерв для аналізу документів')}</label>
    <p>{t('По умолчанию ответы обрабатываются на Mac. Облачный резерв может отправить CV и вакансию провайдеру и повлечь расходы.','Answers are local by default. Cloud fallback may send your CV and job description to a provider and incur charges.','За замовчуванням відповіді обробляються на Mac. Резерв може передати CV і вакансію провайдеру та спричинити витрати.')}</p>
    {draft.cloud&&<>
      {field('backups',t('Провайдер/модель, через запятую','Provider/model, comma-separated','Провайдер/модель, через кому'))}
      {field('remoteTimeout',t('Таймаут, с','Timeout, s','Тайм-аут, с'),'number')}
      </>}
      {(draft.cloud?['openrouter','groq','openai']:['openai']).map(name=><label key={name}>{name}<div className="row">
        <input type="password" autoComplete="off" value={keys[name]??''} placeholder={keys[name]===null?'—':c.info.hasKeys.includes(name)?'••••••••':'API key'} onChange={e=>setKeys({...keys,[name]:e.target.value})}/>
        <button aria-label={t('Удалить ключ','Remove key','Видалити ключ')} onClick={()=>setKeys({...keys,[name]:null})}><Trash2/></button>
      </div></label>)}
    <button className="primary" onClick={save}><Check/>{t('Сохранить','Save','Зберегти')}</button>
  </div>
}
function Documents({c}){
  const [hover,setHover]=useState('')
  const {room:r,t}=c
  const fields={cv:'CV',interviewNotes:t('Проверенные факты для интервью','Verified interview facts','Перевірені факти для інтерв’ю'),job:t('Вакансия','Job description','Вакансія')}
  return <div className="stack">
    {Object.entries(fields).map(([key,label])=><div key={key} className={'doc-drop'+(hover===key?' hovering':'')}
      onDragOver={e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();e.dataTransfer.dropEffect='copy';setHover(key)}}}
      onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget))setHover('')}}
      onDrop={e=>{
        if(!e.dataTransfer.files.length)return
        e.preventDefault()
        setHover('')
        if(!c.request)void c.dropPdf(e.dataTransfer.files,key)
      }}>
      <div className="row"><strong>{label}</strong><span/><button disabled={!!c.request} onClick={()=>c.capture('file',key)}>{t('Из файла','Import file','З файлу')}</button></div>
      {key==='cv'&&<small>{t('Перетащите PDF сюда','Drop a PDF here','Перетягніть PDF сюди')}{r.cv.length?' · '+r.cv.length+' '+t('симв.','chars','симв.'):''}</small>}
      <textarea aria-label={label} rows={key==='cv'?6:3} value={r[key]} onChange={e=>c.save(r,{[key]:e.target.value})}/>
    </div>)}
    <div className="row">{Object.entries({cv:t('Разбор CV','Review CV','Аналіз CV'),job:t('Разбор вакансии','Review role','Аналіз вакансії'),match:t('Сравнить','Compare','Порівняти')}).map(([key,name])=><button key={key} disabled={!!c.request} onClick={()=>c.career(key,name)}>{name}</button>)}</div>
    {c.request&&<p>{t('Идёт анализ…','Analyzing…','Триває аналіз…')}</p>}
  </div>
}
function RoomForm({c,labels}){
  const {room:r,t}=c
  const edit=c.panel==='edit'
  const [name,setName]=useState(edit?r.title:'')
  const [kind,setKind]=useState(r.kind)
  return <form className="stack" onSubmit={e=>{
    e.preventDefault()
    if(edit){c.panel='';c.save(r,{title:name.trim()})}
    else if(name.trim())c.add(kind,name)
  }}>
    <label>{t('Название комнаты','Room name','Назва кімнати')}<input autoFocus maxLength={60} required={!edit} value={name} onChange={e=>setName(e.target.value)} placeholder={labels[kind]}/></label>
    {!edit&&<Select label={t('Тип','Type','Тип')} value={kind} options={labels} onChange={setKind}/>}
    <button className="primary" disabled={!edit&&!name.trim()}><Check/>{edit?t('Сохранить','Save','Зберегти'):t('Создать','Create','Створити')}</button>
  </form>
}
function Result({c,item}){
  const {t}=c
  return <label>{t('Подтверждённый результат для следующей встречи','Confirmed update for the next meeting','Підтверджений результат для наступної зустрічі')}
    <small> · {new Date(item.started).toLocaleDateString(c.data.lang)}</small>
    <textarea rows={3} maxLength={3000} value={item.result||''} onChange={e=>c.save(item,{result:e.target.value})}
      placeholder={t('Что сделал, что мешает, о чём спросить','What I finished, blockers, questions','Що зробив, перешкоди, питання')}/>
  </label>
}

function Setup({c,labels,open}){
  const [granted,setGranted]=useState(true)
  useEffect(()=>{
    const refresh=()=>api.screenAccess().then(setGranted)
    refresh()
    window.addEventListener('focus',refresh)
    return ()=>window.removeEventListener('focus',refresh)
  },[])
  const {room:r,t}=c
  const [hybrid,chooseHybrid]=useState(false)
  const [openai,chooseOpenAI]=useState(false)
  const prior=r.kind==='work'&&r.sessions.find(s=>s.notes||s.result)
  const styles={brief:t('Коротко и точно','Short & direct','Коротко й точно'),natural:t('Разговорно','Conversational','Розмовно'),detail:t('С объяснением','With reasoning','З поясненням'),custom:t('Свой стиль','Custom','Свій стиль')}
  const help={
    capture:t('Записывать экран и системный звук в MP4','Record screen and system audio to an MP4','Записувати екран і системний звук у MP4'),
    mic:t('Распознавать вашу речь','Transcribe your voice','Розпізнавати ваше мовлення'),
    karaoke:t('Подсвечивать слова при чтении вслух','Highlight words as you read aloud','Підсвічувати слова під час читання вголос'),
    auto:t('Отвечать на вопросы без нажатия кнопки','Suggest answers as questions come in','Відповідати на запитання автоматично')
  }
  const toggle=(key,label,Icon)=><label className="toggle" aria-description={help[key]}><Icon/>{label}<input role="switch" aria-description={help[key]} id={key} type="checkbox" checked={key==="karaoke"?c.karaoke:r[key]} onChange={e=>c.save(r,{[key]:e.target.checked})}/></label>
  return <section className="setup stack">
    <div className="row room-heading"><h1>{r.title||labels[r.kind]}</h1><button aria-label={t('Переименовать','Rename','Перейменувати')} onClick={()=>open('edit')}><PenLine/></button>
      <span/>{r.kind==='interview'&&<button id="documents" aria-description={t('Открыть резюме, факты и требования вакансии','Open résumé, verified facts and job requirements','Відкрити резюме, факти й вимоги вакансії')} onClick={()=>open('docs')}><FileText/>{r.cv&&<Check/>}{t('CV и вакансия','CV & job','CV і вакансія')}</button>}
    </div>
    <div className="fields">
      <Select id="style" label={t('Стиль ответа','Answer style','Стиль відповіді')} value={r.style} options={styles} onChange={style=>c.save(r,{style})}/>
      <Select id="speech" label={t('Язык речи','Spoken language','Мова розмови')} value={r.speech} options={languages} onChange={speech=>c.save(r,{speech})}/>
      <Select id="language" label={t('Язык ответа','Answer language','Мова відповіді')} value={r.language} options={{...languages,auto:t('Как в вопросе','Match question','Як у запитанні')}} onChange={language=>c.save(r,{language})}/>
    </div>
    {prior&&<Result c={c} item={prior}/>}
    {r.style==='custom'&&<textarea maxLength={600} rows={2} placeholder={t('Например, сначала результат, затем один пример без терминов','For example, start with the result and give one simple example','Наприклад, спочатку результат, далі один простий приклад')} value={r.custom} onChange={e=>c.save(r,{custom:e.target.value})}/>}
    <div className="row choices">
      {toggle('capture',t('Экран и звук','Screen & audio','Екран і звук'),Monitor)}
      {r.capture&&toggle('mic',t('Микрофон','Microphone','Мікрофон'),Mic)}
      {r.capture&&toggle('auto',t('Автоответ','Auto answers','Автовідповідь'),Sparkles)}
      {r.capture&&r.mic&&toggle('karaoke',t('Караоке','Karaoke','Караоке'),MessagesSquare)}
    </div>
    {c.info.codexAvailable&&<label className="toggle"><input id="hybrid" type="checkbox" checked={hybrid} onChange={e=>{chooseHybrid(e.target.checked);chooseOpenAI(false)}}/>
      {t('Локально + Codex · второй ответ на сложные вопросы','Local + Codex · second answer for complex questions','Локально + Codex · друга відповідь на складні питання')}</label>}
    {c.info.hasKeys.includes('openai')&&<label className="toggle"><input id="live-openai" type="checkbox" checked={openai} onChange={e=>{chooseOpenAI(e.target.checked);chooseHybrid(false)}}/>
      {t('Ответы через OpenAI','OpenAI answers','Відповіді через OpenAI')} · GPT-4.1 mini (API)</label>}
    {r.capture&&!granted&&<div className="row permission">
      <p>{t('Для запуска без выбора экрана разрешите ECHO запись экрана в macOS.','Allow screen capture in macOS to start without choosing a screen.','На початку виберіть екран або вікно. Для запуску одним натисканням дозвольте запис екрана для ECHO в macOS.')}</p>
      <button onClick={()=>api.screenSettings().catch(e=>c.fail(e))}>{t('Разрешения macOS','macOS permissions','Дозволи macOS')}</button>
    </div>}
    <div className="row startrow">
      <p>{r.capture?t('С начала до остановки ECHO записывает экран и звук в MP4 на Mac. Начинайте с согласия участников.','ECHO records the screen and audio to a local MP4 until you stop. Get everyone’s consent before starting.','До зупинки ECHO записує екран і звук у MP4 на Mac. Починайте за згодою учасників.'):t('Текстовый чат без записи экрана и звука.','Text chat without screen or audio capture.','Текстовий чат без запису екрана та звуку.')}</p>
      <span/><button className="primary go" id="go" aria-description={r.capture?t('Открыть оверлей и начать запись','Open the overlay and start recording','Відкрити оверлей і почати запис'):t('Открыть чат без записи','Open chat without recording','Відкрити чат без запису')} onClick={()=>c.start(openai&&c.info.hasKeys.includes('openai'),hybrid)}><Play fill="currentColor"/>{t('Начать','Go','Почати')}</button>
    </div>
  </section>
}
function Details({c,item}){
  const {t}=c
  return <div className="details stack">
    <div className="row">
      <button disabled={!!c.request} onClick={()=>{c.detail=null;c.render()}}>← {t('Все записи','All sessions','Усі записи')}</button>
      <span/>{item.recording&&item.turns.length>0&&<button className="primary" id="replay" onClick={async()=>{
        try{
          const source=await api.video({id:item.id,replay:true})
          if(c.detail===item&&!c.live&&!c.panel){c.folded=false;c.replay={...source,timings:item.timings};c.render()}
        }catch(e){c.fail(e)}
      }}><Play/>{t('Смотреть с подсказками','Replay with answers','Дивитися з підказками')}</button>}
      {item.recording&&<button aria-description={t('Открыть видео встречи','Open the session video','Відкрити відео зустрічі')} onClick={()=>api.video({id:item.id}).catch(e=>c.fail(e))}><Video/> MP4</button>}
      <button className="danger" aria-label={t('Удалить запись и конспект','Delete recording and notes','Видалити запис і конспект')} disabled={!!c.request} onClick={()=>{if(confirm(t('Удалить запись вместе с видео и конспектом?','Delete this session, its video and notes?','Видалити запис разом із відео та конспектом?')))c.remove(item).catch(e=>c.fail(e))}}><Trash2/></button>
    </div>
    <h2>{new Date(item.started).toLocaleString(c.data.lang)}</h2>
    {c.request?<p>{t('Обрабатываю…','Processing…','Обробляю…')}</p>:item.notes?<article><h3>{t('Конспект','Notes','Конспект')}</h3><Markdown remarkPlugins={[gfm]}>{item.notes}</Markdown></article>:!!item.lines.length&&<button onClick={()=>c.notes(item)}>{t('Составить конспект','Generate notes','Створити конспект')}</button>}
    {c.room.kind==='work'&&item.notes&&<>
      <details><summary>{t('Промпт с конспектом','Prompt with notes','Промпт із конспектом')}</summary>
        <textarea readOnly rows={6} onFocus={e=>e.target.select()} value={t(
          'Выдели мои поручения и сроки. Подготовь черновик результата по каждому. Укажи недостающие данные и вопросы. Не выдавай план за выполненную работу.',
          'Identify my assignments and deadlines. Draft each deliverable, list missing inputs and questions. Never claim planned work was completed.',
          'Виділи мої доручення та строки. Підготуй чернетку результату для кожного. Вкажи відсутні дані та питання. Не видавай план за виконану роботу.'
        )+'\n\n'+item.notes}/>
      </details>
      <button disabled={!!c.request} onClick={()=>c.prepareWork(item)}>{t('Подготовить черновик локально','Draft locally','Підготувати чернетку локально')}</button>
      {item.draft&&<article><h3>{t('Черновик ИИ · проверь перед переносом','AI draft · verify before reuse','Чернетка ШІ · перевір перед переносом')}</h3>
        <Markdown remarkPlugins={[gfm]}>{item.draft}</Markdown></article>}
      <Result c={c} item={item}/>
    </>}
    {item.lines.length>0&&<details><summary>{t('Стенограмма','Transcript','Стенограма')} · {item.lines.length}</summary>
      {item.lines.map((line,i)=><p key={i}><small>{speechTime(line.at)} · {line.source}</small> {line.text}{line.original&&<small> ({t('Распознано','Raw speech','Розпізнано')} · {line.original})</small>}</p>)}
    </details>}
    {item.turns.map((row,i)=><article key={i}><h3>{row.question}</h3><Markdown remarkPlugins={[gfm]}>{row.text}</Markdown><small>{row.source}</small>{row.codex&&<details><summary>{row.codex.source}</summary><p style={{whiteSpace:"pre-wrap"}}>{row.codex.text}</p></details>}</article>)}
  </div>
}
export default function Launcher({c,brand,notice}){
  const {t,data,room:r}=c
  const labels={interview:t('Собеседование','Interview','Співбесіда'),study:t('Учёба','Study','Навчання'),work:t('Работа','Work','Робота')}
  const panels={partner:t('Партнёр','Partner','Партнер'),demo:t('Демо · Интервью','Interview demo','Демо · Співбесіда'),settings:t('Модели','Models','Моделі'),docs:t('CV и вакансия','CV & job','CV і вакансія'),add:t('Новая комната','New room','Нова кімната'),edit:t('Переименовать','Rename','Перейменувати')}
  const dialog=useRef()
  useEffect(()=>{
    const node=dialog.current
    if(!node)return
    node.showModal()
    return ()=>node.close()
  },[c.panel])
  function open(panel){if(c.request)return;c.error='';c.panel=panel;c.render()}
  return <div className="home">
    <header>{brand}<span/><Select label="" name={t('Язык интерфейса','Interface language','Мова інтерфейсу')} id="interface"  value={data.lang} options={languages} onChange={lang=>c.save(data,{lang})}/>
      <button id="partner" onClick={()=>open('partner')}><Sparkles/>{panels.partner}</button>
      <button id="settings" aria-label={panels.settings} disabled={!!c.request} onClick={()=>open('settings')}><Settings2/></button>
    </header>
    <div className="workspace">
      <aside>
        <div className="row"><h3>{t('Комнаты','Rooms','Кімнати')}</h3><span/><button aria-label={panels.add} id="add" disabled={!!c.request} onClick={()=>open('add')}><Plus/></button></div>
        {data.rooms.map(item=>{
          const Icon=icons[item.kind]
          return <button className="room" disabled={!!c.request} aria-current={r===item} key={item.id} onClick={()=>c.select(item.id)}><Icon/><b>{item.title||labels[item.kind]}</b><small>{item.sessions.length||''}</small></button>
        })}
      </aside>
      <main key={r.id+(c.detail?.id||'')}>
        {!c.panel&&notice}
        {c.detail?<Details c={c} item={c.detail}/>:<>
          <Setup {...{c,labels,open}}/>
          <h2 className="past"><Clock3/>{t('Мои записи','My sessions','Мої записи')}</h2>
          {c.info.hasDemo&&<button id="demo" onClick={()=>open('demo')}><Play/>{panels.demo} · Python · 00:56</button>}
          {!r.sessions.length?<div className="empty"><EchoWave/><p>{t('Здесь появятся записи этой комнаты','Sessions in this room will appear here','Тут з’являться записи цієї кімнати')}</p></div>:
            r.sessions.map(item=><button aria-description={t("Открыть запись и конспект","Open session and notes","Відкрити запис і конспект")} className="entry" key={item.id} onClick={()=>{c.detail=item;c.render()}}>
              {item.recording?<Video/>:<FileText/>}<b>{item.turns[0]?.question||item.lines[0]?.text||labels[r.kind]}</b><span/><small>{new Date(item.started).toLocaleString(data.lang)}</small><ChevronRight/>
            </button>)}
        </>}
      </main>
    </div>
    {c.panel&&<dialog ref={dialog} className="modal stack" aria-labelledby="modal-heading" onCancel={e=>{e.preventDefault();open("")}}>
      <div className="row"><h2 id="modal-heading">{panels[c.panel]}</h2><span/><button aria-label={t('Закрыть','Close','Закрити')} disabled={!!c.request} onClick={()=>open('')}><X/></button></div>
      {notice}
      {c.panel==='partner'?<Partner c={c}/>:c.panel==='demo'?<>
        <video controls autoPlay playsInline src="./demo.mp4"/>
        <div className="row">{['CV','Python','Tests','Q&A'].map((name,i)=><button key={i} onClick={()=>{const v=dialog.current.querySelector('video');v.currentTime=[0,15,32.6,45.5][i];void v.play()}}>{name}</button>)}</div>
        <p>{t('Учебное резюме и синтез речи. Ответы локальной модели. Паузы сокращены.','Sample CV and synthetic voices. Local model answers. Pauses shortened.','Навчальне резюме й синтез мовлення. Відповіді локальної моделі. Паузи скорочені.')}</p>
      </>:c.panel==='settings'?<Settings c={c}/>:c.panel==='docs'?<Documents c={c}/>:<RoomForm {...{c,labels}}/>}
    </dialog>}
  </div>
}

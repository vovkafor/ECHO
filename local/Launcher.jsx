import React, {useState} from 'react'
import {AudioLines, ChevronDown, ChevronRight, FileText, Library, MessageSquareText, MoreHorizontal, Play, Save, Settings, Shield, ShieldCheck, Square, Trash2, UsersRound, X} from 'lucide-react'
import TopSearchPill from '../src/components/TopSearchPill'
import icon from './cube.png'

// Two mirrored wave fronts, like an echo decaying away from its source.
function EchoWave() {
  return <svg aria-hidden="true" className="echo-wave" viewBox="0 0 620 144" fill="none">
    <defs>
      <linearGradient id="trace" x1="0" x2="1" y1="0" y2="0">
        <stop stopColor="#7994cc" stopOpacity="0"/>
        <stop offset=".26" stopColor="#7fa8ec"/>
        <stop offset=".52" stopColor="#c1d5ff"/>
        <stop offset=".77" stopColor="#9995ed"/>
        <stop offset="1" stopColor="#938aed" stopOpacity="0"/>
      </linearGradient>
    </defs>
    {Array.from({length:24},(_,i)=>{
      const u=i/23
      const points=Array.from({length:311},(_,j)=>{
        const x=j*2-310
        const a=Math.exp(-(x*x)/17500)
        const y=72+a*(Math.sin(x/34+2.5*u)*51+Math.sin(x/17-2.1*u)*14)+(u-.5)*10*a
        return (j?'L':'M')+j*2+' '+y.toFixed(2)
      }).join(' ')
      return <path key={i} d={points} stroke="url(#trace)" strokeWidth={i===0||i===23?1.1:.75} opacity={.23+Math.abs(u-.5)*.7}/>
    })}
  </svg>
}

export default function Launcher({model,session,active,open,start,ask,privacy,setPrivacy,audio,stopAudio,save,clear,busy,locked}) {
  const [filter,search] = useState('')
  const [menu,setMenu] = useState(false)
  const entries = ['history','results'].flatMap(group=>session[group].map((item,index)=>({
    ...item,id:group+'-'+index,group,title:item.question,summary:item.text,date:item.date || ''
  }))).reverse().sort((a,b)=>b.date.localeCompare(a.date))
  const groups = new Map()
  const today = new Date(), yesterday = new Date()
  yesterday.setDate(today.getDate()-1)
  for (const item of entries) {
    if(![item.title,item.text].join(' ').toLowerCase().includes(filter.toLowerCase())) continue
    const day = new Date(item.date)
    const label = !item.date?'Сохранённые':day.toDateString()===today.toDateString()?'Сегодня':day.toDateString()===yesterday.toDateString()?'Вчера':day.toLocaleDateString('ru-RU',{day:'numeric',month:'long',year:'numeric'})
    if (!groups.has(label)) groups.set(label,[])
    groups.get(label).push(item)
  }
  const visit=id=>open('detail',entries.find(t=>t.id===id))
  const ShieldIcon=privacy?ShieldCheck:Shield
  return <div inert={locked} aria-hidden={locked} className="echo-home font-sans">
    <header className="echo-head drag-region">
      {!locked && <TopSearchPill meetings={entries} onAIQuery={ask} onLiteralSearch={search} onOpenMeeting={visit}/>}
      <div className="echo-actions no-drag">
        {audio && <button className="echo-stop" onClick={stopAudio}><Square size={11} fill="currentColor"/> Стоп</button>}
        <button title="CV и вакансия" aria-label="CV и вакансия" onClick={()=>open('career')}><FileText size={17}/><span>Мой CV</span></button>
        <button role="switch" aria-label="Защита окна" aria-checked={privacy} title="Защита окна при демонстрации экрана. Поддержка зависит от приложения." onClick={()=>setPrivacy(!privacy)}><ShieldIcon size={18}/></button>
        <button title="Настройки" aria-label="Настройки" onClick={()=>open('settings')}><Settings size={18}/></button>
      </div>
    </header>
    <section className="echo-desk">
      <div className="echo-hero">
        <div className="echo-brand"><img alt="" width="62" height="62" src={icon}/><h1>ECHO</h1></div>
        <div className="echo-controls">
          <button className="echo-mode" aria-label="Выбрать режим" title="Выбрать режим" disabled={busy} onClick={()=>open('modes')}>
            {session.mode}<ChevronDown size={15}/>
          </button>
          <button className="echo-start" onClick={start}>{active?<AudioLines size={17}/>:<Play size={15} fill="currentColor"/>}{active?'Продолжить':'Начать'}</button>
        </div>
      </div>
      <div className="echo-nav">
        <h2><Library size={19}/>Мои записи{entries.length>0&&<span>{entries.length}</span>}</h2>
        <div className="echo-later" tabIndex={0} aria-describedby="transcript-info">
          <button disabled><UsersRound size={18}/>Полная расшифровка <span>Coming soon</span></button>
          <p role="tooltip" id="transcript-info">Здесь появится полная запись разговора с расшифровкой реплик каждого участника.</p>
        </div>
        {!!entries.length && <div className="echo-menu" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setMenu(false)}} onKeyDown={e=>{if(e.key==='Escape')setMenu(false)}}>
          <button title="Действия с сессией" aria-expanded={menu} onClick={()=>setMenu(!menu)}><MoreHorizontal size={20}/></button>
          {menu && <div className="popover">
            <button disabled={busy} onClick={()=>{save();setMenu(false)}}><Save size={14}/> Сохранить сессию</button>
            <button disabled={busy||!!audio} onClick={()=>{clear();setMenu(false)}}><Trash2 size={14}/> Очистить сессию</button>
          </div>}
        </div>}
      </div>
      <main className="echo-records">
        {filter && <button className="echo-filter" onClick={()=>search('')}>Поиск по записям «{filter}» <X size={14}/></button>}
        {[...groups].map(([label,rows])=><section key={label}>
          <h3>{label}</h3>
          {rows.map(item=>{
            const Icon=item.group==='results'?FileText:MessageSquareText
            return <button className="echo-record" key={item.id} onClick={()=>visit(item.id)}>
              <Icon size={18}/><span className="truncate">{item.title}</span>
              <small>{item.mode}</small>
              <time>{item.date?new Date(item.date).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'}):''}</time>
              <ChevronRight size={15}/>
            </button>
          })}
        </section>)}
        {!groups.size && <div className="echo-empty">
          <EchoWave/>
          <h3>{filter?'Ничего не найдено':'Здесь появятся ваши записи'}</h3>
          <p>{filter?'Попробуйте другое слово или сбросьте поиск.':'Нажмите «Начать» и задайте вопрос. Ответы ECHO останутся в этой сессии.'}</p>
        </div>}
      </main>
      <footer className="echo-footer">
        <button title="Настройки модели" onClick={()=>open('settings')}><i/>{model}</button>
        <span>Показать или скрыть <kbd>⌘</kbd><kbd>⇧</kbd><kbd>Space</kbd></span>
      </footer>
    </section>
  </div>
}

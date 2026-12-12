// Adapted from the upstream v2.7.0 Launcher and FeatureSpotlight. The two cards open local tools.
import React, {useState} from 'react'
import {motion, AnimatePresence} from 'framer-motion'
import {ArrowLeft,ArrowRight,Ghost,RefreshCw,Settings,UserSearch,LayoutGrid,Rocket,Trash2,Save,MoreHorizontal,AudioLines} from 'lucide-react'
import TopSearchPill from '../src/components/TopSearchPill'
import icon from './cube.png'
import mainui from '../src/UI_comp/mainui.png'
import calendar from '../src/UI_comp/calender.png'

function StartButton({isMeetingActive,onStartMeeting}){
  return (
    <motion.button onClick={onStartMeeting}
        whileHover={{ scale: 1.01, filter: 'brightness(1.1)' }}
        whileTap={{ scale: 0.99 }}
        transition={{ duration: 0.18, ease: 'easeOut' }}
        className="group relative overflow-hidden text-white px-6 py-3 rounded-full font-celeb font-medium tracking-normal flex items-center justify-center gap-3 backdrop-blur-xl shrink-0"
        style={{
            boxShadow: isMeetingActive
                ? 'inset 0 1px 1px rgba(255,255,255,0.7), inset 0 -1px 2px rgba(0,0,0,0.1), 0 2px 10px rgba(16,185,129,0.45), 0 0 0 1px rgba(255,255,255,0.15)'
                : 'inset 0 1px 1px rgba(255,255,255,0.7), inset 0 -1px 2px rgba(0,0,0,0.1), 0 2px 10px rgba(14,165,233,0.4), 0 0 0 1px rgba(255,255,255,0.15)',
            transition: 'box-shadow 0.5s ease-out',
        }}
    >
        {/* Blue gradient layer (idle) */}
        <div
            className="absolute inset-0 bg-gradient-to-b from-sky-400 via-sky-500 to-blue-600 transition-opacity duration-500 ease-out"
            style={{ opacity: isMeetingActive ? 0 : 1 }}
        />
        {/* Green gradient layer (meeting active) */}
        <div
            className="absolute inset-0 bg-gradient-to-b from-emerald-400 via-emerald-500 to-green-600 transition-opacity duration-500 ease-out"
            style={{ opacity: isMeetingActive ? 1 : 0 }}
        />

        {/* Top highlight band — shared between both states */}
        <div className="absolute inset-x-3 top-0 h-[40%] bg-gradient-to-b from-white/40 to-transparent blur-[2px] rounded-b-lg opacity-80 pointer-events-none z-10" />
        {/* Internal suspended-light hover glow */}
        <div className="absolute inset-0 bg-gradient-to-tr from-transparent via-white/5 to-white/10 opacity-0 group-hover:opacity-100 transition-opacity duration-700 pointer-events-none z-10" />

        {/* Button content — crossfade between idle and meeting states */}
        <div className="relative z-20 flex items-center gap-3">
            <AnimatePresence mode="wait" initial={false}>
                {isMeetingActive ? (
                    <motion.div
                        key="meeting"
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.22, ease: 'easeOut' }}
                        className="flex items-center gap-3"
                    >
                        {/* Ping live-indicator dot */}
                        <span className="relative flex h-[9px] w-[9px] shrink-0">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-60" />
                            <span className="relative inline-flex rounded-full h-[9px] w-[9px] bg-white" />
                        </span>
                        <span className="drop-shadow-[0_1px_1px_rgba(0,0,0,0.1)] text-[20px] leading-none">Meeting ongoing</span>
                    </motion.div>
                ) : (
                    <motion.div
                        key="start"
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.22, ease: 'easeOut' }}
                        className="flex items-center gap-3"
                    >
                        <img src={icon} alt="Logo" className="w-[18px] h-[18px] object-contain rounded-md drop-shadow-[0_1px_2px_rgba(0,0,0,0.1)] opacity-90" />
                        <span className="drop-shadow-[0_1px_1px_rgba(0,0,0,0.1)] text-[20px] leading-none">Start ECHO</span>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    </motion.button>
  )
}

function Cards({open,mode,model}){
  return <div className="grid grid-cols-3 gap-3 h-[198px]">
    <div className="col-span-2 relative overflow-hidden rounded-xl group select-none bg-gradient-to-br from-[#1C1C1E] to-[#151516]">
      <img src={mainui} alt="" className="absolute inset-0 w-full h-full object-cover transition-transform duration-700 group-hover:scale-110 opacity-85"/>
      <div className="absolute inset-0 bg-black/20"/>
      <div className="relative flex flex-col items-center justify-center h-full text-center -translate-y-2.5">
        <h2 className="drop-shadow-sm tracking-tight translate-y-1.5 text-[30px] leading-[1.1] font-medium text-[#E6C46A]">Profile Intelligence</h2>
        <p className="mb-2 translate-y-1.5 text-[16px] leading-[1.4] text-[#F5F7FA] opacity-90">Answers tailored to your experience</p>
        <div className="flex flex-col gap-1 translate-y-2.5 text-[12px] leading-relaxed font-medium tracking-[0.01em] text-[#E6C46A]">
          <span>Review your resume and the job description</span>
          <span>Find skill gaps and prepare for interviews</span>
        </div>
        <button onClick={()=>open('career')} className="gold flex items-center gap-2 rounded-full hover:brightness-105 active:scale-[.98] mt-2 translate-y-5 px-6 py-2 text-[13px] font-medium text-[#1C1C1E]"><Rocket size={14}/> CV &amp; Job Match <ArrowRight size={14}/></button>
      </div>
    </div>
    <div className="rounded-xl overflow-hidden relative flex flex-col text-white">
      <img src={calendar} alt="" className="absolute inset-0 w-full h-full object-cover scale-105 translate-y-[1px]"/>
      <div className="relative z-10 w-full flex flex-col items-center h-full pt-6 text-center">
        <h3 className="text-[19px] leading-tight mb-4 tracking-[-0.01em]">
          <span className="block font-semibold">Choose a mode for</span>
          <span className="block font-medium text-white/60 text-[0.95em]">your next meeting</span>
        </h3>
        <button onClick={()=>open('modes')} title={mode} className="purple flex items-center gap-2.5 pl-4 pr-5 py-2 rounded-full text-[13px] font-semibold transition-all hover:brightness-125 active:scale-[.98]"><LayoutGrid size={15}/> Meeting modes <ArrowRight size={14}/></button>
      </div>
      <div className="mode-preview">
        <div className="text-[14px] truncate">{mode}</div>
        <div className="text-[11px] text-sky-300 truncate">{model}</div>
      </div>
    </div>
  </div>
}

export default function Launcher({model,session,active,open,start,ask,privacy,setPrivacy,audio,stopAudio,save,clear,busy,locked}) {
  const [filter,search] = useState('')
  const [refreshing,setRefresh] = useState(false)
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
    const label = !item.date?'Saved':day.toDateString()===today.toDateString()?'Today':day.toDateString()===yesterday.toDateString()?'Yesterday':day.toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'})
    if (!groups.has(label)) groups.set(label,[])
    groups.get(label).push(item)
  }
  const visit=id=>open('detail',entries.find(t=>t.id===id))
  return <div inert={locked} aria-hidden={locked} className="h-full w-full flex flex-col bg-bg-primary text-text-primary font-sans overflow-hidden">
    <header className="relative w-full h-[40px] shrink-0 flex items-center justify-between drag-region select-none bg-bg-secondary border-b border-border-subtle z-[200]">
      <div className="flex items-center gap-1 no-drag ml-[70px]">
        <button title="Back" className="p-1 mt-1 ml-2 text-text-secondary disabled:opacity-30" disabled={!active&&!filter} onClick={()=>filter?search(''):start()}><ArrowLeft size={16}/></button>
      </div>
      {!locked && <TopSearchPill meetings={entries} onAIQuery={ask} onLiteralSearch={search} onOpenMeeting={visit}/>}
      <div className="flex items-center gap-1 no-drag mr-1 launcher-actions">
        {audio && <button className="text-red-400" onClick={stopAudio}><AudioLines size={16}/> Stop</button>}
        <button title="Profile Intelligence" aria-label="CV и вакансия" onClick={()=>open('career')}><UserSearch size={18}/></button>
        <button title="Modes" onClick={()=>open('modes')}><LayoutGrid size={18}/></button>
        <button title="Settings" aria-label="Настройки" onClick={()=>open('settings')}><Settings size={18}/></button>
      </div>
    </header>
    <div className="relative flex-1 flex flex-col overflow-hidden">
      {privacy && <div className="absolute inset-1 border-2 border-dashed rounded-2xl pointer-events-none z-[100] border-white/20"/>}
      <section className="bg-bg-elevated px-8 pt-6 pb-8 border-b border-border-subtle shrink-0">
        <div className="max-w-4xl mx-auto space-y-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <h1 className="text-3xl font-celeb-light font-medium tracking-wide drop-shadow-sm">My ECHO</h1>
              <button title="Refresh State" disabled={refreshing} onClick={()=>{setRefresh(true);search('');setTimeout(()=>setRefresh(false),650)}} className="p-2 text-text-secondary hover:text-text-primary rounded-full hover:bg-white/10"><RefreshCw className={refreshing?'animate-spin':''} size={18}/></button>
              <button role="switch" aria-checked={privacy} title="Защита окна macOS при демонстрации экрана. Поддержка зависит от приложения." onClick={()=>setPrivacy(!privacy)} className="flex items-center gap-3 border rounded-full px-3 py-1.5 min-w-[140px] bg-[#101011] border-border-muted">
                <Ghost size={14} className={privacy?'fill-white':'text-text-secondary'}/>
                <span className="text-xs font-medium flex-1 text-text-secondary">{privacy?'Undetectable':'Detectable'}</span>
                <div className={'w-8 h-4 rounded-full relative '+(privacy?'bg-accent-primary':'bg-bg-toggle-switch')}><div className={'absolute top-0.5 w-3 h-3 rounded-full bg-white shadow-sm transition-all '+(privacy?'left-[18px]':'left-0.5')}/></div>
              </button>
            </div>
            <StartButton isMeetingActive={active} onStartMeeting={start}/>
          </div>
          <Cards model={model} open={open} mode={session.mode}/>
        </div>
      </section>
      <main className="flex-1 overflow-y-auto bg-bg-primary px-8 py-8">
        <div className="max-w-4xl mx-auto history-list relative">
          {entries.length>0 && <div className="absolute top-0 right-3 z-10">
            <button title="Session" className="text-text-secondary hover:text-white" onClick={()=>setMenu(!menu)}><MoreHorizontal size={20}/></button>
            {menu && <div className="popover">
              <button disabled={busy} onClick={()=>{save();setMenu(false)}}><Save size={14}/> Save session</button>
              <button disabled={busy||!!audio} onClick={()=>{clear();setMenu(false)}}><Trash2 size={14}/> Clear session</button>
            </div>}
          </div>}
          {filter && <button className="text-sm text-text-secondary" onClick={()=>search('')}>Results for “{filter}” ×</button>}
          {[...groups].map(([label,rows])=><section key={label}>
            <h3 className="text-[13px] font-medium text-text-secondary mb-3 pl-1">{label}</h3>
            <div className="space-y-1">{rows.map(item=><button key={item.id} className="w-full flex items-center justify-between px-3 py-2 rounded-lg hover:bg-bg-elevated" onClick={()=>visit(item.id)}>
              <span className="font-medium text-[14px] max-w-[60%] truncate">{item.title}</span>
              <div className="flex items-center gap-4">
                {item.elapsed!=null && <span className="bg-bg-elevated text-text-secondary text-[9px] px-1.5 py-0.5 rounded-full font-medium min-w-[35px] tracking-wide">{new Date(item.elapsed).toISOString().slice(14,19)}</span>}
                <span className="text-[13px] text-text-secondary font-medium min-w-[60px] text-right">{item.date?new Date(item.date).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'}).toLowerCase():item.mode}</span>
              </div>
            </button>)}</div>
          </section>)}
          {!groups.size && <div className="p-4 text-text-tertiary text-sm">{filter?'No matching results.':'No recent meetings.'}</div>}
        </div>
      </main>
    </div>
  </div>
}

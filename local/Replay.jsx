import React,{useEffect,useRef,useState} from 'react'
import {AudioLines,ChevronDown,ChevronUp,ChevronLeft,ChevronRight,Square,Play,Pause,ArrowUp,Copy,Check,RotateCcw} from 'lucide-react'
import {speechTime} from './rooms.mjs'
import {replayAt,replayTimes,replayCaption} from './replay.mjs'

export default function Replay({c,brand}){
  const {t,replay:{url,timings,height},detail:{turns}}=c
  const video=useRef(),output=useRef()
  const [time,tick]=useState(0),[paused,pause]=useState(true),[folded,fold]=useState(false)
  const [karaoke,toggle]=useState(c.karaoke),[copied,mark]=useState(null),[error,fail]=useState('')
  const times=replayTimes(turns,timings)
  const {index,visible}=replayAt(times,time)
  const caption=replayCaption(c.detail,times,time)
  const row=visible?turns[index]:null
  const [input,edit]=useState(''),[extra,show]=useState(null)
  const clarification=visible&&extra?.index===index?extra:null
  const text=clarification?.text||row?.text
  const [cloud,setCloud]=useState(false)
  async function ask(e){
    e.preventDefault()
    if(!input.trim()||c.request||!visible)return
    video.current.pause()
    if(cloud&&!confirm(t('Передать в OpenAI ваш запрос, текущий вопрос и сохранённый ответ? API оплачивается отдельно.','Send your request, current question and saved answer to OpenAI? API charges apply.','Передати OpenAI запит, поточне питання і збережену відповідь? API оплачується окремо.')))return
    fail('')
    try{
      const answer=await c.requestAnswer({live:true,partner:true,input,cloud,confirmed:cloud,
        meetings:[{notes:row.question}],history:[{question:row.question,answer:row.text}]})
      show({index,...answer});edit('')
    }catch(e){fail(e.message)}
  }
  const words=visible?text.split(/(\s+)/):[]
  const cursor=visible&&!clarification?Math.floor((time-times[index][1])*2.4):-1
  useEffect(()=>{
    const box=output.current
    if(!box)return
    if(clarification){box.scrollTop=0;return}
    const word=box.querySelector('[aria-current]')
    if(!word)box.scrollTop=cursor>0&&karaoke?box.scrollHeight:0
    else if(word.offsetTop<box.scrollTop||word.offsetTop+word.offsetHeight>box.scrollTop+box.clientHeight)
      box.scrollTop=word.offsetTop-20
  },[cursor,index,karaoke,folded,clarification])
  const close=()=>{if(c.request)window.assistant.stop();c.replay=null;c.render()}
  const seek=n=>{show(null);video.current.currentTime=times[n][0];tick(times[n][0])}
  const play=()=>paused?video.current.play().catch(e=>fail(e.message)):video.current.pause()
  const label=t('Повтор','Replay','Повтор')
  return <div className="float replay" style={{'--available':height+'px'}}>
    <header>{brand}<small className="recording">{label} · {speechTime(Math.floor(time))}</small>
      <button aria-label={t('Свернуть подсказки','Toggle answers','Згорнути підказки')} aria-expanded={!folded} onClick={()=>fold(!folded)}>{folded?<ChevronDown/>:<ChevronUp/>}</button>
      <button className="stop" aria-label={t('К конспекту','Back to notes','До нотаток')} onClick={close}><Square fill="currentColor"/></button>
    </header>
    {!folded&&<section>
      <div className="row live-meta"><AudioLines/>{label}
        <button id="karaoke" aria-pressed={karaoke} aria-description={t('Подсветка по времени без микрофона','Timed highlighting without microphone','Підсвічування за часом без мікрофона')} onClick={()=>toggle(!karaoke)}>{t('Караоке','Karaoke','Караоке')}{karaoke&&<Check/>}</button>
        <span/><small className="model">{clarification?.source||row?.source}</small>
      </div>
      <div className="row history">
        <button id="prev" disabled={index<=0} aria-label={t('Назад','Back','Назад')} onClick={()=>seek(index-1)}><ChevronLeft/></button>
        <small>{index+1} / {turns.length}</small>
        <button id="next" disabled={index>=turns.length-1} aria-label={t('Далее','Next','Далі')} onClick={()=>seek(index+1)}><ChevronRight/></button>
      </div>
      <p className="subtitle" ref={el=>{if(el)el.scrollTop=el.scrollHeight}}>{caption||t('Слушаем вопрос…','Listening to the question…','Слухаємо запитання…')}</p>
      <div className="spoken" ref={output}>{!visible?'…':!karaoke||clarification?text:words.map((word,i)=>i%2?word:<span key={i} aria-current={i===2*cursor?'step':undefined} className={i<cursor*2?'read':''}>{word}</span>)}</div>
      <div className="row actions">
        <button className="primary" onClick={play}>{paused?<Play/>:<Pause/>}{paused?t('Смотреть','Play','Дивитися'):t('Пауза','Pause','Пауза')}</button>
        <button disabled={index<0} onClick={()=>seek(index)}><RotateCcw/>{t('Повторить вопрос','Replay question','Повторити питання')}</button>
        <button disabled={!visible} onClick={()=>navigator.clipboard.writeText(text).then(()=>mark(index)).catch(e=>fail(e.message))}>{copied===index?<Check/>:<Copy/>}{t('Копировать','Copy','Копіювати')}</button>
        <span/><button onClick={close}>{t('Конспект','Notes','Нотатки')}</button>
      </div>
      <form className="row composer" onSubmit={ask}>
        {clarification&&<button type="button" onClick={()=>show(null)}>{t('К ответу','Original','До відповіді')}</button>}
        {c.info.hasKeys.includes('openai')&&<button type="button" aria-pressed={cloud} onClick={()=>setCloud(!cloud)}>{cloud?'OpenAI':'Mac'}</button>}
        <input aria-label={t('Ваш вопрос','Your question','Ваше питання')} onFocus={()=>video.current.pause()} value={input} onChange={e=>edit(e.target.value)} disabled={!visible||!!c.request} maxLength={1500} placeholder={c.request?'…':t('Ваш вопрос…','Your question…','Ваше питання…')}/>
        <button disabled={!visible||!!c.request||!input.trim()} aria-label={t('Уточнить ответ','Ask','Уточнити')+(cloud?' · OpenAI':' · Mac')}><ArrowUp/></button>
      </form>
    </section>}
    {error&&<p role="alert" className="warning">{error}</p>}
    <video src={url} controls playsInline autoPlay ref={video} onTimeUpdate={e=>tick(e.target.currentTime)} onSeeked={e=>tick(e.target.currentTime)}
      onPlay={()=>{pause(false);show(null)}} onSeeking={e=>{tick(e.target.currentTime);show(null)}} onPause={()=>pause(true)} onError={()=>fail(t('Не удалось открыть MP4','Cannot play MP4','Не вдалося відкрити MP4'))}/>
  </div>
}
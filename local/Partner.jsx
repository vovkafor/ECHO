import React,{useState} from 'react'
import {Copy,ImagePlus,Check,Trash2} from 'lucide-react'
import {memory} from './partner.mjs'

export default function Partner({c}){
  const {t,room:r}=c
  const sessions=r.sessions.filter(s=>s.notes||s.result)
  const [ids,select]=useState(()=>sessions.filter(s=>s===c.detail||(!c.detail&&s===sessions[0])).map(s=>s.id))
  const [input,setInput]=useState(''),[image,attach]=useState(''),[cloud,setCloud]=useState(false)
  const [tone,setTone]=useState(0),[copied,mark]=useState('')
  const tones=[t('Мой тон','My tone','Мій тон'),t('Деловой','Professional','Діловий'),t('Разговорный','Casual','Розмовний')]
  const history=r.partnerHistory||[]
  const shown=history.filter(h=>h.ids.length===ids.length&&h.ids.every(id=>ids.includes(id)))
  const busy=!!c.request
  async function send(suggest){
    if(busy||!input.trim())return
    const context=memory(r,ids)
    if(cloud&&!confirm(t('Отправить в OpenAI этот запрос, выбранные конспекты, результаты, стиль и до 4 последних реплик чата? API может быть платным.','Send this request, selected notes, results, style and up to four chat turns to OpenAI? API charges may apply.','Надіслати в OpenAI запит, обрані нотатки, результати, стиль та до 4 повідомлень? API може бути платним.')))return
    c.error=''
    try{
      const result=await c.requestAnswer({partner:true,live:true,...context,input,image,suggest,cloud,confirmed:cloud,
        tone:[r.partnerTone||'Match the user’s wording and register','Professional','Casual'][tone]})
      setInput('');attach('');mark('')
      await c.save(r,{partnerHistory:[...history,{ids,question:input,answer:result.text,source:result.source,suggest}].slice(-40)})
    }catch(e){c.fail(e)}
  }
  async function photo(){
    try{attach(await window.assistant.capture('photo'))}catch(e){c.fail(e)}
  }
  async function copy(line){
    try{await navigator.clipboard.writeText(line);mark(line)}catch(e){c.fail(e)}
  }
  return <section className="partner stack">
    <fieldset disabled={busy} className="stack">
      <details>
        <summary>{t('Контекст встреч','Meeting context','Контекст зустрічей')} · {ids.length}/3</summary>
        <p>{t('Используются начало конспекта и результата каждой встречи и 4 последних обмена в этом чате.','Uses the beginning of each summary and result plus the last 4 exchanges in this chat.','Використовує початок нотаток і результату кожної зустрічі та 4 останні обміни в чаті.')}</p>
        {!sessions.length&&<p>{t('Здесь появятся конспекты этой комнаты.','Notes from this room will appear here.','Тут з’являться нотатки цієї кімнати.')}</p>}
        {sessions.map(s=><label key={s.id} className="row"><input type="checkbox" checked={ids.includes(s.id)} disabled={ids.length===3&&!ids.includes(s.id)} onChange={e=>select(e.target.checked?[...ids,s.id]:ids.filter(id=>id!==s.id))}/>
          {new Date(s.started).toLocaleString(c.data.lang)} · {(s.notes||s.result).slice(0,65)}</label>)}
      </details>
      <textarea aria-label={t('Сообщение','Message','Повідомлення')} rows={3} maxLength={2400} value={input} onChange={e=>setInput(e.target.value)} placeholder={t('Вставьте сообщение или спросите «Что мне поручили?»','Paste a message or ask “What was assigned to me?”','Вставте повідомлення або запитайте «Що мені доручили?»')}/>
      <div className="row">{tones.map((name,i)=><button key={i} aria-pressed={tone===i} onClick={()=>setTone(i)}>{name}</button>)}
        <span/><button disabled={cloud} aria-label={t('Фото · локально','Photo · local','Фото · локально')} onClick={image?()=>attach(''):photo}>{image?<><img width="44" src={'data:image/jpeg;base64,'+image}/><Trash2/></>:<ImagePlus/>}</button></div>
      {!tone&&<input aria-label={tones[0]} maxLength={300} placeholder={t('Мой стиль, например «Коротко, на ты»','My style, e.g. short and friendly','Мій стиль, наприклад «Коротко, на ти»')} value={r.partnerTone||''} onChange={e=>c.save(r,{partnerTone:e.target.value})}/>}
      <div className="row">
        <label><input type="checkbox" disabled={!!image||!c.info.hasKeys.includes('openai')} checked={cloud} onChange={e=>setCloud(e.target.checked)}/> OpenAI API</label>
        {!c.info.hasKeys.includes('openai')&&<small>{t('Ключ в настройках','Key in Settings','Ключ у налаштуваннях')}</small>}
        <span/><button id="askPartner" disabled={!input.trim()} onClick={()=>send(false)}>{t('Спросить','Ask','Запитати')}</button>
        <button id="suggest" className="primary" disabled={!input.trim()} onClick={()=>send(true)}>{t('Предложить ответы','Suggest replies','Запропонувати відповіді')}</button>
      </div>
    </fieldset>
    {busy&&<button onClick={()=>window.assistant.stop()}>{t('Остановить','Stop','Зупинити')}</button>}
    <div aria-live="polite">{shown.slice().reverse().map((h,i)=><article key={i}>
      <small>{h.question} · {h.source}</small>
      {(h.suggest?h.answer.split('\n'):[h.answer]).map((line,j)=><button key={j} className="reply" title={t('Копировать','Copy','Копіювати')} onClick={()=>copy(line)}>{line}{copied===line?<Check/>:<Copy/>}</button>)}
    </article>)}</div>
    {!!history.length&&<button disabled={busy} onClick={()=>{if(confirm(t('Удалить все чаты этой комнаты?','Delete all chats in this room?','Видалити всі чати кімнати?')))c.save(r,{partnerHistory:[]})}}><Trash2/>{t('Очистить чаты комнаты','Clear room chats','Очистити чати кімнати')}</button>}
  </section>
}
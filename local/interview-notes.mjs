import {question,spokenCue} from './live.mjs'
import {speechTime} from './rooms.mjs'

// Keep short extracts with timestamps. A channel is not a person's name,
// a question is not evidence, and a suggestion may never have been spoken.
const labels={
  en:['Next steps','Still open','From the conversation','Screen exercises','Interview questions'],
  ru:['Следующие шаги','Открытые вопросы','Из разговора','Задания с экрана','Вопросы интервью'],
  uk:['Наступні кроки','Відкриті питання','З розмови','Завдання з екрана','Запитання співбесіди']
}
const next=/\b(?:will|agreed|committed|scheduled|due|deadline|action item|next step|going to (?:send|share|review))\b|['’]ll\b|договорил|согласовал|надішл|домовил|відправ|узгодил|отправ|пришл|дедлайн|до (?:понед|втор|сред|четвер|пятниц|суббот|воскрес)/iu
const open=/\b(?:still open|not (?:decided|scheduled|confirmed|set)|undecided|pending|unresolved|to be (?:decided|confirmed)|tbd)\b|пока не|ще не|остаётся откры|залишається відкрит/iu
const reference=/\b(?:on (?:the )?screen|this slide|shown here|this (?:chart|incident|diagram|table|screenshot))\b|на экране|на екрані/iu
const clean=s=>s.replace(/\s+/g,' ').trim().replace(/[\\<>\[\]*_\x60]/g,'\\$&')
// Strip desktop chrome before using a frame for either answers or notes.
export function slideText(frame){
  const chrome=/|(?:File Edit|Edit View|Window Help|Файл Правка|Вид Окно|Файл Редагування|Вікно Довідка)|(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun|Пн|Вт|Ср|Чт|Пт|Сб|Вс|Нд)[,. ]+.{0,22}\d{1,2}:\d\d/i
  return frame.split('\n').filter(line=>!chrome.test(line)).join('\n').replace(/\bAPl\b/g,'API').trim()
}
export function visualEvidence(q,frame,screenOnly=false){
  if(!frame||(!screenOnly&&!reference.test(q)))return ''
  const lines=slideText(frame).split('\n').map(s=>s.trim()).filter(s=>s.length>3&&s!==q&&
    !/https?:|@|password|token|secret|api[_ -]?key|парол/i.test(s))
  // Avoid persisting the unrelated contents of a busy desktop.
  if(lines.length>8||lines.join(' ').length>540)return ''
  return [...new Set(lines)].join(' · ').slice(0,340)
}

export function interviewNotes(item,language){
  const groups=labels[language]||labels.en
  const buckets=groups.map(()=>[])
  const seen=new Set()
  function add(i,row,text){
    const key=i+text.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
    if(seen.has(key))return
    seen.add(key)
    const value=clean(text)
    buckets[i].push('- '+speechTime(row.at)+' · '+(value.length>380?value.slice(0,377)+'…':value))
  }
  // Keep the raw mic transcript available without treating a rehearsal as a decision.
  const hasInterviewer=item.lines.some(row=>row.source==='system'&&spokenCue(row.text))
  for(const row of item.lines){
    if(hasInterviewer&&row.source==='mic')continue
    const s=row.text.trim()
    if(!s)continue
    if(row.source==='screen'||row.visual){add(3,row,[row.visual,s].filter(Boolean).join(' — '));continue}
    const cue=spokenCue(s)
    if(cue&&question(cue)){add(4,row,cue);continue}
    if(cue&&!next.test(s)&&!open.test(s)&&s.length<65)continue
    if(open.test(s)){add(1,row,s);continue}
    if(next.test(s)){add(0,row,s);continue}
    if(s.length>=12)add(2,row,s)
  }
  for(const turn of item.turns){
    if(turn.question&&!item.lines.some(l=>l.text===turn.question||spokenCue(l.text)===turn.question))add(4,turn,turn.question)
  }
  return buckets.map((rows,i)=>{
    if(!rows.length)return ''
    const cap=[20,12,8,8,Infinity][i]
    const picks=rows.length<=cap?rows:Array.from({length:cap},(_,n)=>rows[Math.round(n*(rows.length-1)/(cap-1))])
    return '### '+groups[i]+'\n'+picks.join('\n')
  }).filter(Boolean).join('\n\n')
}

export const languages={en:'English',ru:'Русский',uk:'Українська'}
export const locales={en:'en-US',ru:'ru-RU',uk:'uk-UA'}
export const kinds=['interview','study','work']
export function room(kind,title=''){
  const language=kind==='interview'?'en':'ru'
  return {kind,title,id:crypto.randomUUID(),style:'brief',language,speech:language,
    cv:'',job:'',interviewNotes:'',custom:'',sessions:[],capture:true,mic:true,auto:true}
}
export function migrate(value={}){
  if(value.version===2 && value.rooms?.length)return value
  const rooms=kinds.map(k=>room(k))
  const first=rooms[0]
  for(const key of ['cv','job','interviewNotes','custom'])if(value[key])first[key]=value[key]
  if(first.custom)first.style='custom'
  const turns=[...(value.history||[]),...(value.results||[])]
  if(turns.length||value.context)first.sessions.push({id:crypto.randomUUID(),started:Date.parse(turns[0]?.date)||Date.now(),turns,lines:[],notes:value.context||''})
  return {version:2,rooms,selected:first.id,lang:'ru',privacy:!!value.privacy}
}
export function speechTime(seconds){
  return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(n=>String(n).padStart(2,'0')).join(':')
}
export function timeline(item,from=0,includeSuggestions=!item.recording){
  const rows=[...item.lines.slice(from)]
  for(const turn of item.turns){
    if(!turn.question || rows.some(line=>line.text===turn.question))continue
    const text=!includeSuggestions ? turn.question : turn.question+'\nSuggested answer (unverified): '+turn.text
    rows.push({source:'chat',text,at:turn.at||0})
  }
  return rows.sort((a,b)=>a.at-b.at).map(l=>speechTime(l.at)+' '+l.source+' · '+l.text).join('\n')
}
// Bound prompts by splitting at utterance boundaries; no silent truncation of early minutes.
export function chunks(text,max=7600){
  const result=[]
  while(text.length>max){
    const pivot=text.lastIndexOf('\n',max)
    const n=pivot>max/2?pivot+1:max
    result.push(text.slice(0,n));text=text.slice(n)
  }
  if(text.trim())result.push(text)
  return result
}
export function screenQuestion(text,detect){
  return text.split('\n').map(x=>x.trim()).filter(x=>x.length>8&&detect(x)).at(-1)
}

// Retain the current slide and a short, non-repeating tail of the previous slide.
export function screenExcerpt(text,previous=''){
  if(!text.trim())return ''
  const unique=[...new Set(text.split('\n').map(s=>s.trim()).filter(s=>s.length>1))]
  const body=unique.join('\n')
  const slide=body.length>1450?body.slice(0,680)+'\n…\n'+body.slice(-740):body
  const prior=previous.split('\n').filter(s=>!unique.includes(s)).join('\n').slice(-430)
  return [prior,slide].filter(Boolean).join('\n')
}

// Speaker playback may be transcribed by both microphone and system audio.
export function appendLine(lines,line){
  if(line.source==='system'||line.source==='mic'){
    const clean=text=>text.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
    const key=clean(line.text)
    const twin=key.length>=10&&lines.slice(-5).find(row=>
      row.source!=='screen'&&row.source!==line.source&&Math.abs(row.at-line.at)<=4&&clean(row.text)===key)
    if(twin){
      if(line.source==='system')Object.assign(twin,line)
      return
    }
  }
  lines.push(line)
}

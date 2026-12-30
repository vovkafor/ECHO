import {technicalQuestion} from './hybrid.mjs'
import {question,spokenCue,visualCue} from './live.mjs'
import {appendLine,screenExcerpt,chunks,locales,migrate,room,screenQuestion,timeline} from './rooms.mjs'
import {interviewNotes,visualEvidence,slideText} from './interview-notes.mjs'
import {vocabulary,normalizeSpeech} from './vocabulary.mjs'
// Match overlapping speech previews without counting repeated partials twice.
const words=text=>text.toLowerCase().split(/\s+/).map(w=>w.replace(/[^\p{L}\p{N}]/gu,''))
export function progress(answer,speech,read){
  const target=words(answer), heard=words(speech)
  // The final transcript can arrive as one long batch with a noisy tail.
  // Advance in short steps anchored by consecutive words or three matches in five.
  let cursor=read
  for(let i=2;i<heard.length;i++){
    const last=heard[i]
    if(!last)continue
    for(let j=Math.max(2,cursor);j<Math.min(cursor+12,target.length);j++){
      if(target[j]!==last)continue
      const exact=heard[i-1]===target[j-1]&&heard[i-2]===target[j-2]
      if(!exact){
        if(last.length<4||i<4||j<4)continue
        const hits=heard.slice(i-4,i).filter((w,k)=>w&&w===target[j-4+k])
        if(hits.length<2||!hits.some(w=>w!==last&&w.length>=4))continue
      }
      cursor=j+1
      break
    }
  }
  if(cursor>read||heard.length>2)return cursor
  if(heard.length===1)return heard[0].length>=5&&heard[0]===target[read]?read+1:read
  for(let j=Math.max(1,read);j<Math.min(read+12,target.length);j++){
    if(heard[0]&&heard[1]&&heard[0]===target[j-1]&&heard[1]===target[j])return j+1
  }
  return read
}
const api=window.assistant

// One writer owns the active recording, the response queue and the persisted room list.
export class Controller {
  constructor(render){
    this.render=render
    this.input='';this.error='';this.partial={};this.screen='';this.answer=''
    this.warnings=new Set()
    this.unsubscribe=api.subscribe(event=>this.event(event))
  }
  async load(){
    this.info=await api.load()
    if(this.info.notice)throw Error(this.info.notice)
    this.data=migrate(this.info.session)
    delete this.info.session
    this.render()
  }
  get room(){return this.data.rooms.find(r=>r.id===this.data.selected)}
  get karaoke(){return this.room.mic && this.room.karaoke!==false}
  get elapsed(){return Math.floor((Date.now()-this.live.started)/1000)}
  fail(error){
    this.error=error.message.replace(/^Error invoking remote method .*?: Error: /,'')
    this.render()
  }
  save(target,changes){
    if(target)Object.assign(target,changes)
    this.render()
    return api.store(this.data).catch(e=>this.fail(e))
  }
  add(kind,title){
    const next=room(kind,title.trim())
    if(kind!=='interview')next.speech=next.language=this.data.lang
    this.data.rooms.push(next)
    this.select(next.id)
  }
  select(id){
    this.error='';this.panel='';this.detail=null
    this.save(this.data,{selected:id})
  }
  async dropPdf(files,key){
    const room=this.room, previous=room[key]
    this.error=''
    try{
      const file=files[0]
      if(files.length!==1||!file.name.toLowerCase().endsWith('.pdf')||file.size>20*1024*1024||
        await file.slice(0,5).text()!=='%PDF-')
        throw Error(this.t('Выберите один PDF до 20 МБ','Choose one PDF up to 20 MB','Виберіть один PDF до 20 МБ'))
      const text=await api.capture({pdf:new Uint8Array(await file.arrayBuffer())})
      if(!text?.trim())throw Error(this.t('В PDF нет текста','No text in PDF','У PDF немає тексту'))
      if(this.room===room&&room[key]===previous)await this.save(room,{[key]:text})
    }catch(e){this.fail(e)}
  }
  async capture(source,key){
    try{
      const value=await api.capture(source)
      if(!value)return
      if(key)this.save(this.room,{[key]:value})
      else if(source==='screen')this.input=this.importedScreen=value
      else this.image=value
    }catch(e){this.fail(e)}
    this.render()
  }
  event(e){
    if(!this.extending && e.requestId && this.request===e.requestId && this.live && !this.finishing){
      if(e.start){this.model=e.start;this.answer=''}
      if(e.preview)this.answer=e.preview
      if(e.delta)this.answer+=e.delta
      this.render()
    }
    if(!this.live || this.live.id!==e.session)return
    if(e.type==='warning')this.warnings.add(e.code)
    if(e.type==='picker')this.warnings.add('picker')
    if(e.type==='ready'){this.live.started=Date.now();this.warnings.delete('picker')}
    if(e.type==='interrupted'){
      this.warnings.add('interrupted')
      this.live.recording=e.saved
      this.rec=false
    }
    if(this.karaoke&&e.source==='mic'&&this.answer&&['reading','partial','line'].includes(e.type)){
      this.read=progress(this.answer,e.text,this.read)
    }
    if(e.source==='system'&&(e.type==='caption'||e.type==='line')){
      this.caption=e.type==='caption'?e.text:''
      if(this.caption||this.live.captions?.at(-1)?.text){
        const cues=this.live.captions??=[]
        cues.push({at:(Date.now()-this.live.started)/1000,text:this.caption})
      }
    }
    if(e.type==='partial')this.partial[e.source]=e.text
    if(e.type==='line'){
      delete this.partial[e.source]
      let raw=e.text, text=normalizeSpeech(raw,this.terms)
      const interview=e.source==='system'&&this.room.kind==='interview'
      if(interview){
        const head=this.fragment
        this.fragment=null
        const index=head?this.live.lines.indexOf(head):-1
        if(index>=this.from&&this.elapsed-(e.lag||0)-head.at<=8&&!spokenCue(text.replace(/[?.!]+$/,''))){
          raw=(head.original||head.text)+' '+raw
          text=normalizeSpeech(raw,this.terms)
          this.live.lines.splice(index,1)
        }
      }
      this.line(e.source,text,e.lag,text!==raw?raw:'')
      const cue=e.source==='system'&&spokenCue(text)
      const incomplete=interview&&cue&&/\b(?:between|instead of|such as|how would you|can you|could you|tell (?:us|me) about|experience with|how would you (?:handle|design|test|implement|prevent)|what is the|what would you do if)[,.… ]*$/i.test(cue)
      if(incomplete){
        this.fragment=this.live.lines.findLast(l=>l.source==='system'&&l.text===text)
      }else if(cue){
        const greeting=/^(?:hello|hi|good (?:morning|evening|afternoon)|nice to meet you)\b/i.test(cue)
        if(!greeting||question(cue)||!this.live.turns.length&&!this.pending&&!this.request)this.enqueue(cue,true)
      }
    }
    if(e.type==='screen'){
      this.frame=this.room.kind==='interview'?slideText(e.text):e.text
      const q=screenQuestion(this.frame,line=>{
        if(this.room.kind!=='interview')return question(line)
        if(/[.…]{2,}$|…$/u.test(line)||this.partial.system||this.pending&&this.pendingSpeech)return false
        // OCR also sees partial captions and our own overlay. Require a standalone prompt.
        const stem=line.replace(/[?？]+$/u,'').trim()
        if(!question(stem))return false
        if(!/[?？]$/u.test(line)&&/^(?:what|when|who|how|why|where|which|can|could|would|did|do|have|are|is)\b/i.test(line))return false
        if(this.room.speech==='en'&&/^[а-яёіїє]/iu.test(line)&&!/[?？]$/.test(line))return false
        const signature=s=>s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'').replace(/l/g,'i')
        return ![this.lastQuestion,this.answer].some(s=>s&&signature(s).includes(signature(stem)))
      })
      this.screen=screenExcerpt(this.frame,q&&q!==this.lastScreen?'':this.screen)
      if(q && q!==this.lastScreen){
        this.line('screen',q)
        this.enqueue(q)
      }
      this.lastScreen=q
    }
    this.render()
  }
  line(source,text,lag=0,original=''){
    const visual=this.room.kind==='interview'?visualEvidence(text,this.frame,source==='screen'):''
    appendLine(this.live.lines,{at:Math.max(0,Math.round(this.elapsed-lag)),source,text,
      ...(visual&&{visual}),...(original&&{original})})
    void this.save()
  }
  enqueue(text,spoken=false){
    if(this.finishing)return
    if(!spoken&&this.pending&&this.pendingSpeech)return
    const signature=text.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
    if(signature===this.signature && Date.now()-this.asked<22000)return
    if(this.extending&&spoken)void this.cancel().catch(e=>this.fail(e))
    if(!this.room.auto)return
    this.signature=signature;this.asked=Date.now()
    this.pendingSpeech=spoken
    this.pending=text
    clearTimeout(this.timer)
    this.timer=setTimeout(()=>this.drain(),spoken?90:350)
  }
  drain(){
    if(!this.pending||this.request||!this.live||this.finishing||this.starting)return
    const q=this.pending
    this.pending=''
    void this.ask('reply',q,true,this.pendingSpeech)
  }
  setHybrid(value){
    if(value&&(!this.info.codexAvailable||!confirm(this.t(
      'Отправлять текст сложных технических вопросов в Codex через ChatGPT до конца встречи? В самом вопросе могут быть личные данные. Действуют лимиты подписки.',
      'Send complex technical questions to Codex via ChatGPT for this meeting? Questions may contain personal data. Plan limits apply.',
      'Надсилати складні технічні питання в Codex через ChatGPT до кінця зустрічі? У самих питаннях можуть бути особисті дані. Діють ліміти підписки.'
    ))))return false
    this.hybrid=value
    if(!value)this.stopSecondary()
    this.render()
    return true
  }
  stopSecondary(){
    if(!this.secondary)return
    this.secondary=null
    void api.codex(null).catch(()=>{})
  }
  async alternative(row,data){
    this.secondary=row
    try{
      const result=await api.codex({...data,confirmed:true})
      if(this.secondary===row&&result?.text)row.codex=result
    }catch{
      if(this.secondary===row)this.codexError=true
    }finally{
      if(this.secondary===row){
        this.secondary=null
        if(row.codex&&this.live?.turns.includes(row))void this.save()
        this.render()
      }
    }
  }
  async start(openai=false,hybrid=false){
    if(this.live||this.request)return
    if((openai&&hybrid)||!this.setHybrid(hybrid===true))return
    if(openai===true&&!confirm(this.t(
      'Отправлять в OpenAI текст для ответов на этой встрече? Он может включать расшифровку, CV, текст экрана и прошлые заметки. API оплачивается отдельно. Аудио и изображения остаются на Mac.',
      'Send answer prompts for this session to OpenAI? They can include transcripts, CV, screen text and prior notes. API charges apply. Audio and images stay on your Mac.',
      'Надсилати OpenAI текст для відповідей цієї зустрічі? Він може містити розшифрування, CV, текст екрана і попередні нотатки. API оплачується окремо. Аудіо й зображення залишаються на Mac.'
    )))return
    this.codexError=false
    this.liveOpenAI=openai===true
    this.starting=true;this.error='';this.warnings.clear()
    this.live={id:crypto.randomUUID(),started:Date.now(),lines:[],turns:[],notes:''}
    this.fragment=null
    this.from=this.turnIndex=0
    this.cursor=-1;this.positions=[];this.heardAt=0
    this.terms=this.room.kind==='interview'?vocabulary(this.room.cv,this.room.interviewNotes):[]
    this.read=0
    this.frame=this.screen=this.lastScreen=this.signature=this.input=this.answer=this.model=this.pending=this.image=''
    this.lastQuestion=this.caption='';this.partial={};this.folded=false;this.panel='';this.detail=null
    this.rec=false
    this.render()
    try{
      if(this.room.capture){
        this.rec=await api.begin({id:this.live.id,locale:locales[this.room.speech],mic:this.room.mic,terms:this.terms})
        if(!this.rec){
          this.live=null
          this.error=this.t('Запись отменена. Можно начать снова.','Recording cancelled. You can start again.','Запис скасовано. Спробуйте ще раз.')
          return
        }
        this.live.recording=true
      }
      this.room.sessions.unshift(this.live)
      await this.save()
    }catch(e){
      this.live=null
      this.warnings.delete('picker');this.warnings.add('capture');this.rec=false;this.fail(e)
    }finally{this.starting=false;this.render();this.drain()}
  }
  async requestAnswer(args){
    this.request=crypto.randomUUID()
    this.render()
    try{return await api.run({...args,openaiSession:!!this.live&&this.liveOpenAI===true,requestId:this.request})}
    finally{this.request=null;this.render()}
  }
  move(step){
    if(!this.live||this.request||this.finishing)return
    const index=this.cursor+step
    if(index<this.turnIndex||!this.live.turns[index])return
    if(step&&this.cursor>=0)this.positions[this.cursor]=this.read
    const row=this.live.turns[index]
    this.cursor=index
    this.answer=row.text;this.model=row.source;this.lastQuestion=row.question
    this.read=this.positions[index]||0
    this.error=''
    this.render()
  }
  get newQuestion(){
    const recent=this.live?.lines.slice(this.heardAt)
    return this.partial.system||(this.pendingSpeech&&this.pending)||recent?.findLast(l=>l.source==='system')?.text||this.pending||recent?.findLast(l=>l.source==='screen')?.text
  }
  get canExtend(){
    return !!this.live&&!this.starting&&!this.finishing&&!this.request&&!this.pending&&
      this.cursor>=this.turnIndex&&!!this.live.turns[this.cursor]?.text
  }
  async extend(){
    if(!this.canExtend)return
    const row=this.live.turns[this.cursor]
    const {kind,language,cv,interviewNotes}=this.room
    this.extending=true
    this.error=''
    const turn=this.requestAnswer({live:true,action:'continue',input:row.question,context:row.text,
      kind,language,cv,interviewNotes})
    this.inflight=turn
    try{
      const response=await turn
      if(this.inflight!==turn||this.pending||this.finishing)return
      const extra=response.text.trim()
      if(!extra||row.text.toLowerCase().includes(extra.toLowerCase())){
        this.error=this.t('Новых деталей нет','No new details','Нових деталей немає')
        return
      }
      this.read=row.text.trim().split(/\s+/).length
      row.text=row.text.trimEnd()+'\n\n'+extra
      this.model=row.source=response.source
      this.answer=row.text
      await this.save()
    }catch(e){if(this.inflight===turn)this.fail(e)}
    finally{
      this.extending=false
      if(this.inflight===turn)this.inflight=null
      this.render()
      this.drain()
    }
  }
  async answerNew(){
    if(this.input.trim()&&!this.request)return this.ask()
    const q=this.newQuestion
    if(!q||this.finishing)return
    const spoken=q===this.partial.system||!!(this.pendingSpeech&&q===this.pending)||
      this.live.lines.slice(this.heardAt).some(l=>l.source==='system'&&l.text===q)
    clearTimeout(this.timer)
    if(this.request){
      this.pending=q;this.pendingSpeech=spoken
      this.render()
      return
    }
    this.pending=''
    await this.ask('reply',q,true,spoken)
  }
  async ask(action='reply',input=this.input,automatic=false,spoken=false){
    if(this.request||this.finishing||!this.live||this.starting)return
    const {style,kind,custom,language,cv,interviewNotes}=this.room
    const context=[timeline({...this.live,turns:[],lines:this.live.lines.slice(this.from).slice(-50)}),...Object.values(this.partial)].filter(Boolean).join('\n')
    const history=this.live.turns.slice(this.turnIndex,this.cursor+1)
    const onScreen=automatic&&input===this.lastScreen
    const image=automatic?null:this.image
    if(!input.trim()&&!context&&!this.screen&&!image&&!history.length){
      this.warnings.add('empty');this.render();return
    }
    if(this.cursor>=this.turnIndex)this.positions[this.cursor]=this.read
    this.heardAt=this.live.lines.length
    this.warnings.delete('empty')
    this.read=0
    this.error=this.answer=''
    const spokenLine=!image&&action==='reply'
      ?this.live.lines.slice(this.from).findLast(l=>l.source!=='mic'&&question(l.text)):null
    const spokenQuestion=spokenLine?.text
    this.lastQuestion=input||spokenQuestion||(action==='code'?this.t('Код','Code','Код'):'')||this.lastScreen||context.slice(-130)||this.screen.slice(-130)||(image?this.t('Изображение','Image','Зображення'):'')
    if(!automatic)this.pending=''
    const at=this.elapsed
    const prior=kind==='work'&&this.room.sessions.find(s=>s!==this.live&&(s.result||s.notes))
    const brief=prior?'Confirmed results: '+(prior.result||'none').slice(0,3000)+'\nPrior notes (plans only): '+(prior.notes||'').slice(0,1600):''
    const frameSession=!image&&this.rec&&(action==='code'||visualCue(input||spokenQuestion||''))?this.live.id:undefined
    this.stopSecondary()
    this.codexError=false
    let backup
    const row={question:this.lastQuestion,at}
    const q=input||spokenQuestion||''
    const allowed=automatic?spoken:input?input!==this.importedScreen:spokenLine?.source==='system'
    if(this.hybrid&&!onScreen&&!frameSession){
      if(image&&!automatic&&confirm(this.t(
        'Отправить прикреплённое изображение и введённый вопрос в Codex?',
        'Send the attached image and typed question to Codex?',
        'Надіслати прикріплене зображення та введене питання в Codex?'
      )))backup=this.alternative(row,{input:input||'Explain the image and any code or errors shown.',language,image,manual:true,shareImage:true})
      else if(!image&&allowed&&action==='reply'&&technicalQuestion(q))
        backup=this.alternative(row,{input:q,language})
    }
    const turn=this.requestAnswer({live:true,kind,action,language,style,custom:style==='custom'?custom:'',
      cv,interviewNotes,context:onScreen?'':context||(!input&&!this.screen&&!image?history.at(-1)?.question:''),
      screen:this.screen,input:input||spokenQuestion||'',
      brief,frameSession,history:onScreen?[]:history.slice(-2),image})
    this.inflight=turn
    try{
      let response
      try{
        response=await turn
        if(!response?.text?.trim())throw Error('Empty answer')
      }catch(error){
        if(this.inflight!==turn)return
        await backup
        if(this.inflight!==turn)return
        if(!row.codex)throw error
        response=row.codex
        delete row.codex
      }
      if(this.inflight!==turn)return
      this.answer=response.text
      this.model=response.source
      this.cursor=this.live.turns.length
      this.live.turns.push(Object.assign(row,response,{answeredAt:(Date.now()-this.live.started)/1000}))
      if(!automatic){if(this.input===input)this.input='';this.image=''}
      this.save()
    }catch(e){
      if(this.inflight===turn){
        const previous=this.live.turns[this.cursor]
        if(previous)this.move(0)
        else this.answer=''
        this.fail(e)
      }
    }
    finally{if(this.inflight===turn){this.inflight=null;this.render()}this.drain()}
  }
  async cancel(){
    this.stopSecondary()
    const old=this.inflight
    this.inflight=null
    if(old){await api.stop();await old.catch(()=>{})}
  }
  async reset(){
    this.pending='';clearTimeout(this.timer)
    await this.cancel()
    this.fragment=null
    this.from=this.live.lines.length;this.turnIndex=this.live.turns.length
    this.cursor=this.turnIndex-1;this.positions=[];this.heardAt=this.from
    this.caption='';this.partial={}
    this.read=0
    this.frame=this.screen=this.answer=this.model=this.input=this.image=this.error=this.signature=this.lastScreen=this.lastQuestion=''
    this.warnings.delete('empty')
    this.render()
  }
  async finish(){
    if(this.finishing||!this.live)return
    if(this.starting){
      if(this.room.capture)await api.end()
      return
    }
    this.finishing=true;this.pending='';this.folded=false
    this.render()
    const item=this.live
    item.ended=Date.now()
    try{
      const close=this.rec?api.end():null
      await this.cancel()
      if(close){
        item.recording=await close
        if(!item.recording)this.error='MP4 · '+this.t('Запись прервана','Recording interrupted','Запис перервано')
      }
    }catch(e){this.fail(e)}
    this.rec=false;this.live=null;this.detail=item
    this.save()
    await this.notes(item)
    this.finishing=false
    this.render()
  }
  async prepareWork(item){
    if(this.request||this.room.kind!=='work'||!item.notes||!this.room.sessions.includes(item))return
    try{
      const response=await this.requestAnswer({live:true,kind:'work',action:'workDraft',language:this.room.language,context:item.notes})
      await this.save(item,{draft:response.text})
    }catch(e){this.fail(e)}
  }
  async notes(item){
    const parts=chunks(timeline(item,0,this.room.kind==='study'||(this.room.kind==='interview'&&!item.recording)))
    if(!parts.length)return
    const {language,kind}=this.room
    if(kind==='study'&&item.turns.length){
      const lang=language==='auto'?this.room.speech:language
      const [guide,spoken]=({en:['Practice · suggested answers','What I said'],ru:['Для повторения · подсказки','Мои ответы'],uk:['Для повторення · підказки','Мої відповіді']})[lang]||['Practice','My answers']
      const quote=text=>text.split('\n').map(line=>'> '+line.replace(/[\\*_<>[\]\x60]/g,'\\$&')).join('\n')
      const replies=item.lines.filter(l=>l.source==='mic').map(l=>quote(l.text))
      item.notes=['### '+guide,...item.turns.map((t,i)=>(i+1)+'. '+t.question+'\n\n'+quote(t.text)),
        ...(replies.length?['### '+spoken,...replies]:[])].join('\n\n')
      await this.save()
      return
    }
    if(kind==='work'&&item.lines.length&&item.lines.every(l=>l.source==='system'&&question(l.text))){
      item.notes='### '+({en:'Open questions',ru:'Открытые вопросы',uk:'Відкриті питання'}[language==='auto'?this.room.speech:language])+'\n'+item.lines.map(l=>'- '+l.text).join('\n')
      await this.save()
      return
    }
    if(kind==='interview'&&item.recording&&item.lines.length){
      item.notes=interviewNotes(item,language==='auto'?this.room.speech:language)
      await this.save()
      return
    }
    const summarize=async context=>(await this.requestAnswer({live:true,action:'notes',language,kind,context})).text
    try{
      const summaries=[]
      for(const part of parts)summaries.push(await summarize(part))
      const joined=summaries.join('\n\n')
      item.notes=parts.length>1&&joined.length<=9900?await summarize(joined):joined
      this.save()
    }catch(e){this.fail(e)}
  }
  async career(action,label){
    const {cv,job}=this.room
    this.error=''
    try{
      const result=await this.requestAnswer({mode:'Ассистент',action,cv,job})
      this.room.sessions.unshift({id:crypto.randomUUID(),started:Date.now(),lines:[],turns:[{...result,question:label}],notes:''})
      this.detail=this.room.sessions[0];this.panel=''
      this.save()
    }catch(e){this.fail(e)}
  }
  async remove(item){
    if(item.recording)await api.video({id:item.id,remove:true})
    this.room.partnerHistory=this.room.partnerHistory?.filter(h=>!h.ids.includes(item.id))
    this.room.sessions=this.room.sessions.filter(v=>v!==item)
    this.detail=null;this.save()
  }
}

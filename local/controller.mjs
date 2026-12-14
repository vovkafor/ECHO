import {question} from './live.mjs'
import {appendLine,screenExcerpt,chunks,locales,migrate,room,screenQuestion,timeline} from './rooms.mjs'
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
  async capture(source,key){
    try{
      const value=await api.capture(source)
      if(!value)return
      if(key)this.save(this.room,{[key]:value})
      else if(source==='screen')this.input=value
      else this.image=value
    }catch(e){this.fail(e)}
    this.render()
  }
  event(e){
    if(e.requestId && this.request===e.requestId && this.live && !this.finishing){
      if(e.start){this.model=e.start;this.answer=''}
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
    if(e.type==='partial')this.partial[e.source]=e.text
    if(e.type==='line'){
      delete this.partial[e.source]
      this.line(e.source,e.text,e.lag)
      if(e.source==='system' && question(e.text))this.enqueue(e.text)
    }
    if(e.type==='screen'){
      const q=screenQuestion(e.text,question)
      this.screen=screenExcerpt(e.text,q&&q!==this.lastScreen?'':this.screen)
      if(q && q!==this.lastScreen){
        this.line('screen',q)
        this.enqueue(q)
      }
      this.lastScreen=q
    }
    this.render()
  }
  line(source,text,lag=0){
    appendLine(this.live.lines,{at:Math.max(0,Math.round(this.elapsed-lag)),source,text})
    void this.save()
  }
  enqueue(text){
    if(!this.room.auto||this.finishing)return
    const signature=text.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
    if(signature===this.signature && Date.now()-this.asked<22000)return
    this.signature=signature;this.asked=Date.now()
    this.pending=text
    clearTimeout(this.timer)
    this.timer=setTimeout(()=>this.drain(),350)
  }
  drain(){
    if(!this.pending||this.request||!this.live||this.finishing||this.starting)return
    const q=this.pending
    this.pending=''
    void this.ask('reply',q,true)
  }
  async start(){
    if(this.live||this.request)return
    this.starting=true;this.error='';this.warnings.clear()
    this.live={id:crypto.randomUUID(),started:Date.now(),lines:[],turns:[],notes:''}
    this.from=this.turnIndex=0
    this.screen=this.lastScreen=this.signature=this.input=this.answer=this.model=this.pending=this.image=''
    this.lastQuestion='';this.partial={};this.folded=false;this.panel='';this.detail=null
    this.rec=false
    this.render()
    try{
      if(this.room.capture){
        this.rec=await api.begin({id:this.live.id,locale:locales[this.room.speech],mic:this.room.mic})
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
    try{return await api.run({...args,requestId:this.request})}
    finally{this.request=null;this.render()}
  }
  async ask(action='reply',input=this.input,automatic=false){
    if(this.request||this.finishing||!this.live||this.starting)return
    const {style,kind,custom,language,cv,interviewNotes}=this.room
    const context=[timeline({...this.live,turns:[],lines:this.live.lines.slice(this.from).slice(-50)}),...Object.values(this.partial)].filter(Boolean).join('\n')
    const history=this.live.turns.slice(this.turnIndex)
    const onScreen=automatic&&input===this.lastScreen
    const image=automatic?null:this.image
    if(!input.trim()&&!context&&!this.screen&&!image&&!history.length){
      this.warnings.add('empty');this.render();return
    }
    this.warnings.delete('empty')
    this.error=this.answer=''
    this.lastQuestion=input||this.lastScreen||context.slice(-130)||this.screen.slice(-130)||(image?this.t('Изображение','Image','Зображення'):'')
    if(!automatic)this.pending=''
    const at=this.elapsed
    const turn=this.requestAnswer({live:true,kind,action,language,style,custom:style==='custom'?custom:'',
      cv,interviewNotes,context:onScreen?'':context||(!input&&!this.screen&&!image?history.at(-1)?.question:''),
      screen:this.screen,input,history:onScreen?[]:history.slice(-2),image})
    this.inflight=turn
    try{
      const response=await turn
      if(this.inflight!==turn)return
      this.answer=response.text
      this.model=response.source
      this.live.turns.push({...response,question:this.lastQuestion,at})
      if(!automatic){if(this.input===input)this.input='';this.image=''}
      this.save()
    }catch(e){if(this.inflight===turn)this.fail(e)}
    finally{if(this.inflight===turn)this.inflight=null;this.drain()}
  }
  async cancel(){
    const old=this.inflight
    this.inflight=null
    if(old){await api.stop();await old.catch(()=>{})}
  }
  async reset(){
    this.pending='';clearTimeout(this.timer)
    await this.cancel()
    this.from=this.live.lines.length;this.turnIndex=this.live.turns.length
    this.partial={}
    this.screen=this.answer=this.model=this.input=this.image=this.error=this.signature=this.lastScreen=this.lastQuestion=''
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
  async notes(item){
    let parts=chunks(timeline(item))
    if(!parts.length)return
    const {language,kind}=this.room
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
    this.room.sessions=this.room.sessions.filter(v=>v!==item)
    this.detail=null;this.save()
  }
}

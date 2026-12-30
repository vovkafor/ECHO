import {pathToFileURL} from 'node:url'
import fs from 'node:fs'
import path from 'node:path'
import {shell,screen,systemPreferences} from 'electron'

export function recorder(root,send) {
  const directory=path.join(root,'Recordings')
  let current
  function file(id){
    if(!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id)) throw Error('Invalid recording')
    return path.join(directory,id+'.mp4')
  }
  async function end(){
    const s=current
    if(!s)return false
    if(!s.stopping){
      s.stopping=true
      if(s.native)s.native('stop')
      else s.cancelPermission()
    }
    return s.done
  }
  async function begin({id,locale,mic,terms=[]},win,fixture,check){
    if(current || !['en-US','ru-RU','uk-UA'].includes(locale))throw Error('Recording unavailable')
    const target=file(id)
    if(fs.existsSync(target))throw Error('Duplicate recording')
    fs.mkdirSync(directory,{recursive:true,mode:0o700})
    const display=screen.getDisplayMatching(win.getBounds())
    const s={id}
    s.done=new Promise(resolve=>{s.complete=resolve})
    current=s
    try {
      if(mic){
        let timer
        try{
          mic=await Promise.race([systemPreferences.askForMediaAccess('microphone'),
            new Promise(resolve=>{
              s.cancelPermission=()=>resolve(false)
              timer=setTimeout(s.cancelPermission,30000)
            })])
        } finally {clearTimeout(timer)}
        if(!mic&&!s.stopping)send({session:id,type:'warning',code:'mic'})
      }
      if(s.stopping||win.isDestroyed())return false
      const args=[id,target,locale,mic?'mic':'off',String(display.id)]
      if(check)args.push('picker-'+check)
      else if(fixture)args.push(fixture.getMediaSourceId().split(':')[1])
      const native=require('./recording.node')
      const vocabulary=terms.filter(s=>typeof s==='string'&&s.length<=60).slice(0,70)
      const status=native(JSON.stringify({args,vocabulary}))
      if(status!=='ok')throw Error(status==='unsupported'?'macOS 15+ required':'Recording unavailable')
      s.native=native
      let resolveStart,rejectStart
      const started=new Promise((resolve,reject)=>{resolveStart=resolve;rejectStart=reject})
      const timeout=setTimeout(()=>{
        s.detail='Capture start timeout'
        void end()
      },120000)
      const poll=setInterval(()=>{
        for(const event of JSON.parse(native('poll'))){
          if(event.type==='closed'){
            clearInterval(poll)
            clearTimeout(timeout)
            current=null
            const size=fs.statSync(target,{throwIfNoEntry:false})?.size
            const saved=!!(s.finalized&&size&&!s.failed)
            if(size)fs.chmodSync(target,0o600)
            if(s.started&&!s.stopping)send({session:id,type:'interrupted',saved})
            if(!s.started){
              if((s.cancelled||s.stopping)&&!s.detail)resolveStart(false)
              else rejectStart(Error(s.detail||'Recording could not start'))
            }
            s.complete(saved)
            return
          }
          if(event.type==='ready'){
            s.started=true
            clearTimeout(timeout)
            resolveStart(true)
          }
          if(event.type==='cancelled')s.cancelled=true
          if(event.type==='finished')s.finalized=true
          if(event.type==='warning'&&event.detail)s.detail=event.detail
          if(['recording','interrupted'].includes(event.code))s.failed=true
          send({...event,session:id})
        }
      },60)
      return await started
    } finally {
      if(!s.native){current=null;s.complete(false)}
    }
  }
  async function video({id,remove,replay}){
    if(current?.id===id)throw Error('Recording in progress')
    if(remove)return fs.rmSync(file(id),{force:true})
    if(replay){
      const target=file(id)
      await fs.promises.access(target)
      return {url:pathToFileURL(target).href,height:screen.getPrimaryDisplay().workArea.height-24}
    }
    const error=await shell.openPath(file(id))
    if(error)throw Error(error)
  }
  function frame(id){
    const image=current?.id===id&&current.started&&!current.stopping&&current.native('frame')
    if(!image)throw Error('ECHO · Нет кадра активной записи / No active recording frame')
    return image
  }
  return {begin,end,video,frame,get active(){return !!current}}
}

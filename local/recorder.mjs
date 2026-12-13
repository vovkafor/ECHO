import fs from 'node:fs'
import path from 'node:path'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {shell,screen,systemPreferences} from 'electron'

export function recorder(root, send) {
  const directory=path.join(root,'Recordings')
  let current
  function file(id){
    if(!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id)) throw Error('Invalid recording')
    return path.join(directory,id+'.mp4')
  }
  async function end(){
    const session=current
    if(!session)return false
    session.stopping=true
    session.child.stdin.end()
    const timer=setTimeout(()=>session.child.kill(),12000)
    try{return await session.done}finally{clearTimeout(timer)}
  }
  async function begin({id,locale,mic},win,fixture){
    if(current || !['en-US','ru-RU','uk-UA'].includes(locale)) throw Error('Recording unavailable')
    const target=file(id)
    if(fs.existsSync(target))throw Error('Duplicate recording')
    fs.mkdirSync(directory,{recursive:true,mode:0o700})
    if(mic){
      let timer
      try {
        mic=await Promise.race([systemPreferences.askForMediaAccess('microphone'),
          new Promise(resolve=>{timer=setTimeout(()=>resolve(false),30000)})])
      } finally {clearTimeout(timer)}
      if(!mic)send({session:id,type:'warning',code:'mic'})
    }
    if(win.isDestroyed()||current)throw Error('Window unavailable')
    const display=screen.getDisplayMatching(win.getBounds())
    const args=[target,locale,mic?'mic':'off',String(display.id)]
    if(fixture)args.push(win.getMediaSourceId().split(':')[1])
    const child=spawn(path.join(__dirname,'meeting'),args,{stdio:['pipe','pipe',fixture?'pipe':'ignore']})
    child.stdin.on('error',()=>{})
    const s=current={child,id}
    if(fixture)child.stderr.on('data',bytes=>{s.detail=bytes.toString().slice(0,420)})
    return new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>{reject(Error('Capture start timeout'));void end()},120000)
      createInterface({input:child.stdout}).on('line',line=>{
        let event
        try{event=JSON.parse(line)}catch{return}
        if(event.type==='ready'){s.started=true;clearTimeout(timeout);resolve(true)}
        if(event.type==='finished')s.finalized=true
        if(event.type==='warning' && event.detail)s.detail=event.detail
        if(['recording','interrupted'].includes(event.code))s.failed=true
        send({...event,session:id})
      })
      s.done=new Promise(done=>{
        child.once('error',reject)
        child.once('close',(code,signal)=>{
          clearTimeout(timeout)
          current=null
          const saved=!s.failed && !!s.finalized && fs.existsSync(target) && fs.statSync(target).size>0
          if(fs.existsSync(target)) fs.chmodSync(target,0o600)
          if(s.started&&!s.stopping)send({session:id,type:'interrupted',saved})
          reject(Error(s.detail||'Screen recording unavailable '+(signal||code)))
          done(saved)
        })
      })
    })
  }
  async function video({id,remove}){
    if(current?.id===id)throw Error('Recording in progress')
    if(remove)return fs.rmSync(file(id),{force:true})
    const error=await shell.openPath(file(id))
    if(error)throw Error(error)
  }
  return {begin,end,video,get active(){return !!current}}
}

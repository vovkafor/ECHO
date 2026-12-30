import {test} from 'node:test'
import assert from 'node:assert/strict'

const api={subscribe:()=>()=>{},load:async()=>({session:{}}),store:async()=>{}}
globalThis.window={assistant:api}
const {Controller,progress}=await import('../controller.mjs')
const session=async()=>{
  const c=new Controller(()=>{})
  c.t=(_,en)=>en
  await c.load()
  return c
}

test('a cancelled picker leaves no session and retry can record',async()=>{
  const c=await session()
  let cancel
  api.begin=()=>new Promise(resolve=>{cancel=()=>resolve(false)})
  api.end=async()=>cancel()
  const first=c.start()
  assert.ok(c.starting)
  const previous=c.live.id
  assert.equal(c.room.sessions.length,0)
  await c.finish()
  await first
  assert.equal(c.live,null)
  assert.equal(c.room.sessions.length,0)
  assert.match(c.error,/cancelled/)
  api.begin=async()=>true
  api.end=async()=>true
  await c.start()
  assert.notEqual(c.live.id,previous)
  c.event({type:'line',session:previous,text:'obsolete',source:'mic'})
  assert.equal(c.live.lines.length,0)
  assert.ok(c.rec)
  await c.finish()
  assert.equal(c.room.sessions.length,1)
  assert.ok(c.detail.recording)
})

test('startup error never creates an empty recording or silently starts chat',async()=>{
  const c=await session()
  api.begin=async()=>{throw Error('Screen capture unavailable')}
  await c.start()
  assert.equal(c.room.sessions.length,0)
  assert.equal(c.live,null)
  assert.equal(c.starting,false)
  assert.equal(c.error,'Screen capture unavailable')
  c.room.capture=false
  await c.start()
  await c.finish()
  assert.equal(c.room.sessions.length,1)
  assert.ok(!c.detail.recording)
})

test('stop waits for the final transcript and handles failure to finalize MP4',async()=>{
  const c=await session()
  api.begin=async()=>true
  api.end=async()=>{
    c.event({session:c.live.id,type:'line',source:'mic',text:'The deadline is Friday.'})
    return false
  }
  let notesInput
  api.run=async data=>{notesInput=data.context;return {text:'Due Friday'}}
  await c.start()
  await c.finish()
  assert.equal(c.detail.recording,false)
  assert.match(c.error,/MP4/)
  assert.match(notesInput,/deadline is Friday/)
  assert.equal(c.detail.notes,'Due Friday')
})

test('karaoke follows mic speech only when enabled and keeps microphone transcription',async()=>{
  const c=await session()
  api.begin=async()=>true
  await c.start()
  c.answer='I use automated tests every day'
  const voice={session:c.live.id,source:'mic',type:'reading',text:'I use automated tests'}
  c.event(voice)
  assert.equal(c.read,4)
  await c.save(c.room,{karaoke:false})
  c.event({...voice,type:'line',text:'tests every day'})
  assert.equal(c.read,4)
  assert.equal(c.live.lines.at(-1).text,'tests every day')
  await c.save(c.room,{karaoke:true})
  c.event({...voice,text:'tests every day'})
  assert.equal(c.read,6)
})

test('reading resynchronizes after a misheard word without skipping on filler',()=>{
  const text="I'd design workflows with modular steps and async processing to handle scale."
  assert.equal(progress(text,'and design processing to tackle scale',7),12)
  assert.equal(progress(text,'and other people to handle things',7),7)
  assert.equal(progress(text,'with modular steps',7),7)
})

test('long speech updates catch up after noisy or clipped previews',()=>{
  const text='I would compare the expected results across several samples and then review errors with the team'
  assert.equal(progress(text,text+' um',0),16)
  assert.equal(progress(text,'across several samples and other',0),10)
  assert.equal(progress(text,'the team',0),0)
})

test('interviewer previews update the overlay without generating a response or duplicating notes',async()=>{
  const c=await session()
  c.room.capture=false
  c.room.auto=false
  await c.start()
  const send=(type,text)=>c.event({session:c.live.id,type,source:'system',text})
  send('caption','How would')
  send('caption','How would you test')
  assert.equal(c.caption,'How would you test')
  assert.equal(c.live.lines.length,0)
  assert.equal(c.live.turns.length,0)
  send('line','How would you test the API?')
  assert.equal(c.caption,'')
  assert.equal(c.live.lines.length,1)
  assert.deepEqual(c.live.captions.map(cue=>cue.text),['How would','How would you test',''])
  await c.finish()
})

test('hybrid isolates spoken questions and keeps local text stable',async()=>{
  const c=await session()
  c.room.capture=false
  api.run=async()=>({text:'Local',source:'test'})
  const sent=[]
  let resolve
  api.codex=data=>{
    if(!data)return Promise.resolve()
    sent.push(data)
    return new Promise(r=>resolve=r)
  }
  await c.start()
  const q='How would you design a scalable payment service?'
  await c.ask('reply',q,true,true)
  c.hybrid=true
  await c.ask('reply',q,true,false)
  await c.ask('reply','Tell me about your project',true,true)
  assert.equal(sent.length,0)
  c.room.cv='Private CV'
  c.screen='Private screen'
  await c.ask('reply',q,true,true)
  assert.deepEqual(sent,[{input:q,language:c.room.language,confirmed:true}])
  assert.equal(c.answer,'Local')
  resolve({text:'Alternative'})
  await Promise.resolve()
  assert.equal(c.live.turns.at(-1).codex.text,'Alternative')
  assert.equal(c.answer,'Local')
  await c.ask('reply',q,true,true)
  c.setHybrid(false)
  resolve({text:'Late'})
  await Promise.resolve()
  assert.equal(c.live.turns.at(-1).codex,undefined)
})

test('Codex can rescue a failed local answer, but never sees automatic screen text',async()=>{
  const c=await session()
  c.room.capture=false
  await c.start()
  c.hybrid=true
  let calls=0
  api.codex=async()=>{calls++;return {text:'Backup',source:'Codex'}}
  api.run=async()=>{throw Error('offline')}
  const q='How would you design a scalable payment service?'
  c.live.lines.push({source:'screen',text:q,at:0})
  await c.ask()
  assert.equal(calls,0)
  await c.ask('reply',q,true,true)
  assert.equal(c.answer,'Backup')
  assert.equal(c.live.turns.length,1)
  assert.equal(c.live.turns[0].codex,undefined)
})

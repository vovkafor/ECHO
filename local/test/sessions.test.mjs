import {test} from 'node:test'
import assert from 'node:assert/strict'

const api={subscribe:()=>()=>{},load:async()=>({session:{}}),store:async()=>{}}
globalThis.window={assistant:api}
const {Controller}=await import('../controller.mjs')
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

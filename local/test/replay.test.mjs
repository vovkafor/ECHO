import test from 'node:test'
import assert from 'node:assert/strict'
import {replayTimes,replayAt,replayCaption} from '../replay.mjs'
test('replay hides future answers on forward and backward seeks',()=>{
  const turns=[{at:5},{at:20}]
  const times=replayTimes(turns,[[0,6],[14,21]])
  assert.deepEqual(replayAt(times,21),{index:1,visible:true})
  assert.deepEqual(replayAt(times,14),{index:1,visible:false})
  assert.deepEqual(replayAt(times,8),{index:0,visible:true})
  assert.deepEqual(replayAt(replayTimes(turns),1),{index:-1,visible:false})
  assert.deepEqual(replayTimes(turns,[[0,6],[5,7]]),[[5,5],[20,20]])
})
test('old clips reveal only a prefix during speech and live captions override it',()=>{
  const item={turns:[{question:'How would you test this?',at:6,answeredAt:8}]}
  const times=replayTimes(item.turns,[[1,8,6]])
  assert.equal(replayCaption(item,times,3),'How would…')
  assert.equal(replayCaption(item,times,6),'How would you test this?')
  assert.equal(replayAt(times,6).visible,false)
  item.captions=[{at:2,text:'How would'},{at:4,text:'How would you test'},{at:6,text:''}]
  const live=replayTimes(item.turns)
  assert.equal(replayCaption(item,live,4),'How would you test')
  assert.equal(replayCaption(item,live,2),'How would')
  assert.equal(replayAt(live,7).visible,false)
  assert.equal(replayCaption(item,live,1),'')
})

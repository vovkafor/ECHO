import test from 'node:test'
import assert from 'node:assert/strict'
import {replayTimes,replayAt} from '../replay.mjs'
test('replay hides future answers on forward and backward seeks',()=>{
  const turns=[{at:5},{at:20}]
  const times=replayTimes(turns,[[0,6],[14,21]])
  assert.deepEqual(replayAt(times,21),{index:1,visible:true})
  assert.deepEqual(replayAt(times,14),{index:1,visible:false})
  assert.deepEqual(replayAt(times,8),{index:0,visible:true})
  assert.deepEqual(replayAt(replayTimes(turns),1),{index:-1,visible:false})
  assert.deepEqual(replayTimes(turns,[[0,6],[5,7]]),[[5,5],[20,20]])
})
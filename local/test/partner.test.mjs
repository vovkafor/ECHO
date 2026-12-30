import {liveProvider,liveTask} from '../live.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {partnerTask,memory} from '../partner.mjs'
import {answer,defaults} from '../router.mjs'

test('meeting memory is scoped and contains no suggested or unselected material',()=>{
  const room={cv:'secret',sessions:[{id:'a',notes:'review',result:'tested',draft:'secret'},{id:'b',notes:'secret'}],partnerHistory:[{ids:['b'],question:'secret',answer:'secret'}]}
  const input={...memory(room,['a']),input:'next?'}
  const task=partnerTask(input)
  assert.equal(task.localOnly,true)
  assert.match(JSON.stringify(task.messages),/tested/)
  assert.doesNotMatch(JSON.stringify(task.messages),/secret/)
  assert.throws(()=>partnerTask({...input,cloud:true}))
  assert.throws(()=>partnerTask({...input,cloud:true,confirmed:true,image:'photo'}))
})
test('three distinct suggestions or explicit error',()=>{
  const {format}=partnerTask({input:'Hi',suggest:true})
  assert.throws(()=>format('{"replies":["Yes","Yes","No"]}'))
  assert.equal(format('{"replies":["Yes","No","Maybe"]}'),'Yes\nNo\nMaybe')
})
test('confirmed OpenAI turn uses only OpenAI',async t=>{
  const urls=[]
  t.mock.method(globalThis,'fetch',async url=>{
    urls.push(url)
    return new Response('data: {"choices":[{"delta":{"content":"OK"}}]}\n\ndata: [DONE]\n\n')
  })
  const result=await answer({...partnerTask({input:'Hi',cloud:true,confirmed:true}),config:defaults,keyFor:()=> 'mock'})
  assert.equal(result.text,'OK')
  assert.deepEqual(urls,['https://api.openai.com/v1/chat/completions'])
})
test('missing results explicitly mark status unknown',()=>{
  const task=partnerTask({input:'Done?',meetings:[{notes:'Test imports'}]})
  assert.match(task.messages.at(-1).content,/Completion status UNKNOWN/)
})

test('session consent routes only live text to OpenAI, independently of fallback',async t=>{
  const data={live:true,openaiSession:true,action:'reply',kind:'interview',language:'en',input:'What is regression testing?'}
  for(const change of [{openaiSession:false},{openaiSession:'true'},{live:false},{partner:true},{image:'photo'},{frameSession:'id'}])
    assert.deepEqual(liveProvider({...data,...change}),{})
  const urls=[]
  t.mock.method(globalThis,'fetch',async url=>{
    urls.push(url)
    return new Response('data: {"choices":[{"delta":{"content":"Regression tests check existing behavior."}}]}\n\ndata: [DONE]\n\n')
  })
  const result=await answer({...liveTask(data),...liveProvider(data),config:defaults,keyFor:()=> 'mock'})
  assert.match(result.source,/openai/)
  assert.deepEqual(urls,['https://api.openai.com/v1/chat/completions'])
})

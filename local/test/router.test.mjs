import test from 'node:test'
import assert from 'node:assert/strict'
import {answer,defaults,routes} from '../router.mjs'
import {task,resume,report} from '../tasks.mjs'

const config = {...defaults,engine:'compatible',local:'one, two',timeout:1}
const result = (model='actual')=>new Response('data: '+ JSON.stringify({model,choices:[{delta:{content:'Привет'}}]})+'\n\ndata: [DONE]\n')
for (const [name,first] of Object.entries({
  '429':()=>new Response('',{status:429}),
  'out of memory':()=>new Response('',{status:503}),
  'offline':()=>{throw TypeError('failed')},
  'empty':()=>new Response('data: [DONE]\n'),
  'incomplete':()=>new Response('data: {"choices":[{"delta":{"content":"partial"}}]}\n'),
  'timeout':(_,opt)=>new Promise((_,reject)=>opt.signal.addEventListener('abort',()=>reject(opt.signal.reason)))
})) test('fallback after '+name,async t=>{
  let n = 0
  const seen = []
  t.mock.method(globalThis,'fetch',async (url,opt)=>{
    assert.ok(url.startsWith('http://127.0.0.1:'))
    assert.equal(opt.headers.Authorization,undefined)
    return n++ ? result() : first(url,opt)
  })
  const data = await answer({config,messages:[],progress:event=>seen.push(event)})
  assert.equal(data.text,'Привет')
  assert.equal(data.source,'compatible · actual')
  assert.equal(data.failures.length,1)
  assert.deepEqual(seen.filter(e=>e.start).map(e=>e.start),['compatible · one','compatible · two'])
})
test('cloud is opt-in and only receives its own key',async t=>{
  assert.equal(routes(defaults).length,2)
  assert.throws(()=>routes({...defaults,local:'remote:cloud'}))
  assert.throws(()=>routes({...defaults,port:'80@host'}))
  const calls = []
  t.mock.method(globalThis,'fetch',async (url,opt)=>{
    calls.push([url,opt.headers.Authorization])
    return calls.length === 3 ? result('resolved/free') : new Response('',{status:500})
  })
  const reply = await answer({config:{...config,cloud:true},keyFor:name=>name+'-key',messages:[]})
  assert.deepEqual(calls.map(c=>c[1]),[undefined,undefined,'Bearer openrouter-key'])
  assert.equal(reply.source,'openrouter · resolved/free')
})
test('cancellation prevents all retries',async t=>{
  const ctrl = new AbortController()
  const fetch = t.mock.method(globalThis,'fetch',async()=>{
    ctrl.abort()
    throw ctrl.signal.reason
  })
  await assert.rejects(answer({config,messages:[],signal:ctrl.signal}),{name:'AbortError'})
  assert.equal(fetch.mock.callCount(),1)
})
test('local aliases backed by a remote Ollama host are skipped',async t=>{
  const fetch = t.mock.method(globalThis,'fetch',async()=>Response.json({remote_host:'remote'}))
  await assert.rejects(answer({config:defaults,messages:[]}),/не локальная/)
  assert.equal(fetch.mock.callCount(),2)
})
test('a bad structured response retries the same task on the next model',async t=>{
  let n = 0
  t.mock.method(globalThis,'fetch',async()=>n++ ? new Response(JSON.stringify({model:'two',choices:[{message:{content:'{"ok":true}'}}]})):result())
  const reply = await answer({config,messages:[],format:raw=>JSON.parse(raw).ok?'ok':'bad',schema:{type:'object'}})
  assert.equal(reply.text,'ok')
  assert.equal(n,2)
})
test('each action sees only intended context',()=>{
  const data = {cv:'private CV',job:'position',context:'private meeting',input:'private input'}
  assert.doesNotMatch(JSON.stringify(task({...data,action:'job'})),/private/)
  assert.doesNotMatch(JSON.stringify(task({...data,action:'cv'})),/private meeting/)
  assert.doesNotMatch(JSON.stringify(task({...data,action:'ask'},'mode')),/private CV/)
  assert.throws(()=>task({action:'match',cv:'test'}),/вакансию/)
})
test('weighted match ignores invented proof, duplicate requirements and partial skill names',()=>{
  const raw = JSON.stringify({must:[{name:'C++',evidence:''},{name:'C++',evidence:''}],
    nice:[{name:'Java',evidence:'JavaScript'},{name:'Kafka',evidence:'Kafka'},{name:'Желателен опыт с Kafka',evidence:''}],edits:['x'],prep:['y']})
  const reportText = report(raw,'C++ and JavaScript')
  assert.match(reportText,/50%/)
  assert.match(reportText,/Kafka\*\* — нет подтверждения/)
})
test('resume removes fabricated metrics and technology names',()=>{
  const raw = JSON.stringify({skills:['Java','JavaScript','Kafka'],experience:[],metrics:['50%'],weaknesses:[],adaptation:[],bullets:['JavaScript быстрее на 75%','Работала над архитектурой сети'],letter:'Draft. Я готова работать по выходным.'})
  const text = resume(raw,'JavaScript')
  assert.match(text,/JavaScript/)
  assert.doesNotMatch(text,/Kafka|50%|75%|архитектурой|выходным|Java\n/)
})

test('a mode switch isolates unrelated messages, quick actions do not repeat older prompts',()=>{
  const turn={question:'prior question',text:'prior answer',mode:'Встреча'}
  const input={action:'ask',input:'test',history:[turn],mode:'Встреча'}
  assert.equal(task(input,'mode').messages.length,4)
  assert.equal(task({...input,mode:'Лекция'},'mode').messages.length,2)
  const summary=task({...input,context:'new material',action:'summary'},'CAPTURE and RESPOND')
  assert.equal(summary.messages.length,2)
  assert.doesNotMatch(JSON.stringify(summary),/prior answer|CAPTURE/)
})

test('OpenAI fallback only after local failure, using the passed model and streaming API',async t=>{
  const attempted=[]
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    attempted.push(url)
    if(attempted.length===1) return new Response('',{status:503})
    assert.equal(url,'https://api.openai.com/v1/chat/completions')
    assert.equal(options.headers.Authorization,'Bearer test-only')
    const body=JSON.parse(options.body)
    assert.equal(body.model,'example-model')
    assert.equal(body.stream,true)
    assert.equal(body.messages[0].content,'Тест')
    return result('example-model-version')
  })
  const reply=await answer({
    config:{...config,local:'offline',cloud:true,backups:'openai/example-model'},
    messages:[{role:'user',content:'Тест'}],keyFor:name=>name==='openai'?'test-only':null
  })
  assert.equal(attempted.length,2)
  assert.equal(reply.source,'openai · example-model-version')
  assert.equal(reply.text,'Привет')
})

test('4B returns only the final answer without displaying partial JSON',async t=>{
  const progress=[]
  t.mock.method(globalThis,'fetch',async(url,opt)=>{
    if(url.endsWith('/show')) return Response.json({})
    const payload=JSON.parse(opt.body)
    assert.deepEqual(payload.format.required,['answer'])
    return Response.json({message:{content:'{"answer":"Good morning"}'},done:true})
  })
  const reply=await answer({config:{...defaults,local:'qwen3:4b'},messages:[{role:'system',content:'test'}],progress:e=>progress.push(e)})
  assert.equal(reply.text,'Good morning')
  assert.ok(progress.every(e=>!e.delta))
})

test('interview uses the speaking profile, other modes and summaries cannot see it',()=>{
  const person={mode:'Собеседование',input:'Расскажите о себе',cv:'FULL_CV',interviewNotes:'PRIVATE_NOTES',action:'ask'}
  const q=task(person,'mode')
  assert.ok(q.localOnly)
  assert.match(JSON.stringify(q),/PRIVATE_NOTES/)
  assert.doesNotMatch(JSON.stringify(q),/FULL_CV/)
  assert.match(JSON.stringify(task({...person,interviewNotes:''},'mode')),/FULL_CV/)
  for(const patch of [{mode:'Встреча'},{action:'summary'},{mode:'Продажи'}])
    assert.doesNotMatch(JSON.stringify(task({...person,...patch},'mode')),/FULL_CV|PRIVATE_NOTES/)
})
test('vision and automatic interview profile never fall back to cloud', async t=>{
  const calls=[]
  t.mock.method(globalThis,'fetch', async (url,opt)=>{
    calls.push([url,JSON.parse(opt.body)])
    return url.endsWith('/show')?Response.json({}):new Response('',{status:500})
  })
  const conf={...defaults,local:'qwen3:8b',cloud:true,backups:'openai/demo'}
  for(const patch of [{image:'fakejpeg'},{cv:'private-cv'}]) {
    const q=task({action:'ask',mode:'Собеседование',input:'test',...patch},'role')
    await assert.rejects(answer({...q,config:conf,keyFor:()=>assert.fail('cloud')}),/HTTP 500/)
  }
  assert.equal(calls.length,4)
  assert.ok(calls.every(([url])=>url.startsWith('http://127.0.0.1:')))
  assert.deepEqual(calls[1][1].messages.at(-1).images,['fakejpeg'])
  assert.equal(calls[3][1].messages.at(-1).images,undefined)
})

test('recap preserves the stated deadline and does not ask about a missing question',()=>{
  const q=task({mode:'Встреча',action:'summary',context:'Макет к среде, отчёт к пятнице.'},'meet')
  assert.doesNotMatch(q.messages.at(-1).content,/последний вопрос/)
  assert.equal(q.format('Макет к среду, отчёт к пятницу.'),'Макет к среде, отчёт к пятнице.')
  assert.equal(q.format('Отчёт в пятницу.'),'Отчёт в пятницу.')
})

test('photo code is transcribed privately before reasoning and never streams raw OCR',async t=>{
 const seen=[],sent=[]
 t.mock.method(global,'fetch',async(url,options)=>{
   if(url.endsWith('/show'))return Response.json({})
   const body=JSON.parse(options.body)
   seen.push(body.messages.at(-1))
   return Response.json({message:{content:seen.length===1?'print(1/0)':'division by zero'},done:true})
 })
 const response=await answer({config:{...defaults,cloud:true},messages:[{role:'user',content:'Find bug'}],image:'sample',readCode:true,progress:e=>{if(e.delta)sent.push(e.delta)}})
 assert.equal(response.text,'division by zero')
 assert.match(seen[1].content,/print\(1\/0\)/)
 assert.equal(seen[1].images,undefined)
 assert.deepEqual(sent,['division by zero'])
})

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {liveTask,passRate,instantReply,spokenCue} from '../live.mjs'
let last
globalThis.window={assistant:{subscribe(){},load:async()=>({session:{}}),end:async()=>true,store:async()=>{},begin:async()=>true,
 run:async args=>{
   last=args
   assert.ok(liveTask(args).localOnly)
   return {text:args.action==='notes'?'Send benchmark by Friday.':'I would check the retrieval results first.',source:'fixture'}
 }}}
const {Controller}=await import('../controller.mjs')
async function start(kind){
  const c=new Controller(()=>{})
  c.t=(_,en)=>en
  await c.load()
  c.add(kind,'test')
  c.room.language=c.room.speech='en'
  await c.start()
  return c
}
function say(c,text,source='system',type='line'){
  c.event({session:c.live.id,type,source,text})
}
async function prompt(c,text){
  say(c,text)
  clearTimeout(c.timer)
  assert.ok(c.pending,text)
  c.drain()
  await c.inflight
  return last
}
test('AI interview and reading progress',async()=>{
  const c=await start('interview')
  c.room.cv='Built a search index for support tickets.'
  for(const text of ['Good morning, thanks for joining us.','Tell me about yourself',
    'Okay, so how would you evaluate retrieval without labels',
    'Compare recall at five with precision at five','Write a function to merge overlapping intervals',
    'Explain how you would prevent data leakage','What questions do you have for us?'])await prompt(c,text)
  assert.match(passRate({input:'Of 80 tests 12 failed. What percentage passed?'}),/85%/)
  say(c,'I would check','system','partial')
  assert.equal(c.read,0)
  say(c,'I would check','mic','reading')
  assert.equal(c.read,3)
  say(c,'I would','mic','reading')
  assert.equal(c.read,3)
  say(c,'I would check the retrieval results first.','mic')
  assert.equal(c.read,7)
  say(c,'What does the team need?','mic')
  assert.ok(!c.pending)
  assert.equal(c.live.lines.filter(x=>x.source==='mic').length,2)
  say(c,'We will share feedback on Monday.')
  await c.finish()
  assert.match(c.detail.notes,/Next steps.*Monday/s)
  assert.doesNotMatch(c.detail.notes,/Good morning|Okay, so/)
  assert.match(c.detail.notes,/how would you evaluate retrieval/i)
})
test('maritime exam uses session frame only for visual tasks',async()=>{
  const c=await start('study')
  for(const text of ['Please describe this picture','What can you see on the screen?','Identify the vessel in this photo']){
    assert.equal((await prompt(c,text)).frameSession,c.live.id)
  }
  for(const text of ['Translate port side into Russian','Explain the difference between bow and stern','How do you say спасательный жилет in English']){
    assert.ok(!(await prompt(c,text)).frameSession)
  }
  await c.finish()
  assert.match(c.detail.notes,/port side/)
  assert.match(c.detail.notes,/retrieval results/)
})
test('work handoff separates confirmed results from AI drafts and other rooms',async()=>{
  const c=await start('work')
  await prompt(c,'Good afternoon')
  say(c,'Please send the benchmark by Friday. Alex owns deployment.')
  say(c,'I will send the benchmark.','mic')
  await c.finish()
  assert.match(last.context,/Friday/)
  assert.doesNotMatch(last.context,/retrieval results/)
  await c.prepareWork(c.detail)
  assert.ok(c.detail.draft)
  c.detail.result='Measured recall at 5. Waiting for labels.'
  await c.start()
  assert.match((await prompt(c,'What did you finish yesterday?')).brief,/Waiting for labels/)
  assert.doesNotMatch(last.brief,/retrieval results/)
  await c.finish()
  c.add('work','other')
  await c.start()
  assert.ok(!(await prompt(c,'Any blockers?')).brief)
  await c.finish()
})

test('work and visual prompts isolate unrelated evidence and preserve translation target',()=>{
  const text=o=>JSON.stringify(liveTask(o).messages)
  const frame={input:'Describe this picture',image:'fixture',cv:'PRIVATE',screen:'STALE'}
  assert.doesNotMatch(text(frame),/PRIVATE|STALE/)
  const translation=text({kind:'study',input:'Translate the word anchor into Russian'})
  assert.doesNotMatch(translation,/English only/)
  const work=text({kind:'work',input:'Any blockers?',brief:'Confirmed results: test passed',history:[{question:'q',text:'claim deployment'}]})
  assert.match(work,/test passed/)
  assert.doesNotMatch(work,/claim deployment/)
})

test('a shared slide cannot displace the spoken question while it is queued',async()=>{
  const c=await start('interview')
  say(c,'How would you handle the timeout?')
  say(c,'What is your name?','screen','screen')
  clearTimeout(c.timer)
  assert.equal(c.pending,'How would you handle the timeout?')
  await c.finish()
})
test('repeat visual exam, reset and no capture',async()=>{
  const c=await start('study')
  await prompt(c,'Describe this picture')
  say(c,'I would check','mic','reading')
  assert.equal(c.read,3)
  await c.reset()
  assert.equal(c.read,0)
  c.rec=false
  assert.ok(!(await prompt(c,'Describe this picture')).frameSession)
  assert.match(JSON.stringify(liveTask(last).messages),/cannot see/i)
  await c.finish()
})
test('a work draft keeps both ends of a long meeting note',()=>{
  const request=liveTask({kind:'work',action:'workDraft',context:'Friday: draft tests.'+' '.repeat(3500)+'Alex owns rollout.'})
  assert.match(JSON.stringify(request.messages),/Friday/)
  assert.match(JSON.stringify(request.messages),/Alex/)
})

test('greeting excludes CV, maritime translation uses nautical meanings',()=>{
  const text=o=>JSON.stringify(liveTask(o).messages)
  assert.equal(instantReply({input:'Good morning, thanks for joining us.',cv:'Private project'}),'Good morning! Thanks for having me.')
  assert.equal(instantReply({input:'Good morning, what did you deploy?'}),undefined)
  assert.match(text({kind:'study',input:'Translate starboard into Russian'}),/правый борт/)
})

test('draft excludes unsupported weekday deadlines',()=>{
  const job=liveTask({kind:'work',action:'workDraft',context:'Send the report by Friday.'})
  assert.equal(job.format('Could you send labels? Send by Thursday. Report due Friday.'),'Could you send labels? Report due Friday.')
})

test('nautical directions cannot swap under changing slide context',()=>{
  const translate=input=>instantReply({kind:'study',input,context:'STARBOARD'})
  assert.equal(translate('Translate port side into Russian.'),'Левый борт.')
  assert.equal(translate('Translate starboard into Russian'),'Правый борт.')
  assert.equal(translate('Translate port authority into Russian'),undefined)
  assert.equal(translate('How do you say правый борт in English?'),'Starboard.')
})

test('a closing remark needs no CV lookup',()=>{
 assert.match(instantReply({input:'Thanks for your time.',language:'auto'}),/Thank/)
 assert.equal(instantReply({input:'Thanks for your time. Can you start Monday?'}),undefined)
})

test('detect conversational questions without punctuation but not reported speech',()=>{
 for(const s of ['erm how would you handle an outage','okay um Alex can you tell me about your role','lets discuss testing can you give us an example','right so what first attracted you to this job','nice when did you last use it'])assert.ok(spokenCue(s),s)
 for(const s of ['I asked when did you deploy','I know how you did it','We discussed the process','I think we can do that'])assert.ok(!spokenCue(s),s)
})
test('follow-up about personal experience must not borrow a different speaker’s claims',()=>{
 for(const input of ['Was that employer too small for you?', 'So you cannot speak the language?', 'You didn’t review her work?', 'Can you give an example of a time you had to negotiate a deal?', 'What first attracted you to that company?', 'Why do you want to move on?']){
 const job=liveTask({input,context:'I worked at RivalCo',cv:'I tested Python code.'})
 assert.ok(job.schema,input)
 assert.doesNotMatch(JSON.stringify(job.messages),/RivalCo/)
 }
})

test('an exchange of greetings produces only one opening suggestion',async()=>{
 const c=await start('interview')
 await prompt(c,'Good morning!')
 say(c,'Nice to meet you too.')
 clearTimeout(c.timer)
 assert.ok(!c.pending)
 await prompt(c,'Hi, can you describe your current role?')
 await c.finish()
})

test('speech without punctuation handles a clarification, not an indirect quote',()=>{
 assert.ok(spokenCue('sorry could you repeat that'))
 assert.ok(spokenCue('pardon'))
 assert.ok(!spokenCue('we discussed how would you handle the issue'))
 assert.ok(!spokenCue('I asked how would you approach that?'))
})

test('interrupt, restore reading position, move forward and reset',async()=>{
 const c=await start('interview')
 await prompt(c,'Explain gradient descent')
 say(c,'I would check','mic','reading')
 await prompt(c,'Sorry, what is a loss function?')
 assert.equal(c.read,0)
 c.move(-1)
 assert.equal(c.read,3)
 assert.equal(c.lastQuestion,'Explain gradient descent')
 c.move(1)
 assert.match(c.lastQuestion,/loss function/)
 assert.equal(c.live.turns.length,2)
 await c.reset()
 c.move(-1)
 assert.equal(c.answer,'')
 await c.finish()
})
test('manual new question prefers fresh speech over old questions and mic',async()=>{
 const c=await start('interview')
 c.room.auto=false
 say(c,'What is Python?')
 await c.answerNew()
 say(c,'And the runtime complexity')
 say(c,'What should I say?','mic')
 await c.answerNew()
 assert.equal(last.input,'And the runtime complexity')
 await c.finish()
})
test('visual code, plain code generation and attached photos',async()=>{
 const c=await start('interview')
 for(const q of ['Find the bug in this code','What does this command do?','Объясни этот код','Почему здесь ошибка?']){
  assert.equal((await prompt(c,q)).frameSession,c.live.id,q)
 }
 const args=await prompt(c,'Write a Python function to reverse a list')
 assert.ok(!args.frameSession)
 const job=liveTask({...args,cv:'UNRELATED'})
 assert.doesNotMatch(JSON.stringify(job.messages),/UNRELATED|spoken words only/i)
 assert.ok(job.budget>=500)
 c.image='photo'
 await c.ask('code')
 assert.equal(last.image,'photo')
 assert.ok(!last.frameSession)
 await c.finish()
})

test('interruption during generation keeps both answers and mic position',async t=>{
 const c=await start('interview')
 let release
 const api=window.assistant
 const original=api.run
 t.mock.method(api,'run',async data=>data.input==='Explain latency'?new Promise(resolve=>{release=resolve}):original(data))
 const first=c.ask('reply','Explain latency')
 say(c,'What about throughput?')
 await c.answerNew()
 release({text:'Latency is time per request.',source:'fixture'})
 await first
 await c.inflight
 assert.match(c.lastQuestion,/throughput/)
 c.move(-1)
 assert.equal(c.answer,'Latency is time per request.')
 await c.finish()
})
test('follow up about generated code uses that code without capturing an unrelated display',async()=>{
 const code='def greet(): return 42'
 const job=liveTask({kind:'interview',input:'Explain the code you just wrote',history:[{question:'Write a function',text:code}]})
 assert.match(JSON.stringify(job.messages),/def greet/)
})

test('continue appends to the selected answer without consuming input or rereading it',async t=>{
 const c=await start('interview')
 await prompt(c,'Explain retrieval')
 const first=c.answer
 c.input='unsent'
 const api=window.assistant
 t.mock.method(api,'run',async args=>{
  assert.equal(args.action,'continue')
  assert.equal(args.input,'Explain retrieval')
  assert.equal(args.context,first)
  return {text:'For example, compare the top five documents.',source:'fixture'}
 })
 await c.extend()
 assert.equal(c.read,first.split(' ').length)
 assert.equal(c.live.turns.length,1)
 assert.equal(c.answer,c.live.turns[0].text)
 assert.ok(c.answer.startsWith(first)&&c.answer.endsWith('documents.'))
 assert.equal(c.input,'unsent')
 await c.reset()
 assert.ok(!c.canExtend)
 await c.finish()
})
test('new speech cancels an extension and retains the old answer',async t=>{
 const c=await start('interview')
 await prompt(c,'Explain retrieval')
 const first=c.answer
 const api=window.assistant,original=api.run
 let release
 api.stop=async()=>release({text:'stale',source:'fixture'})
 t.mock.method(api,'run',async args=>args.action==='continue'?new Promise(resolve=>{release=resolve}):original(args))
 const pending=c.extend()
 say(c,'What about precision?')
 await pending
 await c.inflight
 assert.equal(c.lastQuestion,'What about precision?')
 c.move(-1)
 assert.equal(c.answer,first)
 await c.finish()
})
test('Russian follow ups and non-questions',()=>{
 for(const s of ['А можете привести пример','Хорошо, а как вы это делали','В чём разница','У вас есть вопросы к нам','Подождите, объясните зачем это нужно'])assert.ok(spokenCue(s),s)
 for(const s of ['Хорошо','Я понял, спасибо','Спасибо, всё понятно','А мы используем другую систему'])assert.ok(!spokenCue(s))
})

test('missing team size and unsupported metrics in continuations',()=>{
 const data={kind:'interview',language:'auto',input:'Сколько человек было в вашей команде',cv:'4 years QA, 2025'}
 assert.match(instantReply(data),/числ/)
 assert.ok(!instantReply({...data,cv:'Worked in a team of 5 engineers'}))
 const task=liveTask({...data,input:'Расскажите о себе',context:'Я занимаюсь QA.',action:'continue'})
 assert.equal(task.format('Я ускорил процесс на 40%.'),'')
 assert.equal(task.format('У меня 4 года опыта.'),'У меня 4 года опыта.')
})

test('Russian engineering questions do not inherit unrelated CV facts',()=>{
 for(const input of ['Как бы вы проверили надёжность системы','В чем разница между точностью и полнотой','Как вы проверяете качество ответов модели']){
   const task=liveTask({input,language:'auto',cv:'irrelevant employer'})
   assert.ok(!JSON.stringify(task.messages).includes('irrelevant employer'))
 }
})

test('English interview ignores unrelated clipped Cyrillic text on desktop',async()=>{
 const c=await start('interview')
 say(c,'как оно берет инфу, и сдела','screen','screen')
 assert.ok(!c.pending)
 say(c,'Explain this Python code','screen','screen')
 assert.equal(c.pending,'Explain this Python code')
 await c.finish()
})
test('extract a spoken question after previous explanation',()=>{
 assert.equal(spokenCue('Consider that trade-off. How would you design a pipeline?'),'How would you design a pipeline?')
})
test('PDF drop validates bytes and does not overwrite edited CV',async t=>{
 const c=await start('interview')
 const r=c.room
 r.cv='saved'
 let calls=0
 window.assistant.capture=async data=>{calls++;assert.ok(data.pdf instanceof Uint8Array);return 'parsed'}
 await c.dropPdf([new File(['text'],'bad.pdf')],'cv')
 assert.equal(calls,0)
 assert.equal(r.cv,'saved')
 const f=new File(['%PDF-1.6'],'cv.PDF')
 await c.dropPdf([f],'cv')
 assert.equal(r.cv,'parsed')
 const pending=c.dropPdf([f],'cv')
 r.cv='manual'
 await pending
 assert.equal(r.cv,'manual')
 await c.finish()
})

test('behavioral continuation does not invent an outcome absent from CV',()=>{
 const task=liveTask({kind:'interview',action:'continue',language:'en',input:'Describe a time you had to optimize an existing process',context:'I automated workflows.',cv:'Automated workflows in Python.'})
 assert.equal(task.format('This reduced manual errors.'),'')
 assert.equal(task.format('I would compare the outputs.'),'I would compare the outputs.')
})

test('short follow-ups use what I said instead of an unused suggestion',()=>{
 const history=[{question:'How would you cache results?',text:'Use Memcached.'}]
 for(const input of ['Why','And latency','What if that fails','А почему','А если это не сработает','А як щодо затримки']){
  assert.ok(spokenCue(input),input)
  const task=liveTask({input,history,context:'00:00:04 mic · I would use Redis.',cv:'IrrelevantCorp',screen:'stale slide'})
  const msg=JSON.stringify(task.messages)
  assert.match(msg,/Redis/)
  assert.match(msg,/cache results/)
  assert.doesNotMatch(msg,/Memcached|IrrelevantCorp|stale slide/)
 }
 assert.ok(!spokenCue('And then we decided to stop'))
 assert.ok(!spokenCue('I see why'))
})
test('follow-up falls back to the last draft and switches on a new topic',()=>{
 const history=[{question:'How would you cache results?',text:'Use Redis.'}]
 assert.match(JSON.stringify(liveTask({input:'How would you test that?',history}).messages),/Redis/)
 assert.doesNotMatch(JSON.stringify(liveTask({input:'What is a transformer?',history}).messages),/Redis/)
})

test('corrections redirect follow ups, complete new questions stay independent',()=>{
 const history=[{question:'How would you optimize retrieval?',text:'Use a cache.'}]
 for(const input of ['No, I meant the latency','Нет, я имел в виду задержку','Ні, я мав на увазі затримку']){
  assert.ok(spokenCue(input))
  assert.match(JSON.stringify(liveTask({input,history}).messages),/optimize retrieval/)
 }
 assert.doesNotMatch(JSON.stringify(liveTask({input:'What is RLHF? Why is it important?',history}).messages),/optimize retrieval/)
 assert.ok(!spokenCue('cost'))
})

test('interview ignores subtitle fragments and OCR echoes but accepts complete screen questions',async()=>{
 const c=await start('interview')
 for(const text of ['the status of this payment?', 'would you handle', 'for the customer?', 'Can you explain your method of testi..', 'is its purpose?']){
  say(c,text,'screen','screen')
  assert.ok(!c.pending,text)
 }
 await prompt(c,'What is an AI agent?')
 say(c,'What is an Al agent?','screen','screen')
 assert.ok(!c.pending)
 await prompt(c,'How would you test a cache?')
 say(c,'How would you test a cache..','screen','screen')
 assert.equal(c.live.lines.filter(l=>l.source==='screen').length,0)
 say(c,'What does this SQL query do?','screen','screen')
 assert.equal(c.pending,'What does this SQL query do?')
 await c.finish()
})

test('a pause mid-question does not trigger a premature answer or lose the subject',async()=>{
  const c=await start('interview')
  say(c,'Could you explain the difference between')
  assert.equal(c.pending,'')
  say(c,'one second','mic')
  say(c,'precision and recall?')
  assert.equal(c.pending,'Could you explain the difference between precision and recall?')
  clearTimeout(c.timer)
  assert.equal(c.live.lines.filter(l=>l.source==='system').length,1)
  say(c,'How would you handle')
  say(c,'What is a transaction?')
  assert.equal(c.pending,'What is a transaction?')
  clearTimeout(c.timer)
  await c.finish()
})

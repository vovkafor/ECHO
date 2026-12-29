import {test} from 'node:test'
import assert from 'node:assert/strict'
import {room,migrate,chunks,speechTime,screenQuestion,timeline} from '../rooms.mjs'
import {question,liveTask} from '../live.mjs'
test('legacy profile moves only to interview, restores history and keeps IDs',()=>{
 const store=migrate({cv:'secret',job:'other',history:[{question:'previous'}],context:'timeline'})
 const [interview,study,work]=store.rooms
 assert.equal(interview.cv,'secret')
 assert.equal(interview.sessions[0].turns[0].question,'previous')
 assert.equal(migrate(store),store)
 for(const r of [study,work])assert.doesNotMatch(JSON.stringify(r),/secret|other|previous|timeline/)
 assert.notEqual(room('study').id,study.id)
})
test('study, work and notes cannot receive the interview profile, no remote backup',()=>{
 for(const options of [{kind:'work'},{kind:'study'},{action:'notes'}]){
  const task=liveTask({...options,cv:'SecretCo',interviewNotes:'SecretCo',context:'Team meeting'})
  assert.equal(task.localOnly,true)
  assert.doesNotMatch(JSON.stringify(task),/SecretCo/)
 }
})
test('question detection and dedup inputs',()=>{
 for(const s of ['Why is the sky blue','Кто это?','Розкажіть про себе','How do you test a queue','Какая столица Франции'])assert.ok(question(s),s)
 for(const s of ['ok','Yes, it is.','Сегодня обсуждаем бюджет.'])assert.ok(!question(s))
 assert.equal(screenQuestion('Browser\nHow are you?\nTime',question),'How are you?')
})
test('long notes cover every line and preserve time',()=>{
 const text='α'.repeat(9500)+'\nVery important\n'+'м'.repeat(8900)
 assert.equal(chunks(text).join(''),text)
 assert.equal(speechTime(3661),'01:01:01')
 assert.match(timeline({lines:[{at:10,source:'mic',text:'Hello'}],turns:[]}),/00:00:10 mic · Hello/)
})
test('speech style and history limits',()=>{
 const req=liveTask({input:'What did I study?',style:'custom',custom:'one story',cv:'Verified course',history:['obsolete','second','recent'].map(question=>({question,text:'answer'}))})
 assert.match(req.messages[0].content,/one story/)
 assert.match(req.messages[0].content,/Verified course/)
 assert.equal(req.messages.length,2)
 assert.doesNotMatch(req.messages.at(-1).content,/second|recent/)
 assert.doesNotMatch(JSON.stringify(req),/"role":"assistant"/)
 assert.doesNotMatch(JSON.stringify(req),/obsolete/)
})
import {passRate} from '../live.mjs'
test('spoken calculations use verified counts, refuse ambiguity',()=>{
  assert.match(passRate({input:'Out of a suite of 25 tests with 4 failing, what percent passed?'}),/84%/)
  assert.match(passRate({input:'Как вычислить долю успешных проверок, если 3 из 60 провалились?',language:'ru'}),/95/)
  assert.equal(passRate({input:'4 tests, 6 failed. What percent passed?'}),undefined)
  assert.equal(passRate({input:'4 tests, 2 failed and 1 skipped. What percent passed?'}),undefined)
})
import {screenExcerpt} from '../rooms.mjs'
test('screen context keeps the previous topic without duplicating lines or growing forever',()=>{
 const s=screenExcerpt('Slide B\nSlide B\nQuestion?', 'Slide A\nSlide B')
 assert.equal(s,'Slide A\nSlide B\nQuestion?')
 assert.ok(screenExcerpt('x'.repeat(20000),s).length<1900)
 assert.equal(screenExcerpt('',s),'')
})

import {appendLine} from '../rooms.mjs'
test('speaker loopback is merged only across sources and within a short window',()=>{
 const rows=[]
 appendLine(rows,{at:1,text:'Where is the file',source:'mic'})
 appendLine(rows,{at:2,text:'Where is the file?',source:'system'})
 assert.equal(rows.length,1)
 assert.equal(rows[0].source,'system')
 appendLine(rows,{at:11,text:'Where is the file?',source:'mic'})
 assert.equal(rows.length,2)
})

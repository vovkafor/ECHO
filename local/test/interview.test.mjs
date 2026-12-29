import {test} from 'node:test'
import assert from 'node:assert/strict'
import {liveTask} from '../live.mjs'
import {interviewNotes,visualEvidence} from '../interview-notes.mjs'
import {vocabulary,normalizeSpeech} from '../vocabulary.mjs'
import {profileFacts} from '../interview.mjs'

const cv='Platform Engineer, Northwind 2021 - 2023\n• Built nightly data imports in Python.\n• Tested the recovery of an interrupted import.\nQA Engineer, Sunset 2024 - present\n• Reduced test time by 40% with parallel runs.'
const task=(input,more={})=>liveTask({input,cv,kind:'interview',language:'en',...more})
const result=(job,ids,answer)=>job.format(JSON.stringify({ids,answer}))

test('a guarded reply cannot stream a draft, leak a previous guess or borrow a metric',()=>{
  const job=task('What percentage did you save at Northwind?',{history:[{question:'Intro',text:'87%'}],screen:'90%',context:'I saved 70%'})
  assert.ok(job.schema&&job.localOnly)
  assert.doesNotMatch(JSON.stringify(job.messages),/87%|90%|70%|40%/)
  const text=result(job,[1,3],'I saved 87% with Kafka.')
  assert.match(text,/percentage/i)
  assert.doesNotMatch(text,/\d|Kafka|records/)
})
test('unknown tools, unknown IDs and invented implementation details are not spoken',()=>{
  const job=task('How did you recover the import?')
  const safe=result(job,[2],'I stored a lock flag in Redis.')
  assert.match(safe,/interrupted import/)
  assert.doesNotMatch(safe,/Redis|flag/)
  assert.doesNotMatch(result(job,[500],'I led 90 people'),/90/)
  assert.doesNotMatch(result(task('Did you use Kubernetes?'),[1],'I used Kubernetes'),/Kubernetes|Python/)
})
test('a quantified result stays scoped to the right employer',()=>{
  const job=task('What percentage did you save at Sunset?')
  assert.match(result(job,[1],'I saved 70%'),/40%/)
  assert.doesNotMatch(result(job,[1],'I saved 70%'),/70%/)
  assert.doesNotMatch(JSON.stringify(job.messages),/Northwind/)
})
test('technical scenario avoids unrelated CV, earlier answers and stale slides',()=>{
  const job=task('How would you test a chatbot?',{screen:'old slide',history:[{question:'Intro',text:'Guess'}]})
  assert.doesNotMatch(JSON.stringify(job.messages),/old slide|Northwind|Guess/)
  const visible=task('How would you address this incident on screen?',{screen:'Retry after timeout'})
  assert.match(JSON.stringify(visible.messages),/Retry after timeout/)
  assert.doesNotMatch(JSON.stringify(visible.messages),/Northwind/)
})
test('wrapped bullets and exact evidence retain context without contact data',()=>{
  const facts=profileFacts('name@example.com\nEngineer, Pine 2021 - present\n• Tested new features for\nweb clients.')
  assert.equal(facts.length,1)
  assert.equal(facts[0].text,'Tested new features for web clients.')
  assert.match(facts[0].section,/Pine/)
})
test('dictation substitutions require a matching multiword term',()=>{
  const vocab=vocabulary('River Workflow Agent\n• Checked document parsing.\nme@example.com')
  assert.equal(normalizeSpeech('Document pausing',vocab),'document parsing')
  assert.equal(normalizeSpeech('river work agent',vocab),'River Workflow Agent')
  assert.equal(normalizeSpeech('Document pausing',[]),'Document pausing')
  assert.ok(!vocab.join('').includes('@'))
})
test('minutes separate questions, screen, commitments and quotes without speaking for the user',()=>{
  const item={lines:[
    {at:1,source:'system',text:'Did you run tests at Sunset?'},
    {at:3,source:'mic',text:'I tested an import.'},
    {at:7,source:'system',text:'How would you fix this incident?',visual:'Upload timed out'},
    {at:12,source:'system',text:'Lena will call by Tuesday.'},
    {at:14,source:'system',text:'The budget is still open.'}
  ],turns:[{text:'I invented something.',question:'Did you run tests at Sunset?'}]}
  const notes=interviewNotes(item,'en')
  assert.match(notes,/Next steps\n- 00:00:12 · Lena will call by Tuesday/)
  assert.match(notes,/Still open\n- 00:00:14/)
  assert.match(notes,/Screen exercises\n- 00:00:07 · Upload timed out/)
  assert.doesNotMatch(notes,/invented|System|system|mic\b/)
  assert.ok(notes.endsWith('Did you run tests at Sunset?'))
})
test('a slide is only saved for matching tasks and excludes sensitive lines',()=>{
  assert.equal(visualEvidence('How did you start?', 'Other application'), '')
  assert.equal(visualEvidence('What is on screen?', 'Ticket 500\npassword is secret\nme@example.com'), 'Ticket 500')
  assert.equal(visualEvidence('What is on screen?', 'lots of other text\n'.repeat(20)), '')
})

test('menu bar, date and clock are stripped from the recorded slide',()=>{
  const frame=' Browser File Edit View\n• Q 8 Пн, 14 дек. 04:07 •\nAPl gateway\nRequest failed'
  assert.equal(visualEvidence('What happened on screen?',frame),'API gateway · Request failed')
})
test('scenario answers are checked before the imperative draft reaches the overlay',()=>{
  const job=task('How would you handle an order retry?')
  assert.ok(job.buffered)
  assert.equal(job.format('Use a idempotency key. Check the result.'),'I’d use an idempotency key. I’d check the result.')
  assert.doesNotMatch(JSON.stringify(job.messages),/Northwind/)
})
test('unsupported headcounts receive no invented numbers',()=>{
  const job=task('How many engineers reported directly to you at Northwind?')
  assert.doesNotMatch(result(job,[1],'I had 27 reports.'),/\d/)
})

test('freelance projects do not restrict the answer to personal projects',()=>{
 const job=task('How did you evaluate model outputs on freelance projects?',{cv:'Freelance | AI Engineer 2025\n• Evaluated outputs for relevance.\nSELECTED PERSONAL PROJECTS\n• Built an unrelated agent.'})
 assert.match(job.messages[0].content,/Evaluated outputs/)
})

test('overview can use explicit actions if the profile is written in third person',()=>{
 const job=task('Tell me about yourself.',{cv:'PROFESSIONAL PROFILE\nAutomation engineer.\nFreelance | AI Engineer 2025\n• Evaluated outputs for relevance.'})
 assert.match(result(job,[],''),/I evaluated outputs/)
})

test('unsupported premise, motivation and behavioral questions do not quote unrelated jobs',()=>{
 const answers=['Was UnlistedCo too small for you?', 'Why do you want to move on?', 'Can you describe a time you had to close a deal?'].map(q=>result(task(q),[1],'I built nightly data imports in Python.'))
 assert.equal(new Set(answers).size,3)
 for(const reply of answers)assert.doesNotMatch(reply,/imports|double-check|UnlistedCo/)
 assert.match(answers[2],/approach|hypothetical/i)
})
test('unverified numerical and negated statements cannot reverse the meaning of the CV',()=>{
 const job=task('How many people did you manage?')
 assert.doesNotMatch(result(job,[3],'I managed 40 people.'),/40|test time/)
 const neg=task('Did you use Python?',{cv:'I never used Python.'})
 assert.doesNotMatch(result(neg,[1],'I used Python.'),/^I used/)
})

test('current role uses the current section, not stale experience',()=>{
 const job=task('Can you tell us about your current position?')
 assert.match(result(job,[],' '),/40%/)
 assert.doesNotMatch(result(job,[1],'I built nightly data imports.'),/nightly/)
})

test('AI dictation repairs require relevant context and preserve programming eval',()=>{
 const terms=vocabulary('AI agents and LLM evaluation')
 assert.match(normalizeSpeech('Jhené and traditional programming',terms),/GenAI/)
 assert.match(normalizeSpeech('large language model guard drill',terms),/guardrails/)
 assert.equal(normalizeSpeech('LLM guard rails',terms),'LLM guardrails')
 assert.equal(normalizeSpeech('bridge guard rails',terms),'bridge guard rails')
 assert.equal(normalizeSpeech('Jhené and her brother',terms),'Jhené and her brother')
 assert.equal(normalizeSpeech('What is eval in Python?',terms),'What is eval in Python?')
 assert.equal(normalizeSpeech('What is eval?',terms),'What is LLM evaluation?')
 assert.equal(normalizeSpeech('What is eval?',[]),'What is eval?')
})

test('guardrails design is a spoken question and RLHF is repaired in context',()=>{
 const task=liveTask({kind:'interview',input:'When and how would you implement large language model guardrail?'})
 assert.ok(task.budget<=180)
 assert.match(JSON.stringify(task.messages),/permission check/)
 assert.equal(normalizeSpeech('What is RLHFN? Why is it important?',vocabulary('LLM evaluation')),'What is RLHF? Why is it important?')
})

test('spoken prompt challenge uses CV grounding even with a clipped past tense',()=>{
 const terms=vocabulary('LLM evaluation')
 const input=normalizeSpeech("What's describe a challenging prompt engineering problem that you solve?",terms)
 assert.match(input,/^Describe a challenging/)
 const task=liveTask({kind:'interview',input,cv:'I automated workflows.'})
 assert.ok(task.schema)
 assert.match(normalizeSpeech('Automation workflow with air handling monitoring and bugging?',terms),/error handling monitoring and debugging/)
})

test('workflow questions cover failure recovery and diagnosis',()=>{
  const prompt=task('How would you design a scalable automation workflow with error handling, monitoring and debugging?').messages.at(-1).content
  assert.match(prompt,/retries/)
  assert.match(prompt,/trace ID/)
})

test('interview notes keep every interviewer question and leave noisy mic readings in transcript',()=>{
  const lines=Array.from({length:14},(_,at)=>({at,source:'system',text:'How would you test service '+at+'?'}))
  lines.push({at:16,source:'mic',text:'Unreliable transcription of a suggested answer'})
  const notes=interviewNotes({lines,turns:[]},'en')
  assert.equal(notes.match(/test service/g).length,14)
  assert.doesNotMatch(notes,/Unreliable/)
  assert.equal(lines.length,15)
})

test('technical previews format complete words and CV answers remain private until verified',()=>{
  const job=task('How would you handle an order retry?')
  assert.equal(job.preview('Us'),'')
  assert.equal(job.preview('Use a ke'),'I’d use a')
  assert.equal(task('Tell me about your experience').preview,undefined)
})
test('recognition tolerates split acronyms and personal prompts without punctuation',()=>{
  const terms=vocabulary('AI agents, LLM evaluation, Python and SQL')
  assert.equal(normalizeSpeech('How do you evaluate an LMM without labels',terms),'How do you evaluate an LLM without labels')
  assert.equal(normalizeSpeech('Explain the L M M in finance',[]),'Explain the L M M in finance')
  assert.equal(normalizeSpeech('Explain S Q L and L L M',terms),'Explain SQL and LLM')
  assert.ok(task('Tell me about a time you optimized a process').schema)
})

test('imperfect dictation still routes past work to evidence and keeps technical distinctions',()=>{
  assert.ok(task('Tell me about a process optimized with Python').schema)
  assert.ok(task('Tell me about a project where you wrote code').schema)
  assert.match(task('Could you explain how you would handle a time out in a payment workflow?').messages.at(-1).content,/idempotency key/)
  assert.doesNotMatch(task('What is the difference between precision and recall?').messages.at(-1).content,/top K/)
  assert.match(task('How do you evaluate an LLM without label data?').messages.at(-1).content,/human review/)
})

test('technical speech corrections need matching subject context',()=>{
  const terms=vocabulary('LLM evaluation')
  assert.equal(normalizeSpeech('Use retrieval or fine chewing?',terms),'Use retrieval or fine-tuning?')
  assert.equal(normalizeSpeech('Is fine chewing important?',terms),'Is fine chewing important?')
})

test('brief example focuses on the requested technology within the same job',()=>{
  const job=task('Tell me about a time you optimized a process with Python and SQL.',{
    cv:'Developer | Example 2020 – 2024\n• Integrated APIs and trained client teams.\n• Automated weekly imports with Python and SQL.'
  })
  const text=result(job,[1,2],'I integrated APIs and trained client teams. I automated weekly imports with Python and SQL.')
  assert.match(text,/Python and SQL/)
  assert.doesNotMatch(text,/trained|APIs/)
})

test('technical questions survive indirect wording without claiming past work',()=>{
  for(const q of ['Could you explain the difference between precision and recall?', 'Have you explained the difference between precision and recall?']){
    const job=task(q)
    assert.equal(job.schema,undefined)
    assert.match(job.messages.at(-1).content,/denominators/)
    assert.doesNotMatch(JSON.stringify(job.messages),/Northwind/)
  }
  assert.ok(task('Have you explained the difference between models to customers at Northwind?').schema)
  assert.match(task('What would you do if a payment request timed out?').messages.at(-1).content,/idempotency key/)
})
test('experience with two tools can use one explicit CV action even if the model selected nothing',()=>{
  const question='Tell me about your experience with Python and SQL.'
  const job=task(question,{cv:'Developer 2022 – 2024\n• Automated weekly imports with Python and SQL.'})
  assert.equal(result(job,[],''),'I automated weekly imports with Python and SQL.')
  const different=task(question,{cv:'Built a Python service. Tested separate SQL queries.'})
  assert.doesNotMatch(result(different,[],''),/Python|SQL/)
})

test('a GenAI comparison distinguishes content generation from numeric prediction',()=>{
  const text=task('How is generative AI different from traditional programming?').messages.at(-1).content
  assert.match(text,/generate|draft/i)
  assert.match(text,/forecast/i)
})

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {technicalQuestion} from '../hybrid.mjs'
import {codexReply,parseResult} from '../codex.mjs'
test('hybrid excludes small talk, private experience and nontechnical requests',()=>{
  for(const input of ['Hi there','What is an API?','Tell me about your Kubernetes project','How would you design a queue for bob@example.org?','What was your strategy for scaling a database?'])
    assert.equal(technicalQuestion(input),false,input)
  for(const input of ['How would you design a scalable payment service?','Write a Python function for merging intervals','Как спроектировать распределённую очередь?','How do you prevent data leakage in a machine learning pipeline?'])
    assert.equal(technicalQuestion(input),true,input)
})
test('subscription rejects missing consent and implicit screenshots',async()=>{
  await assert.rejects(codexReply({input:'example'}),/consent/)
  await assert.rejects(codexReply({input:'example',confirmed:true,image:'abcd'}),/image/)
})
test('only completed Codex text may be displayed',()=>{
  const text='{"type":"item.completed","item":{"type":"agent_message","text":"Hello"}}\n'
  assert.throws(()=>parseResult(text))
  assert.throws(()=>parseResult('{"type":"turn.failed"}'))
  assert.equal(parseResult(text+'{"type":"turn.completed"}'),'Hello')
})
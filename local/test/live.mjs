import {answer,defaults} from '../router.mjs'
import {task} from '../tasks.mjs'
import assert from 'node:assert/strict'

const cv = 'Мария, разработчик. 2020–2024 Example. Писала сервисы на Python и PostgreSQL. Снизила задержку на 30%.'
const job = 'Ищем backend разработчика. Требуется Python и PostgreSQL. Желателен опыт с Kafka. Возможны дежурства по выходным.'
for (const action of ['match','job','cv']) {
  const local = action === 'job' ? 'uninstalled-test-model, qwen3:4b' : defaults.local
  const result = await answer({config:{...defaults,local}, ...task({cv,job,action})})
  console.log(action, result.text)
  assert.ok(result.text.length > 100)
  if(action === 'job') assert.ok(result.source.includes('qwen3:4b') && result.failures.length === 1)
  if(action === 'match') {
    assert.match(result.text,/Совпадение [1-9]/)
    assert.match(result.text,/Kafka.*нет подтверждения/i)
  }
  if(action === 'cv') assert.match(result.text,/30%/)
}

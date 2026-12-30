import {interviewQuery} from './interview.mjs'

// Classify only the current spoken or typed question, never a screen transcript.
export function technicalQuestion(input=''){
  if(!input.trim()||input.length>2400||/@|https?:|(?:token|secret|password|api[_ -]?key)\s*[:=]|sk-[\w-]{10,}|\b(your|did you|have you|tell me about|last job)\b|ваш|тво[яй]|вы работали|ви працювали/i.test(input))return false
  if(interviewQuery({kind:'interview',input})==='personal')return false
  return /architect|scalab|distributed|trade.?off|concurren|debug|implement|design (?:a|an|the)\b|write (?:a|an|the)\b|algorithm|latency|pipeline|bottleneck|fault toleran|deadlock|optimi[sz]|system design|idempoten|complexity|race condition|retrieval|архитект|архітект|масштаб|распредел[её]н|розподілен|спроект|спроєкт|напиш[іи]|реализ|реаліз|оптимиз|оптиміз|алгоритм|отлад|налагодж/i.test(input)
}
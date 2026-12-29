// Send short glossary entries only to on-device dictation. Keep the raw
// recognition whenever we resolve a likely homophone against this profile.
export function vocabulary(cv='',extra=''){
  const source=[cv,extra].join('\n').slice(0,32000)
  const entries=new Set()
  if(/\b(?:LLMs?|GenAI|AI agents?|generative AI)\b/i.test(source))
    for(const term of ['GenAI','LLM','LLM evaluation','fine-tuning','retrieval','precision','recall','guardrails','observability','RLHF','RAG'])entries.add(term)
  for(const line of source.split('\n')){
    if(/@|https?:|[0-9]{5,}/i.test(line))continue
    if(/^[A-Z][\w+-]+(?: [A-Z][\w+-]+){1,4}$/.test(line.trim()))entries.add(line.trim())
    for(const match of line.matchAll(/\b(?:[A-Z]{2,}(?:\/[A-Z]+)?|[A-Z][a-z]+[A-Z]\w+|[a-zA-Z-]+ (?:parsing|recognition|automation|deployment|integration|tests?|processing|engineering|monitoring|pipelines?|evaluation))\b/g))entries.add(match[0])
  }
  return [...entries].filter(s=>s.length>=3&&s.length<=60).slice(0,70)
}

export function normalizeSpeech(text,terms=[]){
  for(const acronym of ['LLM','SQL','API','RLHF']){
    if(terms.includes(acronym))text=text.replace(new RegExp('\\b'+[...acronym].join('[. ]+')+'\\b','gi'),acronym)
  }
  if(terms.includes('GenAI')){
    if(/\b(?:retrieval|training|model|LLM|RAG)\b/i.test(text))text=text.replace(/\bfine chewing\b/gi,'fine-tuning')
    if(/\b(?:evaluat\w*|prompts?|language models?)\b/i.test(text))text=text.replace(/\bLMM\b/g,'LLM')
    text=text.replace(/\bRLHFN(?=\?\s*why\b)/gi,'RLHF')
    text=text.replace(/^what['’]s describe a /i,'Describe a ')
    if(/automation workflow/i.test(text))text=text.replace(/air handling/i,'error handling').replace(/monitoring and bugging/i,'monitoring and debugging')
    if(/traditional program|generative|language model/i.test(text))text=text.replace(/\b(?:Jhené|GNI)(?=\s|$)/gi,'GenAI')
    if(/AI agent/i.test(text))text=text.replace(/\bbrother system\b/gi,'broader system')
    if(/LLM|language model/i.test(text))text=text.replace(/\bguard (?:drill|rail)s?\b/gi,'guardrails')
    text=text.replace(/^(what do you mean(?: by)? )observe abilities([?.]?)$/i,'$1observability$2')
      .replace(/^(what (?:is|are) )evals?([?.]?)$/i,'$1LLM evaluation$2')
  }
  for(const term of terms){
    const parts=term.split(' ')
    if(parts.length<2)continue
    const pattern=parts.map((w,i)=>{
      const variable=(parts.length>=3&&i>0&&i<parts.length-1)||(parts.length===2&&i===1&&w.length>=7)
      return variable?'([a-zA-Z]+)':w.replace(/[+]/g,'\\+')
    }).join(' ')
    if(!pattern.includes('('))continue
    text=text.replace(new RegExp('\\b'+pattern+'\\b','ig'),(match,word)=>{
      if(!word)return match
      const expected=parts[1].toLowerCase(), actual=word.toLowerCase()
      if(parts.length===3&&actual.length>=4&&expected.startsWith(actual))return term
      if(parts.length===2&&actual.length===expected.length&&actual.slice(-3)===expected.slice(-3)&&
        [...actual].filter((x,i)=>expected[i]!==x).length===1)return term
      return match
    })
  }
  return text
}

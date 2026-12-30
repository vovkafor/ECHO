export function replayTimes(turns,timings){
  if(Array.isArray(timings)&&timings.length===turns.length&&timings.every(pair=>Array.isArray(pair)&&(pair.length===2||pair.length===3))&&timings.every(([start,answer],i)=>
    Number.isFinite(start)&&Number.isFinite(answer)&&start>=0&&answer>=start&&(!i||start>timings[i-1][1])))return timings
  return turns.map(t=>[t.at,t.answeredAt??t.at])
}

export function replayAt(times,time){
  const index=times.findLastIndex(([start])=>start<=time)
  return {index,visible:index>=0&&time>=times[index][1]}
}
// Legacy clips lack word timestamps. Approximate a prefix within each speech interval.
export function replayCaption(item,times,time){
  const {index,visible}=replayAt(times,time)
  const cue=item.captions?.findLast(c=>c.at<=time)
  if(cue?.text&&time-cue.at<4)return cue.text
  if(index<0)return ''
  const question=item.turns[index].question||''
  const [start,answer,end=answer]=times[index]
  if(visible||time>=end)return question
  const words=question.trim().split(/\s+/)
  const count=Math.floor(words.length*(time-start)/(end-start))
  return count?words.slice(0,count).join(' ')+'…':''
}

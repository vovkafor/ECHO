export function replayTimes(turns,timings){
  if(Array.isArray(timings)&&timings.length===turns.length&&timings.every(pair=>Array.isArray(pair)&&pair.length===2)&&timings.every(([start,answer],i)=>
    Number.isFinite(start)&&Number.isFinite(answer)&&start>=0&&answer>=start&&(!i||start>timings[i-1][1])))return timings
  return turns.map(t=>[t.at,t.at])
}

export function replayAt(times,time){
  const index=times.findLastIndex(([start])=>start<=time)
  return {index,visible:index>=0&&time>=times[index][1]}
}
// Estimates are ranges, never a promise or a fabricated end-to-end percentage.
export function estimateRemaining(job, progress, result, now=Date.now()) {
  if(!job||['complete','failed','queued'].includes(job.state))return null;
  const duration=Number(progress?.duration||result?.duration);
  if(!Number.isFinite(duration)||duration<=0)return null;
  const same=progress?.stage===job.state;
  const elapsed=Math.max(0,(now-Date.parse(same?progress.stage_started_at:job.updated))/1000)||0;
  const done=same?Number(progress.done)||0:0,total=same?Number(progress.total)||0:0;
  const summaryUnits=Math.max(2,Math.ceil((result?.segments?.reduce((n,s)=>n+s.text.length+60,0)||duration*15)/4500)+2);
  let low=0,high=0,basis='rough';
  if(job.state==='transcribing'){
    if(done>0&&total>done&&elapsed>5){const left=elapsed*(total-done)/done;low+=left*.7;high+=left*1.6;basis='measured';}
    else {low+=Math.max(60,duration-elapsed);high+=Math.max(120,duration*3-elapsed);}
  }
  if(['transcribing','diarizing'].includes(job.state)){
    const age=job.state==='diarizing'?elapsed:0;
    low+=Math.max(30,duration*.05-age);high+=Math.max(90,duration*.5-age);
  }
  if(job.state==='summarizing'){
    if(same&&progress.phase==='title'){low+=30;high+=240;}
    else if(done>0&&total>done&&elapsed>5){const left=elapsed*(total-done)/done;low+=left*.7;high+=left*1.7;basis='measured';}
    else {low+=Math.max(60,summaryUnits*90-elapsed);high+=Math.max(180,summaryUnits*300-elapsed);}
  }else {low+=summaryUnits*90;high+=summaryUnits*300;}
  return {min_seconds:Math.ceil(low),max_seconds:Math.ceil(Math.max(low,high)),basis};
}

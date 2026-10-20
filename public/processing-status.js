export function timeRange(estimate){
  if(!estimate)return 'הערכת הזמן תופיע לאחר מדידת אורך ההקלטה והקצב';
  const minutes=s=>Math.max(1,Math.ceil(s/60)),a=minutes(estimate.min_seconds),b=minutes(estimate.max_seconds);
  return 'הערכה עד לתמלול ולסיכום: כ־'+(a===b?a:a+'–'+b)+' דקות'+(estimate.basis==='rough'?' · הערכה ראשונית':' · לפי הקצב שנמדד');
}
export function uploadSeconds(offset,total,baselineOffset,started,now){
  const sent=offset-baselineOffset,elapsed=(now-started)/1000;
  return sent>0&&elapsed>=1&&offset<total?Math.ceil((total-offset)*elapsed/sent):null;
}
export function stageStatus(processing){
  const state=processing?.state||'queued',p=processing?.progress;
  const terminal=['failed','complete'].includes(state);
  const stages={queued:1,transcribing:1,diarizing:2,summarizing:3,complete:4,failed:-1};
  const labels={queued:'הקובץ נשמר · ממתין בתור',transcribing:'מתמללים את ההקלטה',diarizing:'מפרידים בין הדוברים',summarizing:p?.phase==='title'?'הסיכום נשמר · בוחרים כותרת':'מכינים את הסיכום',complete:'התמלול והסיכום מוכנים',failed:'העיבוד נעצר · הקובץ נשמר'};
  const fraction=!terminal&&p?.total>0?Math.min(.99,Math.max(0,p.done/p.total)):null;
  let title=labels[state]||'מעבדים את ההקלטה';
  if(state==='complete'&&processing.no_speech)title='הבדיקה הסתיימה · לא זוהה דיבור';
  else if(state==='complete'&&!(processing.transcript_ready&&processing.summary_ready))title='העיבוד הסתיים · בדקו את התוצאות';
  return {state,index:stages[state]??0,title,fraction,active:!terminal};
}

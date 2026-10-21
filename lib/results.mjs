import { mkdirSync,existsSync,readFileSync,writeFileSync,renameSync,openSync,fsyncSync,closeSync } from 'node:fs';
import path from 'node:path';
import { ApiError } from './storage.mjs';
import { estimateRemaining } from './progress.mjs';

export class Results {
  constructor(store,dataDir){
    this.store=store;this.db=store.db;this.dir=path.join(dataDir,'results');mkdirSync(this.dir,{recursive:true});
    this.db.exec("PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS jobs(upload_id TEXT PRIMARY KEY REFERENCES uploads(id),state TEXT NOT NULL DEFAULT 'queued',error TEXT,updated TEXT NOT NULL);");
    this.db.prepare("INSERT OR IGNORE INTO jobs(upload_id,state,updated) SELECT id,'queued',? FROM uploads WHERE status='ready'").run(new Date().toISOString());
  }
  enqueue(id){this.db.prepare("INSERT OR IGNORE INTO jobs(upload_id,state,updated) VALUES(?,'queued',?)").run(id,new Date().toISOString());}
  state(id){
    const job=this.db.prepare('SELECT state,error,updated FROM jobs WHERE upload_id=?').get(id);if(!job)return null;
    const read=file=>{try{return JSON.parse(readFileSync(file,'utf8'));}catch{return null;}};
    const result=read(this.file(id)),checkpoint=read(path.join(this.store.options.dataDir,'progress',id+'.json'));
    const progress=checkpoint?.upload_id===id&&checkpoint.stage===job.state&&Date.parse(checkpoint.updated_at)>=Date.parse(job.updated)?checkpoint:null;
    const transcriptReady=Boolean(result?.segments?.length),summaryReady=Boolean(/^(?:ollama|gemini):/.test(result?.summary_method||'')&&result?.summary?.overview);
    const ahead=job.state==='queued'?this.db.prepare("SELECT count(*) AS n FROM jobs j JOIN uploads u ON u.id=j.upload_id WHERE u.status='ready' AND j.upload_id<>? AND (j.state IN ('transcribing','diarizing','summarizing') OR (j.state='queued' AND (j.updated<? OR (j.updated=? AND j.upload_id<?))))").get(id,job.updated,job.updated,id).n:0;
    return {...job,progress,transcript_ready:transcriptReady,summary_ready:summaryReady,no_speech:result?.summary_method==='no_speech',queue_ahead:ahead,estimate:estimateRemaining(job,progress,result)};
  }
  recording(id){const row=this.store.get(id);if(row.status!=='ready')throw new ApiError(404,'ההקלטה עדיין לא מוכנה');return row;}
  file(id){return path.join(this.dir,id+'.json');}
  read(id){this.recording(id);return existsSync(this.file(id))?JSON.parse(readFileSync(this.file(id),'utf8')):null;}
  detail(id){return {recording:this.recording(id),processing:this.state(id),result:this.read(id)};}
  retry(id){this.recording(id);const state=this.state(id);if(state&&state.state!=='failed')throw new ApiError(409,'ההקלטה כבר מעובדת או ממתינה בתור');
    this.db.prepare("INSERT INTO jobs(upload_id,state,error,updated) VALUES(?,'queued',NULL,?) ON CONFLICT(upload_id) DO UPDATE SET state='queued',error=NULL,updated=excluded.updated").run(id,new Date().toISOString());}
  write(id,result){
    const tmp=this.file(id)+'.edit';writeFileSync(tmp,JSON.stringify(result),{mode:0o600});const fd=openSync(tmp,'r+');try{fsyncSync(fd);}finally{closeSync(fd);}renameSync(tmp,this.file(id));
  }
  edit(id,data,approve=false){
    const current=this.read(id);if(!current||this.state(id)?.state!=='complete')throw new ApiError(409,'התוצאות עדיין אינן מוכנות לעריכה');
    if(data.revision!==current.revision)throw new ApiError(409,'התוצאה עודכנה. רעננו ונסו שוב');
    if(approve){if(!current.segments.length||!current.summary?.overview||current.summary_method==='unavailable')throw new ApiError(400,'אין תמלול וסיכום לאישור');current.summary.status='approved';}
    else {
      const segments=data.segments,summary=data.summary;
      const text=(v,max=20000)=>typeof v==='string'&&v.length<=max;
      if(!Array.isArray(segments)||segments.length!==current.segments.length||!summary||!text(summary.overview))throw new ApiError(400,'התוצאה אינה תקינה');
      const ids=new Set(current.segments.map(s=>s.id));
      for(let i=0;i<segments.length;i++){
        const s=segments[i],old=current.segments[i];
        if(!s||s.id!==old.id||s.start!==old.start||s.end!==old.end||!text(s.text,10000)||!(s.speaker===null||text(s.speaker,80)))throw new ApiError(400,'מקטע תמלול אינו תקין');
      }
      const normalized={status:'draft',overview:summary.overview};
      for(const key of ['decisions','tasks','questions']){
        if(!Array.isArray(summary[key])||summary[key].length>1000)throw new ApiError(400,'הסיכום אינו תקין');
        normalized[key]=summary[key].map(item=>{
          if(!item||!text(item.text)||!item.text.trim()||!Array.isArray(item.segment_ids)||!item.segment_ids.length||item.segment_ids.some(id=>!ids.has(id)))throw new ApiError(400,'לכל פריט בסיכום נדרש תוכן ומקור מתוך התמלול');
          const value={text:item.text,segment_ids:[...new Set(item.segment_ids)]};
          if(key==='tasks'){for(const field of ['owner','due'])if(!(item[field]==null||text(item[field],200)))throw new ApiError(400,'משימה אינה תקינה');Object.assign(value,{owner:item.owner||null,due:item.due||null});}return value;
        });
      }
      current.segments=segments.map((s,i)=>({...current.segments[i],text:s.text,speaker:s.speaker}));current.summary=normalized;
    }
    current.revision++;current.reviewed_at=new Date().toISOString();this.write(id,current);return current;
  }
  markdown(id){
    const {recording:r,result:v}=this.detail(id);if(!v)throw new ApiError(409,'התמלול עדיין אינו מוכן');
    const time=s=>`${Math.floor(s/60)}:${String(Math.floor(s%60)).padStart(2,'0')}`;
    const lines=[`# ${r.title}`,`פרויקט: ${r.project_name}`,`תאריך: ${r.created}`,`גרסה: ${v.revision} · ${v.summary.status==='approved'?'מאושר':'טיוטה'}`,'','## תקציר',v.summary.overview];
    for(const [key,title] of [['decisions','החלטות'],['questions','שאלות פתוחות']]){lines.push('',`## ${title}`);for(const item of v.summary[key]||[])lines.push(`- ${item.text}${item.owner?' · אחראי: '+item.owner:''}${item.due?' · מועד: '+item.due:''} (${item.segment_ids.join(', ')})`);}
    lines.push('','## תמלול');for(const s of v.segments)lines.push(`\n[${time(s.start)}–${time(s.end)}] ${s.speaker||'דובר לא מזוהה'}${s.overlap?' · דיבור חופף':''} (${s.id})\n${s.text}`);
    return lines.join('\n');
  }
}

import { DatabaseSync } from 'node:sqlite';
import { randomUUID,createHash } from 'node:crypto';
import { mkdirSync, existsSync,statSync,truncateSync,openSync,writeSync,fsyncSync,closeSync,renameSync,readSync,unlinkSync } from 'node:fs';
import path from 'node:path';

export class ApiError extends Error {constructor(status,message){super(message);this.status=status;}}
const fail=(status,message)=>{throw new ApiError(status,message);};
const extensions=new Set(['m4a','mp3','wav','aac','ogg','opus','webm','mp4','flac']);
export class Storage {
  constructor(options){
    this.options=options;this.dir=path.join(options.dataDir,'uploads');mkdirSync(this.dir,{recursive:true});
    this.db=new DatabaseSync(path.join(options.dataDir,'nix.sqlite'));
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,name TEXT NOT NULL,name_key TEXT UNIQUE NOT NULL);
      CREATE TABLE IF NOT EXISTS uploads(id TEXT PRIMARY KEY,project_id TEXT NOT NULL REFERENCES projects(id),title TEXT NOT NULL,
      filename TEXT NOT NULL,size INTEGER NOT NULL,fingerprint TEXT NOT NULL,offset INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'uploading',created TEXT NOT NULL);`);
    if(!this.db.prepare('PRAGMA table_info(uploads)').all().some(c=>c.name==='deleted'))this.db.exec('ALTER TABLE uploads ADD COLUMN deleted TEXT');
    if(!this.db.prepare('PRAGMA table_info(projects)').all().some(c=>c.name==='deleted'))this.db.exec('ALTER TABLE projects ADD COLUMN deleted TEXT');
    if(!this.db.prepare('PRAGMA table_info(uploads)').all().some(c=>c.name==='project_status'))this.db.exec('ALTER TABLE uploads ADD COLUMN project_status TEXT');
    this.db.exec('PRAGMA busy_timeout=5000');
    const columns=this.db.prepare('PRAGMA table_info(uploads)').all();
    if(!columns.some(c=>c.name==='meeting_number'))this.db.exec('ALTER TABLE uploads ADD COLUMN meeting_number INTEGER');
    if(!columns.some(c=>c.name==='auto_title'))this.db.exec('ALTER TABLE uploads ADD COLUMN auto_title INTEGER NOT NULL DEFAULT 0');
    this.db.exec('CREATE TABLE IF NOT EXISTS project_meeting_counters(project_id TEXT PRIMARY KEY REFERENCES projects(id),next_number INTEGER NOT NULL)');
    this.db.exec('BEGIN IMMEDIATE');
    try{
      for(const project of this.projects()){
        const rows=this.db.prepare('SELECT id,meeting_number FROM uploads WHERE project_id=? ORDER BY created,id').all(project.id);
        const used=new Set(rows.map(r=>r.meeting_number).filter(Boolean));let number=1;
        for(const row of rows)if(row.meeting_number==null){while(used.has(number))number++;this.db.prepare('UPDATE uploads SET meeting_number=? WHERE id=?').run(number,row.id);used.add(number++);}
        this.db.prepare('INSERT INTO project_meeting_counters VALUES(?,?) ON CONFLICT(project_id) DO UPDATE SET next_number=MAX(next_number,excluded.next_number)').run(project.id,Math.max(0,...used)+1);
      }
      this.db.exec('CREATE UNIQUE INDEX IF NOT EXISTS uploads_project_meeting_number ON uploads(project_id,meeting_number); COMMIT');
    }catch(error){this.db.exec('ROLLBACK');throw error;}
    for(const name of ['PDM','אלגואה','כללי'])if(!this.db.prepare('SELECT id FROM projects WHERE name_key=?').get(name.toLocaleLowerCase()))this.project(name);
    for(const u of this.db.prepare("SELECT * FROM uploads WHERE status='uploading'").all()){
      const final=this.file(u.id,true),part=this.file(u.id);
      if(existsSync(final)&&statSync(final).size===u.size)this.db.prepare("UPDATE uploads SET status='ready',offset=size WHERE id=?").run(u.id);
      else if(existsSync(part)){
        const size=statSync(part).size;
        if(size>=u.offset)truncateSync(part,u.offset);
        else throw new Error(`Upload storage truncated: ${u.id}`);
      } else if(u.offset)throw new Error(`Upload storage missing: ${u.id}`);
    }
  }
  file(id,final=false){return path.join(this.dir,id+(final?'.audio':'.part'));}
  projects(){return this.db.prepare('SELECT id,name FROM projects WHERE deleted IS NULL ORDER BY name').all();}
  projectTrash(){return this.db.prepare('SELECT id,name FROM projects WHERE deleted IS NOT NULL ORDER BY deleted DESC').all();}
  trashProject(id){
    this.db.exec('BEGIN IMMEDIATE');
    try{
      const project=this.db.prepare('SELECT id,deleted FROM projects WHERE id=?').get(id);
      if(!project)fail(404,'הפרויקט לא נמצא');
      if(!project.deleted){
        if(this.db.prepare("SELECT id FROM uploads WHERE project_id=? AND status='uploading'").get(id))fail(409,'יש לסיים או לבטל העלאות בפרויקט לפני מחיקתו');
        if(this.db.prepare("SELECT u.id FROM uploads u JOIN jobs j ON j.upload_id=u.id WHERE u.project_id=? AND j.state IN ('transcribing','diarizing','summarizing')").get(id))fail(409,'יש להמתין לסיום עיבוד ההקלטות בפרויקט לפני מחיקתו');
        this.db.prepare("UPDATE uploads SET project_status=status,status='project_trashed' WHERE project_id=?").run(id);
        this.db.prepare('UPDATE projects SET deleted=? WHERE id=?').run(new Date().toISOString(),id);
      }
      this.db.exec('COMMIT');
    }catch(error){this.db.exec('ROLLBACK');throw error;}
  }
  restoreProject(id){
    this.db.exec('BEGIN IMMEDIATE');
    try{
      const project=this.db.prepare('SELECT id,deleted FROM projects WHERE id=?').get(id);
      if(!project)fail(404,'הפרויקט לא נמצא');
      if(project.deleted){
        this.db.prepare("UPDATE uploads SET status=project_status,project_status=NULL WHERE project_id=? AND status='project_trashed'").run(id);
        this.db.prepare('UPDATE projects SET deleted=NULL WHERE id=?').run(id);
      }
      this.db.exec('COMMIT');return project;
    }catch(error){this.db.exec('ROLLBACK');throw error;}
  }
  project(value){
    if(typeof value!=='string')fail(400,'יש להזין שם פרויקט');
    const name=value.trim().normalize('NFC');
    if(!name||name.length>80||/[\x00-\x1f\x7f]/.test(name))fail(400,'שם הפרויקט אינו תקין');
    const key=name.toLocaleLowerCase();let row=this.db.prepare('SELECT id,name,deleted FROM projects WHERE name_key=?').get(key);
    if(row?.deleted)fail(409,'פרויקט בשם הזה נמצא בסל המחזור. אפשר לשחזר אותו.');
    if(!row){row={id:randomUUID(),name};this.db.prepare('INSERT INTO projects(id,name,name_key) VALUES(?,?,?)').run(row.id,name,key);}return row;
  }
  start(data){
    const {projectId,size,filename,fingerprint}=data;const title=typeof data.title==='string'?data.title.trim():'';
    if(!this.db.prepare('SELECT id FROM projects WHERE id=? AND deleted IS NULL').get(String(projectId)))fail(400,'יש לבחור פרויקט');
    if(data.title!=null&&typeof data.title!=='string'||title.length>160||/[\x00-\x1f\x7f]/.test(title))fail(400,'יש להזין שם ישיבה תקין');
    if(!Number.isSafeInteger(size)||size<1||size>this.options.maxFileBytes)fail(400,'גודל ההקלטה אינו תקין או חורג מהמותר');
    if(typeof filename!=='string'||filename.length>240||/[\\/\x00-\x1f\x7f]/.test(filename)||!extensions.has(filename.split('.').pop()?.toLowerCase()))fail(400,'פורמט הקובץ אינו נתמך');
    if(typeof fingerprint!=='string'||fingerprint.length<1||fingerprint.length>256)fail(400,'מזהה הקובץ אינו תקין');
    const id=data.clientId||randomUUID();
    if(typeof id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id))fail(400,'מזהה העלאה אינו תקין');
    this.db.exec('BEGIN IMMEDIATE');
    try{
    if(!this.db.prepare('SELECT id FROM projects WHERE id=? AND deleted IS NULL').get(projectId))fail(400,'יש לבחור פרויקט');
    const existing=this.db.prepare('SELECT * FROM uploads WHERE id=?').get(id);
    if(existing){
      if(existing.status==='trashed')fail(409,'ההקלטה נמצאת בסל המחזור. שחזרו אותה כדי לפתוח אותה');
      if(existing.project_id!==projectId||(title?existing.title!==title:!existing.auto_title)||existing.filename!==filename||existing.size!==size||existing.fingerprint!==fingerprint)fail(409,'מזהה ההעלאה כבר משויך לקובץ אחר');
      this.db.exec('COMMIT');return this.get(id);
    }
    const used=this.db.prepare('SELECT COALESCE(SUM(size),0) AS total FROM uploads').get().total;
    if(used+size>this.options.quotaBytes)fail(413,'האחסון המוקצה לפיילוט מלא. פנו למנהל המערכת');
    this.db.prepare('INSERT OR IGNORE INTO project_meeting_counters VALUES(?,1)').run(projectId);
    const number=this.db.prepare('SELECT next_number FROM project_meeting_counters WHERE project_id=?').get(projectId).next_number;
    this.db.prepare('UPDATE project_meeting_counters SET next_number=next_number+1 WHERE project_id=?').run(projectId);
    const name=this.db.prepare('SELECT name FROM projects WHERE id=?').get(projectId).name;
    this.db.prepare('INSERT INTO uploads(id,project_id,title,filename,size,fingerprint,created,meeting_number,auto_title) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(id,projectId,title||`${name} · ישיבה ${number}`,filename,size,fingerprint,new Date().toISOString(),number,title?0:1);
    this.db.exec('COMMIT');return this.get(id);
    }catch(error){this.db.exec('ROLLBACK');throw error;}
  }
  get(id){
    if(!/^[0-9a-f-]{36}$/.test(id))fail(404,'ההקלטה לא נמצאה');
    const row=this.db.prepare('SELECT uploads.*, projects.name AS project_name FROM uploads JOIN projects ON projects.id=uploads.project_id WHERE uploads.id=? AND projects.deleted IS NULL').get(id);
    if(!row)fail(404,'ההקלטה לא נמצאה');return row;
  }
  append(id,offset,body,expectedHash){
    const u=this.get(id);
    if(u.status==='trashed')fail(409,'ההקלטה נמצאת בסל המחזור');
    if(!Number.isSafeInteger(offset)||offset<0)fail(400,'מיקום העלאה אינו תקין');
    if(!body.length||body.length>this.options.chunkBytes)fail(413,'מקטע ההעלאה גדול מדי');
    if(createHash('sha256').update(body).digest('hex')!==expectedHash)fail(400,'בדיקת שלמות המקטע נכשלה');
    if(offset<u.offset&&offset+body.length<=u.offset){
      const fd=openSync(this.file(id,u.status==='ready'),'r');const old=Buffer.alloc(body.length);
      try{readSync(fd,old,0,old.length,offset);}finally{closeSync(fd);}
      if(!old.equals(body))fail(409,'המקטע שונה מהמידע שכבר נשמר');return this.get(id);
    }
    if(u.status!=='uploading'||offset!==u.offset||offset+body.length>u.size)fail(409,'יש לסנכרן מחדש את התקדמות ההעלאה');
    const file=this.file(id);if(existsSync(file)&&statSync(file).size>offset)truncateSync(file,offset);
    const fd=openSync(file,existsSync(file)?'r+':'w',0o600);
    try{let written=0;while(written<body.length)written+=writeSync(fd,body,written,body.length-written,offset+written);fsyncSync(fd);}finally{closeSync(fd);}
    this.db.prepare('UPDATE uploads SET offset=? WHERE id=?').run(offset+body.length,id);return this.get(id);
  }
  complete(id){
    const u=this.get(id);if(u.status==='ready')return u;
    if(u.status==='trashed')fail(409,'ההקלטה נמצאת בסל המחזור');
    if(u.offset!==u.size)fail(409,'ההעלאה עדיין לא הושלמה');
    renameSync(this.file(id),this.file(id,true));this.db.prepare("UPDATE uploads SET status='ready' WHERE id=?").run(id);return this.get(id);
  }
  cancel(id){
    let u;try{u=this.get(id);}catch(e){if(e.status===404)return;throw e;}
    if(u.status!=='uploading')fail(409,'אי אפשר לבטל הקלטה שכבר נשמרה');
    if(existsSync(this.file(id)))unlinkSync(this.file(id));this.db.prepare('DELETE FROM uploads WHERE id=?').run(id);
  }
  recordings(){return this.db.prepare("SELECT uploads.*,projects.name AS project_name FROM uploads JOIN projects ON projects.id=uploads.project_id WHERE status='ready' ORDER BY created DESC").all();}
  trash(id){
    this.db.exec('BEGIN IMMEDIATE');
    try{
      const u=this.get(id);if(u.status==='trashed'){this.db.exec('COMMIT');return;}
      if(u.status!=='ready')fail(409,'יש לסיים או לבטל את ההעלאה לפני מחיקה');
      const job=this.db.prepare('SELECT state FROM jobs WHERE upload_id=?').get(id);
      if(job&&['transcribing','diarizing','summarizing'].includes(job.state))fail(409,'ההקלטה בעיבוד כרגע. ניתן למחוק אותה כשהעיבוד יסתיים');
      this.db.prepare("UPDATE uploads SET status='trashed',deleted=? WHERE id=?").run(new Date().toISOString(),id);
      this.db.exec('COMMIT');
    }catch(error){this.db.exec('ROLLBACK');throw error;}
  }
  trashed(){return this.db.prepare("SELECT uploads.*,projects.name AS project_name FROM uploads JOIN projects ON projects.id=uploads.project_id WHERE status='trashed' ORDER BY deleted DESC").all();}
  restore(id){
    const u=this.get(id);if(u.status==='ready')return u;
    if(u.status!=='trashed')fail(409,'ההקלטה אינה נמצאת בסל המחזור');
    this.db.prepare("UPDATE uploads SET status='ready',deleted=NULL WHERE id=?").run(id);return this.get(id);
  }
  close(){this.db.close();}
}

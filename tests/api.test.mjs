import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, appendFile,writeFile,mkdir } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash,randomUUID } from 'node:crypto';

// These tests exercise actual HTTP, SQLite and disk; no storage mocks.
const digest = b => createHash('sha256').update(b).digest('hex');
const { createApp } = await import('../server.mjs');
async function fixture(t, overrides = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'nix-stt-'));
  let app;
  const boot = async () => {
    app = await createApp({dataDir:dir,password:'a-long-team-password',secureCookies:false,
      maxFileBytes:100,quotaBytes:150,chunkBytes:4,...overrides});
    await new Promise(resolve => app.server.listen(0,'127.0.0.1',resolve));
    return `http://127.0.0.1:${app.server.address().port}`;
  };
  let base = await boot(); let cookie='';
  async function req(route, options = {}) {
    const headers = {...(options.body && !Buffer.isBuffer(options.body) ? {'content-type':'application/json'}:{}),cookie,...options.headers};
    const r = await fetch(base+route,{...options,headers});
    return r;
  }
  const login = async () => {
    const r = await req('/api/login',{method:'POST',body:JSON.stringify({password:'a-long-team-password'})});
    assert.equal(r.status,200); cookie=r.headers.get('set-cookie').split(';')[0];
  };
  t.after(async()=>{await app.close();await rm(dir,{recursive:true,force:true});});
  return {dir,req,login,restart:async()=>{await app.close();base=await boot();},
    project:async()=> (await (await req('/api/projects')).json()).projects[0].id,
    begin:async(projectId,body={})=>req('/api/uploads',{method:'POST',body:JSON.stringify({projectId,title:'ישיבת בדיקה',filename:'meeting.m4a',size:8,fingerprint:'test-file',...body})}),
    chunk:async(id,offset,b)=>req(`/api/uploads/${id}/chunk`,{method:'PUT',headers:{'content-type':'application/octet-stream','upload-offset':String(offset),'chunk-sha256':digest(b)},body:b})};
}
test('authentication protects data and rejects cross-origin writes',async t=>{
  const f=await fixture(t); assert.equal((await f.req('/api/projects')).status,401);
  assert.equal((await f.req('/api/login',{method:'POST',body:JSON.stringify({password:'wrong'})})).status,401);
  await f.login(); assert.equal((await f.req('/api/projects')).status,200);
  assert.equal((await f.req('/api/projects',{method:'POST',headers:{origin:'https://evil.example'},body:JSON.stringify({name:'evil'})})).status,403);
});

test('project trash preserves recordings, individual trash, counters and restart recovery',async t=>{
  const f=await fixture(t);await f.login();const projectId=await f.project();
  const a=await (await f.begin(projectId)).json();
  assert.equal((await f.req('/api/projects/'+projectId,{method:'DELETE'})).status,409);
  await f.chunk(a.id,0,Buffer.from('1234'));await f.chunk(a.id,4,Buffer.from('5678'));
  await f.req('/api/uploads/'+a.id+'/complete',{method:'POST'});
  const saved={upload_id:a.id,revision:1,segments:[{id:'s0001',text:'מקור שנשמר',start:0,end:1}],summary:{overview:'סיכום שמור',tasks:[]},summary_method:'gemini:test'};
  await writeFile(path.join(f.dir,'results',a.id+'.json'),JSON.stringify(saved));
  const b=await (await f.begin(projectId,{clientId:randomUUID()})).json();
  await f.chunk(b.id,0,Buffer.from('abcd'));await f.chunk(b.id,4,Buffer.from('efgh'));
  await f.req('/api/uploads/'+b.id+'/complete',{method:'POST'});
  await f.req('/api/recordings/'+b.id,{method:'DELETE'});
  const db=new DatabaseSync(path.join(f.dir,'nix.sqlite'));
  db.prepare("UPDATE jobs SET state='summarizing' WHERE upload_id=?").run(a.id);
  assert.equal((await f.req('/api/projects/'+projectId,{method:'DELETE'})).status,409);
  db.prepare("UPDATE jobs SET state='queued' WHERE upload_id=?").run(a.id);db.close();
  assert.equal((await f.req('/api/projects/'+projectId,{method:'DELETE'})).status,200);
  assert.equal((await f.begin(projectId)).status,400);
  assert.equal((await (await f.req('/api/projects')).json()).projects.some(p=>p.id===projectId),false);
  assert.equal((await f.req('/api/recordings/'+a.id+'/download')).status,404);
  assert.equal((await f.req('/api/recordings/'+b.id+'/restore',{method:'POST'})).status,404);
  await f.restart();await f.login();
  assert.equal((await (await f.req('/api/projects/trash')).json()).projects.some(p=>p.id===projectId),true);
  assert.equal((await f.req('/api/projects/'+projectId+'/restore',{method:'POST'})).status,200);
  assert.equal(Buffer.from(await (await f.req('/api/recordings/'+a.id+'/download')).arrayBuffer()).toString(),'12345678');
  assert.deepEqual((await (await f.req('/api/recordings/'+a.id+'/result')).json()).result,saved);
  assert.equal((await (await f.req('/api/trash')).json()).recordings.some(r=>r.id===b.id),true);
  const next=await (await f.begin(projectId)).json();assert.equal(next.meeting_number,3);
});

test('a shorter six-character team code is accepted and incorrect codes still fail',async t=>{
  const f=await fixture(t,{password:'Nix123'});
  assert.equal((await f.req('/api/login',{method:'POST',body:JSON.stringify({password:'Nix124'})})).status,401);
  assert.equal((await f.req('/api/login',{method:'POST',body:JSON.stringify({password:'Nix123'})})).status,200);
});

test('automatic meeting names are numbered per project and survive retries, cancellation and restart',async t=>{
  const f=await fixture(t);await f.login();const project=await f.project(),clientId=randomUUID();
  const first=await f.begin(project,{clientId,title:null});assert.equal(first.status,201);
  const a=await first.json();assert.equal(a.meeting_number,1);assert.match(a.title,/ישיבה 1$/);
  const retry=await(await f.begin(project,{clientId,title:null})).json();assert.equal(retry.id,a.id);assert.equal(retry.title,a.title);
  const others=await Promise.all([f.begin(project,{title:null}),f.begin(project,{title:null})]);
  const rows=await Promise.all(others.map(r=>r.json()));assert.deepEqual(rows.map(r=>r.meeting_number).sort(),[2,3]);
  assert.equal((await f.req('/api/uploads/'+rows[1].id,{method:'DELETE'})).status,200);
  await f.restart();await f.login();const next=await(await f.begin(project,{title:null})).json();assert.equal(next.meeting_number,4);
  const otherProject=await(await f.req('/api/projects',{method:'POST',body:JSON.stringify({name:'פרויקט חדש'})})).json();
  const separate=await(await f.begin(otherProject.project.id,{title:null})).json();assert.equal(separate.meeting_number,1);
});

test('legacy database gains numbering without renaming existing meetings',async t=>{
  const {Storage}=await import('../lib/storage.mjs');const dir=await mkdtemp(path.join(tmpdir(),'nix-migration-'));
  let store;t.after(async()=>{store?.close();await rm(dir,{recursive:true,force:true});});
  const db=new DatabaseSync(path.join(dir,'nix.sqlite'));
  db.exec("CREATE TABLE projects(id TEXT PRIMARY KEY,name TEXT,name_key TEXT UNIQUE); CREATE TABLE uploads(id TEXT PRIMARY KEY,project_id TEXT,title TEXT,filename TEXT,size INTEGER,fingerprint TEXT,offset INTEGER,status TEXT,created TEXT)");
  const project=randomUUID(),first=randomUUID(),second=randomUUID();db.prepare('INSERT INTO projects VALUES(?,?,?)').run(project,'Legacy','legacy');
  for(const [id,title,date] of [[first,'שם מקורי א','2020-01-01'],[second,'שם מקורי ב','2020-01-02']])db.prepare('INSERT INTO uploads VALUES(?,?,?,?,?,?,?,?,?)').run(id,project,title,'old.m4a',8,'old',8,'ready',date);
  db.close();store=new Storage({dataDir:dir,maxFileBytes:100,quotaBytes:150});
  assert.equal(store.get(first).meeting_number,1);assert.equal(store.get(second).meeting_number,2);assert.equal(store.get(first).title,'שם מקורי א');
  const next=store.start({projectId:project,filename:'new.m4a',size:8,fingerprint:'new'});
  assert.equal(next.meeting_number,3);assert.equal(next.title,'Legacy · ישיבה 3');
});

test('Markdown export omits follow-up tasks without deleting legacy summary data',async t=>{
  const f=await fixture(t);await f.login();const project=await f.project(),upload=await(await f.begin(project)).json();
  await f.chunk(upload.id,0,Buffer.from('abcd'));await f.chunk(upload.id,4,Buffer.from('efgh'));await f.req('/api/uploads/'+upload.id+'/complete',{method:'POST'});
  const value={revision:1,segments:[{id:'s0001',start:0,end:2,text:'שיחה',speaker:null,overlap:false}],summary:{status:'draft',overview:'סקירה',decisions:[],tasks:[{text:'פריט ישן שלא מציגים',segment_ids:['s0001']}],questions:[]}};
  const filename=path.join(f.dir,'results',upload.id+'.json');await writeFile(filename,JSON.stringify(value));
  const exported=await(await f.req('/api/recordings/'+upload.id+'/export')).text();assert.ok(exported.includes('סקירה'));assert.ok(!exported.includes('משימות'));assert.ok(!exported.includes('פריט ישן'));
  const detail=await(await f.req('/api/recordings/'+upload.id+'/result')).json();assert.equal(detail.result.summary.tasks.length,1);
});
test('chunks retry without duplication, survive restart and finalize idempotently',async t=>{
  const f=await fixture(t); await f.login();const project=await f.project();
  let r=await f.begin(project); assert.equal(r.status,201);const {id}=await r.json();
  const a=Buffer.from('abcd'),b=Buffer.from('efgh');
  assert.equal((await f.chunk(id,0,a)).status,200);
  assert.equal((await f.chunk(id,0,a)).status,200);
  assert.equal((await f.chunk(id,0,Buffer.from('zzzz'))).status,409);
  assert.equal((await f.chunk(id,6,b)).status,409);
  await appendFile(path.join(f.dir,'uploads',id+'.part'),'uncommitted');
  await f.restart();await f.login();
  assert.equal((await (await f.req('/api/uploads/'+id)).json()).offset,4);
  assert.equal((await f.chunk(id,4,b)).status,200);
  for(let i=0;i<2;i++) assert.equal((await f.req('/api/uploads/'+id+'/complete',{method:'POST'})).status,200);
  r=await f.req('/api/recordings/'+id+'/download');assert.equal(r.status,200);
  assert.equal(Buffer.from(await r.arrayBuffer()).toString(),'abcdefgh');
  assert.equal((await (await f.req('/api/recordings')).json()).recordings.length,1);
});
test('invalid size, extension, paths, digest, incomplete finalize and quota are rejected',async t=>{
  const f=await fixture(t);await f.login();const p=await f.project();
  for(const body of [{size:101},{size:0},{size:1.2},{filename:'../../outside.m4a'},{filename:'x.exe'}]) assert.equal((await f.begin(p,body)).status,400);
  const {id}=await (await f.begin(p,{size:80})).json();
  assert.equal((await f.begin(p,{size:80})).status,413);
  assert.equal((await f.req('/api/uploads/'+id+'/complete',{method:'POST'})).status,409);
  assert.equal((await f.req('/api/uploads/'+id+'/chunk',{method:'PUT',headers:{'content-type':'application/octet-stream','upload-offset':'0','chunk-sha256':'0'.repeat(64)},body:Buffer.from('abcd')})).status,400);
  assert.equal((await f.chunk(id,0,Buffer.from('abcde'))).status,413);
  assert.equal((await f.req('/api/uploads/not-a-uuid')).status,404);
});
test('projects normalize duplicate names and preserve Hebrew titles safely',async t=>{
  const f=await fixture(t);await f.login();
  const create=async name=>(await (await f.req('/api/projects',{method:'POST',body:JSON.stringify({name})})).json()).project;
  const a=await create('  אלגואה חדשה  '),b=await create('אלגואה חדשה');assert.equal(a.id,b.id);
  assert.equal(a.name,'אלגואה חדשה');
});
test('lost creation acknowledgement can retry without reserving quota twice',async t=>{
  const f=await fixture(t);await f.login();const p=await f.project(),clientId=randomUUID();
  const first=await f.begin(p,{size:80,clientId});assert.equal(first.status,201);
  const retry=await f.begin(p,{size:80,clientId});assert.equal(retry.status,201);
  assert.equal((await first.json()).id,(await retry.json()).id);
  assert.equal((await f.begin(p,{size:80,clientId,fingerprint:'different'})).status,409);
});
test('concurrent duplicate chunks and finalizations preserve one exact recording',async t=>{
  const f=await fixture(t);await f.login();const {id}=await(await f.begin(await f.project(),{size:4})).json();
  const chunks=await Promise.all([f.chunk(id,0,Buffer.from('abcd')),f.chunk(id,0,Buffer.from('abcd'))]);
  assert.deepEqual(chunks.map(r=>r.status),[200,200]);
  const completed=await Promise.all([f.req('/api/uploads/'+id+'/complete',{method:'POST'}),f.req('/api/uploads/'+id+'/complete',{method:'POST'})]);
  assert.deepEqual(completed.map(r=>r.status),[200,200]);
  const r=await f.req('/api/recordings/'+id+'/download');assert.equal(await r.text(),'abcd');
});
test('null JSON is a bad request rather than an internal server error',async t=>{
  const f=await fixture(t);
  assert.equal((await f.req('/api/login',{method:'POST',body:'null'})).status,400);
});
test('cancel retry releases quota and is safe when another tab already cancelled',async t=>{
  const f=await fixture(t);await f.login();const p=await f.project();
  const {id}=await(await f.begin(p,{size:80})).json();
  for(let i=0;i<2;i++)assert.equal((await f.req('/api/uploads/'+id,{method:'DELETE'})).status,200);
  assert.equal((await f.begin(p,{size:80})).status,201);
});
test('a valid long filename remains uploadable with browser file identity',async t=>{
  const {fileIdentity}=await import('../public/upload-identity.js');
  const f=await fixture(t);await f.login();const filename='א'.repeat(175)+'.m4a';
  const file=new File(['abcdefgh'],filename,{lastModified:12345});
  const fingerprint=await fileIdentity(file);
  assert.equal((await f.begin(await f.project(),{filename,fingerprint})).status,201);
});

test('completion queues once, range audio works, result edit and approval require current revision',async t=>{
  const f=await fixture(t);await f.login();const {id}=await(await f.begin(await f.project(),{size:4})).json();
  await f.chunk(id,0,Buffer.from('abcd'));for(let i=0;i<2;i++)await f.req(`/api/uploads/${id}/complete`,{method:'POST'});
  let detail=await(await f.req(`/api/recordings/${id}/result`)).json();assert.equal(detail.processing.state,'queued');assert.equal(detail.result,null);
  let r=await f.req(`/api/recordings/${id}/audio`,{headers:{range:'bytes=1-2'}});assert.equal(r.status,206);assert.equal(r.headers.get('content-range'),'bytes 1-2/4');assert.equal(await r.text(),'bc');
  assert.equal((await f.req(`/api/recordings/${id}/audio`,{headers:{range:'bytes=4-'}})).status,416);
  assert.equal((await f.req(`/api/recordings/${id}/retry`,{method:'POST'})).status,409);
  const db=new DatabaseSync(path.join(f.dir,'nix.sqlite'));assert.equal(db.prepare('SELECT COUNT(*) n FROM jobs').get().n,1);
  db.prepare("UPDATE jobs SET state='complete' WHERE upload_id=?").run(id);db.close();
  const result={schema:1,revision:1,segments:[{id:'s0001',start:0,end:1,text:'הוחלט לבדוק',speaker:null,overlap:false}],summary:{status:'draft',overview:'בדיקה',decisions:[{text:'לבדוק',segment_ids:['s0001']}],tasks:[],questions:[]}};
  await mkdir(path.join(f.dir,'results'),{recursive:true});await writeFile(path.join(f.dir,'results',id+'.json'),JSON.stringify(result));
  const patch=body=>f.req(`/api/recordings/${id}/result`,{method:'PATCH',body:JSON.stringify(body)});
  assert.equal((await patch({...result,summary:{...result.summary,decisions:[{text:'מזויף',segment_ids:['unknown']}]}})).status,400);
  assert.equal((await patch({...result,summary:{...result.summary,decisions:[{text:'ללא מקור',segment_ids:[]}]}})).status,400);
  r=await patch(result);assert.equal(r.status,200);assert.equal((await r.json()).result.revision,2);
  assert.equal((await patch(result)).status,409);
  r=await f.req(`/api/recordings/${id}/approve`,{method:'POST',body:JSON.stringify({revision:2})});assert.equal(r.status,200);assert.equal((await r.json()).result.summary.status,'approved');
  r=await f.req(`/api/recordings/${id}/export`);assert.match(await r.text(),/הוחלט לבדוק/);
  await f.restart();await f.login();detail=await(await f.req(`/api/recordings/${id}/result`)).json();assert.equal(detail.result.revision,3);assert.equal(detail.processing.state,'complete');
});

test('failed processing can be retried without reupload and does not discard stored results',async t=>{
  const f=await fixture(t);await f.login();const {id}=await(await f.begin(await f.project(),{size:4})).json();await f.chunk(id,0,Buffer.from('abcd'));await f.req(`/api/uploads/${id}/complete`,{method:'POST'});
  const db=new DatabaseSync(path.join(f.dir,'nix.sqlite'));db.prepare("UPDATE jobs SET state='failed',error='decode failed' WHERE upload_id=?").run(id);db.close();
  assert.equal((await f.req(`/api/recordings/${id}/retry`,{method:'POST'})).status,200);
  assert.equal((await(await f.req(`/api/recordings/${id}/result`)).json()).processing.state,'queued');
  assert.equal(await(await f.req(`/api/recordings/${id}/download`)).text(),'abcd');
});

test('progress API survives restart, exposes saved transcript, and rejects stale attempt telemetry',async t=>{
  const f=await fixture(t);await f.login();const {id}=await(await f.begin(await f.project(),{size:4})).json();await f.chunk(id,0,Buffer.from('abcd'));await f.req(`/api/uploads/${id}/complete`,{method:'POST'});
  const db=new DatabaseSync(path.join(f.dir,'nix.sqlite')),updated=new Date(Date.now()-120000).toISOString();
  db.prepare("UPDATE jobs SET state='transcribing',updated=? WHERE upload_id=?").run(updated,id);
  await mkdir(path.join(f.dir,'progress'),{recursive:true});
  const checkpoint={upload_id:id,stage:'transcribing',stage_started_at:updated,updated_at:new Date().toISOString(),duration:600,done:60,total:600};
  await writeFile(path.join(f.dir,'progress',id+'.json'),JSON.stringify(checkpoint));
  let detail=await(await f.req(`/api/recordings/${id}/result`)).json();assert.equal(detail.processing.progress.done,60);assert.equal(detail.processing.estimate.basis,'measured');
  await f.restart();await f.login();detail=await(await f.req(`/api/recordings/${id}/result`)).json();assert.equal(detail.processing.progress.total,600);
  db.prepare("UPDATE jobs SET state='summarizing',updated=? WHERE upload_id=?").run(new Date().toISOString(),id);
  await mkdir(path.join(f.dir,'results'),{recursive:true});await writeFile(path.join(f.dir,'results',id+'.json'),JSON.stringify({duration:600,segments:[{text:'תמלול שמור'}],summary_method:'unavailable'}));
  detail=await(await f.req(`/api/recordings/${id}/result`)).json();assert.equal(detail.processing.progress,null);assert.equal(detail.processing.transcript_ready,true);assert.equal(detail.processing.summary_ready,false);
  db.prepare("UPDATE jobs SET state='failed' WHERE upload_id=?").run(id);db.close();
  assert.equal((await f.req(`/api/recordings/${id}/retry`,{method:'POST'})).status,200);
  detail=await(await f.req(`/api/recordings/${id}/result`)).json();assert.equal(detail.processing.progress,null);assert.equal(detail.processing.estimate,null);assert.ok(detail.result.segments.length);
});

test('completed Gemini summaries are ready while an unavailable summary stays pending',async t=>{
  const f=await fixture(t);await f.login();const {id}=await(await f.begin(await f.project(),{size:4})).json();await f.chunk(id,0,Buffer.from('abcd'));await f.req(`/api/uploads/${id}/complete`,{method:'POST'});
  const db=new DatabaseSync(path.join(f.dir,'nix.sqlite'));db.prepare("UPDATE jobs SET state='complete' WHERE upload_id=?").run(id);db.close();
  await mkdir(path.join(f.dir,'results'),{recursive:true});
  for(const [method,ready] of [['gemini:gemini-3.8-flash',true],['ollama:qwen3.5:4b-q4_K_M',true],['unavailable',false]]){
    await writeFile(path.join(f.dir,'results',id+'.json'),JSON.stringify({segments:[{text:'תמלול'}],summary:{overview:'סיכום'},summary_method:method}));
    const detail=await(await f.req(`/api/recordings/${id}/result`)).json();assert.equal(detail.processing.summary_ready,ready);assert.equal(detail.processing.transcript_ready,true);
  }
});

test('trash hides audio/results, survives restart and restores the same recording without deleting bytes',async t=>{
  const f=await fixture(t);assert.equal((await f.req('/api/trash')).status,401);await f.login();
  const {id}=await(await f.begin(await f.project(),{size:4})).json();await f.chunk(id,0,Buffer.from('abcd'));await f.req(`/api/uploads/${id}/complete`,{method:'POST'});
  for(let i=0;i<2;i++)assert.equal((await f.req(`/api/recordings/${id}`,{method:'DELETE'})).status,200);
  assert.equal((await(await f.req('/api/recordings')).json()).recordings.length,0);
  assert.equal((await(await f.req('/api/trash')).json()).recordings[0].id,id);
  for(const action of ['audio','download','result','export'])assert.equal((await f.req(`/api/recordings/${id}/${action}`)).status,404);
  assert.equal((await f.chunk(id,0,Buffer.from('abcd'))).status,409);
  assert.equal((await f.req(`/api/uploads/${id}/complete`,{method:'POST'})).status,409);
  await f.restart();await f.login();assert.equal((await(await f.req('/api/trash')).json()).recordings.length,1);
  for(let i=0;i<2;i++)assert.equal((await f.req(`/api/recordings/${id}/restore`,{method:'POST',body:'{}'})).status,200);
  assert.equal((await(await f.req('/api/trash')).json()).recordings.length,0);
  assert.equal(await(await f.req(`/api/recordings/${id}/download`)).text(),'abcd');
});

test('active processing cannot be trashed, queued trash cannot be claimed, and restore keeps its queue',async t=>{
  const f=await fixture(t);await f.login();const {id}=await(await f.begin(await f.project(),{size:4})).json();await f.chunk(id,0,Buffer.from('abcd'));await f.req(`/api/uploads/${id}/complete`,{method:'POST'});
  const db=new DatabaseSync(path.join(f.dir,'nix.sqlite'));
  try{
    for(const state of ['transcribing','diarizing','summarizing']){db.prepare('UPDATE jobs SET state=? WHERE upload_id=?').run(state,id);assert.equal((await f.req(`/api/recordings/${id}`,{method:'DELETE'})).status,409);}
    db.prepare("UPDATE jobs SET state='queued' WHERE upload_id=?").run(id);
    assert.equal((await f.req(`/api/recordings/${id}`,{method:'DELETE'})).status,200);
    const claimable=()=>db.prepare("SELECT uploads.id FROM jobs JOIN uploads ON uploads.id=jobs.upload_id WHERE jobs.state='queued' AND uploads.status='ready'").all();
    assert.equal(claimable().length,0);
    await f.req(`/api/recordings/${id}/restore`,{method:'POST',body:'{}'});assert.equal(claimable().length,1);
  }finally{db.close();}
});

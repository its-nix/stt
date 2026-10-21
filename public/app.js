import { fileIdentity } from './upload-identity.js';
import { groupTranscriptTurns } from './transcript-turns.js';
import { timeRange, uploadSeconds, stageStatus } from './processing-status.js';
const $=id=>document.getElementById(id);
$('jump-upload').onclick=event=>{
  event.preventDefault();
  const header=document.querySelector('.topbar');
  document.documentElement.style.setProperty('--sticky-header-height',Math.ceil(header.getBoundingClientRect().height)+'px');
  $('upload-start').scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  $('project-selected').focus({preventScroll:true});
};
let projects=[],recordings=[],selectedProject='',pending=null,file=null,busy=false,paused=false;
let settings={chunkBytes:4*1024**2,maxFileBytes:2*1024**3};
let openedId=null,detailData=null,editing=false,detailBusy=false,pollBusy=false,detailVersion=0;
let detailView='summary';
let trashView=false,trashedRecordings=[],lastDeletedId=null;
const rowActions=new Set();
let uploadMeter=null,activitySignature='',lastRefresh=Date.now();
let trackedId='';try{trackedId=localStorage.getItem('nix-last-recording')||'';}catch{}
function trackRecording(id){trackedId=id;try{localStorage.setItem('nix-last-recording',id);}catch{}}
$('open-upload-guide').onclick=()=>{$('upload-guide-dialog').showModal();$('upload-guide-dialog').querySelector('.result-dialog-body').scrollTop=0;document.documentElement.classList.add('result-open');$('upload-guide-title').focus({preventScroll:true});};
$('close-upload-guide').onclick=()=>$('upload-guide-dialog').close();
$('upload-guide-dialog').onclose=()=>{if(!$('result-dialog').open)document.documentElement.classList.remove('result-open');};
const processingLabels={queued:'בתור לעיבוד',transcribing:'מתמללים את ההקלטה',diarizing:'מפרידים דוברים',summarizing:'מכינים סיכום',complete:'העיבוד הסתיים · לפתיחת התוצאות',failed:'העיבוד דורש ניסיון נוסף'};
const processingLabel=p=>processingLabels[p?.state]||'נשמרה · טרם עובדה';
const recordingPath=id=>'/api/recordings/'+encodeURIComponent(id);
const key='nix-stt-pending-v1';
try{pending=JSON.parse(localStorage.getItem(key)||'null');}catch{localStorage.removeItem(key);}
const savePending=()=>{try{if(pending)localStorage.setItem(key,JSON.stringify(pending));else localStorage.removeItem(key);}catch{/* Upload remains valid on server if storage is unavailable. */}};
const bytes=n=>n>=1024**3?(n/1024**3).toFixed(2)+' GB':(n/1024**2).toFixed(1)+' MB';
async function api(route,options={}){
  const response=await fetch(route,{...options,credentials:'same-origin',headers:{...(typeof options.body==='string'?{'content-type':'application/json'}:{}),...options.headers}});
  const data=await response.json();if(!response.ok){const e=new Error(data.error||'אירעה תקלה');e.status=response.status;if(response.status===401){$('result-dialog').close();$('meeting-audio').pause();$('workspace').hidden=true;$('login-view').hidden=false;$('logout').hidden=true;$('jump-upload').hidden=true;}throw e;}return data;
}
function make(tag,text,className){const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(className)el.className=className;return el;}
function activityRing(fraction,active){
  const ring=make('div',undefined,'activity-ring'+(active?(fraction===null?' spinning':' running'):''));ring.setAttribute('aria-hidden','true');
  const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 48 48');
  for(const [cls,offset] of [['ring-track',0],['ring-meter',fraction===null?94:126*(1-fraction)]]){const circle=document.createElementNS(ns,'circle');for(const [key,value]of Object.entries({cx:24,cy:24,r:20,'stroke-dasharray':126,'stroke-dashoffset':offset,class:cls}))circle.setAttribute(key,value);svg.append(circle);}
  ring.append(svg,make('span',fraction===null?'':Math.floor(fraction*100)+'%'));return ring;
}
function renderActivity(){
  const focusKey=document.activeElement?.dataset.activityAction;
  const projectRecordings=recordings.filter(r=>r.project_id===selectedProject);
  const recentlyComplete=new Set(projectRecordings.filter(r=>r.processing?.state==='complete'&&Date.now()-Date.parse(r.processing.updated)<86400000).sort((a,b)=>Date.parse(b.processing.updated)-Date.parse(a.processing.updated)).slice(0,3).map(r=>r.id));
  const list=$('activity-list'),items=projectRecordings.filter(r=>r.processing&&(r.processing.state!=='complete'||r.id===trackedId||recentlyComplete.has(r.id)));list.replaceChildren();
  if(uploadMeter&&pending&&pending.projectId===selectedProject){
    const card=make('article',undefined,'activity-card'),info=make('div',undefined,'activity-info'),fraction=uploadMeter.total?uploadMeter.offset/uploadMeter.total:null;
    const remaining=uploadSeconds(uploadMeter.offset,uploadMeter.total,uploadMeter.baseline,uploadMeter.started,Date.now());
    info.append(make('h3',pending.assignedTitle||'הקלטה חדשה'),make('p',paused?'ההעלאה מושהית':busy?'מעלים את הקובץ לשרת':'ההעלאה ממתינה להמשך','activity-stage'));
    info.append(make('p',fraction===1?'הקובץ הועבר · מסיימים שמירה':remaining===null?'מחשבים את זמן ההעלאה לפי קצב החיבור…':'עוד כ־'+Math.max(1,Math.ceil(remaining/60))+' דקות להעברת הקובץ','activity-eta'),make('p',bytes(uploadMeter.offset)+' מתוך '+bytes(uploadMeter.total)+' · לאחר ההעברה מתחילים תמלול וסיכום','muted'));
    card.append(activityRing(fraction===null?null:Math.min(.99,fraction),busy&&!paused),info);list.append(card);
  }
  for(const r of items){
    const p=r.processing,s=stageStatus(p),card=make('article',undefined,'activity-card '+s.state),info=make('div',undefined,'activity-info');
    info.append(make('h3',r.title),make('p',(projects.find(x=>x.id===r.project_id)?.name||'')+' · '+s.title,'activity-stage'));
    const steps=make('ol',undefined,'activity-stages');steps.setAttribute('aria-label','שלבי העיבוד');
    ['העלאה','תמלול','דוברים','סיכום','מוכן'].forEach((label,index)=>{const step=make('li',label,index<s.index?'done':index===s.index?'current':'');if(index===s.index)step.setAttribute('aria-current','step');steps.append(step);});info.append(steps);
    if(s.state==='failed')info.append(make('p',p.error||'העיבוד לא הושלם. הקובץ המקורי נשמר.','activity-error'));
    else if(s.state==='queued')info.append(make('p',p.queue_ahead?'יש '+p.queue_ahead+' הקלטות לפניה · הערכת הזמן תופיע כשיגיע תורה':'ממתינים לתחילת העיבוד · אפשר לסגור את העמוד','activity-eta'));
    else if(s.active)info.append(make('p',timeRange(p.estimate),'activity-eta'));
    if(s.fraction!==null)info.append(make('p',Math.floor(s.fraction*100)+'% מהשלב הנוכחי','muted'));
    if(p.transcript_ready&&s.state!=='complete')info.append(make('p','התמלול כבר שמור וזמין לצפייה.'+(s.state==='failed'?'':' הסיכום עדיין בעיבוד.'),'activity-partial'));
    const controls=make('div',undefined,'activity-actions'),open=action(s.state==='complete'?'פתיחת התוצאות':p.transcript_ready?'פתיחת התמלול והמצב':'פרטי ההקלטה',()=>{selectedProject=r.project_id;trashView=false;renderProjects();renderRecordings();openRecording(r.id);},'secondary');open.dataset.activityAction=r.id+':open';controls.append(open);
    if(s.state==='failed'){const retry=action('ניסיון נוסף',()=>retryFromActivity(r.id),'text-button');retry.dataset.activityAction=r.id+':retry';retry.disabled=rowActions.has(r.id);controls.append(retry);}
    card.append(activityRing(s.state==='complete'?1:s.fraction,s.active),info,controls);list.append(card);
  }
  $('activity-board').hidden=!list.childElementCount;
  const signature=items.map(r=>r.id+':'+r.processing.state+':'+(r.processing.progress?.phase||'')).join('|');
  if(signature!==activitySignature){$('activity-announcement').textContent=items.map(r=>r.title+': '+stageStatus(r.processing).title).join('. ');activitySignature=signature;}
  if(focusKey)Array.from(list.querySelectorAll('button')).find(b=>b.dataset.activityAction===focusKey)?.focus({preventScroll:true});
}
async function retryFromActivity(id){
  if(rowActions.has(id))return;rowActions.add(id);renderActivity();
  try{await api(recordingPath(id)+'/retry',{method:'POST',body:'{}'});trackRecording(id);await refresh();}
  catch(error){$('recording-action-error').textContent=error.message;}
  finally{rowActions.delete(id);renderActivity();}
}
function renderProjects(){
  const nav=$('project-list'),search=$('project-search').value.trim().toLocaleLowerCase();nav.replaceChildren();
  for(const p of projects.filter(p=>p.name.toLocaleLowerCase().includes(search))){
    const button=make('button',undefined,'project-button'+(p.id===selectedProject?' selected':''));button.type='button';button.disabled=busy||Boolean(pending&&p.id!==pending.projectId);button.setAttribute('aria-current',p.id===selectedProject?'true':'false');button.append(make('span',p.name),make('small',String(recordings.filter(r=>r.project_id===p.id).length)));
    button.onclick=()=>{if(busy)return;if(editing||detailBusy){$('recording-action-error').textContent='סיימו את העריכה לפני מעבר לפרויקט אחר.';return;}clearProjectDetail();$('project-action-message').textContent='';selectedProject=p.id;trashView=false;$('project-search').value='';$('project-picker').open=false;renderProjects();renderRecordings();renderActivity();$('project-selected').focus();};nav.append(button);
  }
  if(!nav.childElementCount)nav.append(make('p','לא נמצאו פרויקטים. אפשר ליצור פרויקט חדש בלחצן ＋.','muted'));
  const name=projects.find(p=>p.id===selectedProject)?.name||'';$('project-selected').textContent=name||'בחירת פרויקט';$('project-search').disabled=busy;$('new-project').disabled=busy||Boolean(pending);
  $('upload-heading').textContent=name?'הקלטה חדשה · '+name:'הישיבה הבאה מתחילה כאן';
  $('meeting-title').value=pending?.assignedTitle||pending?.title||(name?name+' · מספר הישיבה יוקצה אוטומטית':'השם ייווצר אוטומטית');
  $('delete-project').disabled=!name||busy||Boolean(pending)||recordings.some(r=>r.project_id===selectedProject&&['transcribing','diarizing','summarizing'].includes(r.processing?.state));
}
$('project-search').oninput=renderProjects;
$('project-picker').onkeydown=event=>{if(event.key==='Escape'){$('project-picker').open=false;$('project-selected').focus();}};
document.addEventListener('click',event=>{if(!$('project-picker').contains(event.target))$('project-picker').open=false;});
function themeLabel(){const dark=document.documentElement.dataset.theme==='dark';$('theme-toggle').textContent=dark?'מעבר למצב בהיר':'מעבר למצב לילה';$('theme-toggle').setAttribute('aria-pressed',String(dark));}
$('theme-toggle').onclick=()=>{const theme=document.documentElement.dataset.theme==='dark'?'light':'dark';document.documentElement.dataset.theme=theme;try{localStorage.setItem('nix-theme',theme);}catch{}themeLabel();};themeLabel();
function renderRecordings(){
  const list=$('recording-list'),items=(trashView?trashedRecordings:recordings).filter(r=>r.project_id===selectedProject);list.replaceChildren();$('recording-count').textContent=items.length;
  $('recordings-title').textContent=trashView?'סל המחזור בפרויקט':'הקלטות בפרויקט';$('trash-toggle').textContent=trashView?'חזרה להקלטות':'סל המחזור';$('trash-toggle').setAttribute('aria-pressed',String(trashView));
  if(trashView)list.append(make('p','ההקלטות כאן מוסתרות מהארכיון ואפשר לשחזר אותן. הקבצים נשמרים בשרת ועדיין תופסים מקום.','trash-explanation'));
  if(!selectedProject){list.append(make('p','בחרו פרויקט כדי לראות את ההקלטות וההתקדמות שלו.','empty-state'));return;}
  if(!items.length){const empty=make('div',undefined,'empty-state');empty.append(make('strong',trashView?'סל המחזור ריק':'עוד אין כאן הקלטות'),trashView?'הקלטות שתמחקו מהפרויקט יופיעו כאן.':'ההקלטה הראשונה שתעלו תופיע כאן.');list.append(empty);return;}
  for(const r of items){
    const row=make('article',undefined,'recording'),info=make('div',undefined,'recording-info');row.dataset.recordingId=r.id;row.append(make('span','≋','recording-icon'));
    info.append(make('h3',r.title),make('p',new Date(r.created).toLocaleDateString('he-IL')+' · '+bytes(r.size)+' · '+r.filename),make('span',trashView?'בסל המחזור':processingLabel(r.processing),'status'+(r.processing?.state==='failed'?' failed':'')));
    const actions=make('div',undefined,'recording-actions');
    if(trashView){const restore=action('שחזור ההקלטה',()=>restoreRecording(r.id));restore.disabled=rowActions.has(r.id);actions.append(restore);}
    else{
      const open=action('פתיחת הישיבה ←',()=>openRecording(r.id),'text-button');open.setAttribute('aria-expanded',String(openedId===r.id));open.setAttribute('aria-controls','recording-detail');
      const link=make('a','קובץ מקורי ↓','download');link.href=recordingPath(r.id)+'/download';
      const remove=action(undefined,()=>trashRecording(r),'icon-button danger-action'),active=['transcribing','diarizing','summarizing'].includes(r.processing?.state);
      remove.setAttribute('aria-label','מחיקת '+r.title);remove.title=active?'ניתן למחוק כשהעיבוד יסתיים':'העברה לסל המחזור';remove.disabled=active||rowActions.has(r.id);
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');for(const [key,value]of Object.entries({viewBox:'0 0 24 24',width:'20',height:'20',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))svg.setAttribute(key,value);
      const path=document.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d','M3 6h18M9 6V4h6v2M5 6l1 14h12l1-14M10 10v6M14 10v6');svg.append(path);remove.append(svg);actions.append(open,link,remove);
    }
    row.append(info,actions);list.append(row);
  }
}
async function refresh(){const before=JSON.stringify([projects,recordings,trashedRecordings,selectedProject]);const results=await Promise.all([api('/api/projects'),api('/api/recordings'),api('/api/trash')]);projects=results[0].projects;recordings=results[1].recordings;trashedRecordings=results[2].recordings;if(!projects.some(p=>p.id===selectedProject)){if(editing||detailBusy){detailMessage('הפרויקט אינו זמין. העריכה נשארה פתוחה; העתיקו את השינויים לפני ביטול העריכה. אפשר לשחזר דרך סל הפרויקטים.',true);}else{clearProjectDetail();selectedProject=projects.some(p=>p.id===pending?.projectId)?pending.projectId:'';}}if(before!==JSON.stringify([projects,recordings,trashedRecordings,selectedProject])){renderProjects();renderRecordings();}lastRefresh=Date.now();renderActivity();}
function clearProjectDetail(){openedId=null;detailData=null;detailVersion++;editing=false;$('result-dialog').close();$('meeting-audio').pause();$('meeting-audio').removeAttribute('src');$('recording-detail').hidden=true;}
let deletingProject=null;
$('delete-project').onclick=()=>{deletingProject=projects.find(p=>p.id===selectedProject);if(!deletingProject)return;if(editing||detailBusy){$('project-action-message').textContent='סיימו את העריכה לפני מחיקת פרויקט.';return;}$('delete-project-name').textContent=deletingProject.name;$('delete-project-error').textContent='';$('delete-project-dialog').showModal();};
$('cancel-project-delete').onclick=()=>$('delete-project-dialog').close();
$('delete-project-form').onsubmit=async event=>{event.preventDefault();if(!deletingProject)return;const button=event.submitter;button.disabled=true;try{await api('/api/projects/'+encodeURIComponent(deletingProject.id),{method:'DELETE'});clearProjectDetail();selectedProject='';trashView=false;await refresh();$('delete-project-dialog').close();$('project-action-message').textContent='הפרויקט הועבר לסל הפרויקטים. אפשר לשחזר אותו עם ההקלטות שלו.';}catch(error){$('delete-project-error').textContent=error.message;}finally{button.disabled=false;}};
async function renderProjectTrash(){const {projects:deleted}=await api('/api/projects/trash'),list=$('project-trash-list');list.replaceChildren();if(!deleted.length)list.append(make('p','אין פרויקטים בסל המחזור.','muted'));for(const project of deleted){const row=make('div',undefined,'project-trash-row'),restore=action('שחזור',async()=>{restore.disabled=true;try{await api('/api/projects/'+encodeURIComponent(project.id)+'/restore',{method:'POST',body:'{}'});await refresh();await renderProjectTrash();}catch(error){$('project-trash-error').textContent=error.message;restore.disabled=false;}},'secondary');restore.setAttribute('aria-label','שחזור '+project.name);row.append(make('strong',project.name),restore);list.append(row);}}
$('open-project-trash').onclick=async()=>{$('project-trash-error').textContent='';$('project-trash-list').textContent='טוענים פרויקטים…';$('project-trash-dialog').showModal();try{await renderProjectTrash();}catch(error){$('project-trash-error').textContent=error.message;}};
$('close-project-trash').onclick=()=>$('project-trash-dialog').close();
function recordingNotice(text,id=null){lastDeletedId=id;$('action-notice-text').textContent=text;$('action-notice').hidden=false;$('undo-delete').hidden=!id;}
async function trashRecording(recording){
  if(rowActions.has(recording.id))return;if(editing||detailBusy){$('recording-action-error').textContent='סיימו את העריכה או בטלו אותה לפני מחיקת הקלטה.';return;}
  rowActions.add(recording.id);$('recording-action-error').textContent='';renderRecordings();
  try{
    await api(recordingPath(recording.id),{method:'DELETE'});
    if(openedId===recording.id){editing=false;openedId=null;detailData=null;detailVersion++;$('meeting-audio').pause();$('meeting-audio').removeAttribute('src');$('recording-detail').hidden=true;}
    recordingNotice('״'+recording.title+'״ הועברה לסל המחזור.',recording.id);await refresh();$('undo-delete').focus({preventScroll:true});
  }catch(error){$('recording-action-error').textContent=error.message;await refresh().catch(()=>{});}finally{rowActions.delete(recording.id);renderRecordings();}
}
async function restoreRecording(id){
  if(rowActions.has(id))return;rowActions.add(id);$('recording-action-error').textContent='';renderRecordings();
  try{await api(recordingPath(id)+'/restore',{method:'POST',body:'{}'});recordingNotice('ההקלטה שוחזרה לארכיון הפרויקט.');await refresh();}
  catch(error){$('recording-action-error').textContent=error.message;}finally{rowActions.delete(id);renderRecordings();}
}
$('undo-delete').onclick=()=>{if(lastDeletedId)restoreRecording(lastDeletedId);};
$('trash-toggle').onclick=()=>{if(editing||detailBusy){$('recording-action-error').textContent='סיימו את העריכה או בטלו אותה לפני המעבר לסל המחזור.';return;}trashView=!trashView;renderRecordings();};
function timeLabel(seconds){const value=Math.max(0,Math.floor(Number(seconds)||0));return Math.floor(value/3600)>0?Math.floor(value/3600)+':'+String(Math.floor(value/60)%60).padStart(2,'0')+':'+String(value%60).padStart(2,'0'):Math.floor(value/60)+':'+String(value%60).padStart(2,'0');}
function action(text,handler,className='secondary'){const button=make('button',text,className);button.type='button';button.onclick=handler;return button;}
function detailMessage(text,error=false){for(const id of ['detail-message','result-message']){const message=$(id);message.textContent=text;message.className=error?'error':'muted';}}
function setResultView(view){
 if(editing)return;detailView=view;
 for(const name of ['summary','transcript']){
  $('show-'+name).setAttribute('aria-pressed',String(name===view));
  const panel=document.querySelector('.'+name+'-section');if(panel)panel.hidden=name!==view;
 }
 $('result-title').textContent=(view==='summary'?'סיכום · ':'תמלול · ')+(detailData?.recording.title||'פרטי הישיבה');
 const edit=$('edit-result');if(edit)edit.textContent=view==='summary'?'עריכת הסיכום':'עריכת התמלול';
 const approve=$('approve-result');if(approve)approve.hidden=view!=='summary';
}
function openResult(view){
 if(!detailData||editing||detailBusy)return;setResultView(view);
 if(!$('result-dialog').open){$('result-dialog').showModal();document.documentElement.classList.add('result-open');}
 $('detail-body').scrollTop=0;$('result-title').focus({preventScroll:true});
}
function closeResult(){
 if(editing||detailBusy){detailMessage('סיימו את העריכה או בטלו אותה לפני סגירת החלון.',true);return;}
 $('result-dialog').close();
}
$('open-summary').onclick=()=>openResult('summary');$('open-transcript').onclick=()=>openResult('transcript');
$('show-summary').onclick=()=>{setResultView('summary');$('detail-body').scrollTop=0;};$('show-transcript').onclick=()=>{setResultView('transcript');$('detail-body').scrollTop=0;};
$('close-result').onclick=closeResult;
$('result-dialog').oncancel=event=>{if(editing||detailBusy){event.preventDefault();detailMessage('סיימו את העריכה או בטלו אותה לפני סגירת החלון.',true);}};
$('result-dialog').onclose=()=>{$('meeting-audio').pause();document.documentElement.classList.remove('result-open');};
async function openRecording(id){
 if(editing||detailBusy||rowActions.size){detailMessage('סיימו את הפעולה הנוכחית לפני פתיחת ישיבה אחרת.',true);return;}
 openedId=id;detailData=null;const version=++detailVersion;$('recording-detail').hidden=false;$('detail-title').textContent=recordings.find(r=>r.id===id)?.title||'פרטי הישיבה';$('detail-body').replaceChildren();$('meeting-audio').src=recordingPath(id)+'/audio';detailMessage('טוענים את הישיבה…');renderRecordings();
 try{const data=await api(recordingPath(id)+'/result');if(openedId!==id||version!==detailVersion)return;detailData=data;renderDetail();$('recording-detail').scrollIntoView({behavior:'smooth',block:'start'});}catch(error){if(openedId===id&&version===detailVersion)detailMessage(error.message,true);}
}
function seekSegment(segment){setResultView('transcript');const player=$('meeting-audio');const seek=()=>{player.currentTime=Number(segment.start)||0;player.play().catch(()=>detailMessage('לחצו על נגן ההקלטה כדי להאזין.'));};if(player.readyState)seek();else player.addEventListener('loadedmetadata',seek,{once:true});const target=document.getElementById('segment-'+segment.id);if(target){target.tabIndex=-1;target.focus({preventScroll:true});target.scrollIntoView({behavior:'smooth',block:'center'});target.classList.remove('highlight');void target.offsetWidth;target.classList.add('highlight');}}
function sourceLinks(item,segments){const links=make('div',undefined,'source-links');for(const id of item.segment_ids||[]){const segment=segments.find(s=>s.id===id);if(segment)links.append(action('↗ '+timeLabel(segment.start),()=>seekSegment(segment),'source-link'));}return links;}
function renderDetail(){
 if(!detailData||editing)return;const {recording,processing,result}=detailData,body=$('detail-body');body.replaceChildren();$('detail-title').textContent=recording.title;detailMessage(processingLabel(processing));
 $('open-summary').disabled=!result&&processing?.state!=='failed';$('open-transcript').disabled=false;
 $('open-summary').textContent=!result&&processing?.state==='failed'?'פרטי התקלה וניסיון נוסף':'פתיחת סיכום ←';
 $('detail-review').textContent=result?(result.summary?.status==='approved'?'הסיכום אושר בצוות.':'הסיכום הוא טיוטה לבדיקה. אפשר לערוך ולאשר מתוך חלון הסיכום.'):'אפשר להאזין להקלטה בזמן שממתינים לתוצאות.';
 $('show-summary').disabled=false;$('show-transcript').disabled=false;
 if(processing?.state==='failed'){body.append(make('p',processing.error||'לא ניתן היה להשלים את העיבוד.','error'),action('ניסיון עיבוד נוסף',retryRecording));}
 if(!result){body.append(make('p',processing?.state==='failed'?'הקובץ המקורי עדיין זמין להאזנה ולהורדה.':'התוצאות יופיעו כאן כשהעיבוד יסתיים. העמוד מתעדכן אוטומטית.','result-empty'));setResultView(detailView);return;}
 const summary=result.summary||{status:'draft',overview:'',decisions:[],tasks:[],questions:[]};const toolbar=make('div',undefined,'result-toolbar'),status=make('span',summary.status==='approved'?'הסיכום אושר בצוות':result.reviewed_at?'טיוטה שנערכה בצוות':'טיוטה לבדיקה','review-state'),edit=action('עריכת הסיכום',startEditing);edit.id='edit-result';toolbar.append(status,edit);if(summary.status!=='approved'){const approve=action('אישור הסיכום',approveResult);approve.id='approve-result';toolbar.append(approve);}const exportLink=make('a','ייצוא Markdown ↓','download');exportLink.href=recordingPath(openedId)+'/export';exportLink.setAttribute('download','');toolbar.append(exportLink);if(processing?.state!=='complete')for(const button of toolbar.querySelectorAll('button'))button.disabled=true;body.append(toolbar);
 if(result.warnings?.length){const warnings=make('details',undefined,'notice result-notes');warnings.append(make('summary','הערות על התמלול והסיכום'));for(const warning of result.warnings)warnings.append(make('p',typeof warning==='string'?warning:JSON.stringify(warning)));body.append(warnings);}
 const summaryPanel=make('section',undefined,'summary-section');const summaryPending=result.summary_method==='unavailable'&&!['complete','failed'].includes(processing?.state);if(summaryPending){summaryPanel.append(make('h3','הסיכום בהכנה'),make('p','התמלול כבר זמין בלחצן תמלול בראש החלון. הסיכום יופיע כאן כשהעיבוד יסתיים.','muted'));}else{summaryPanel.append(make('h3','מה עלה בשיחה'),make('p',summary.overview||'לא נכתב סיכום כללי.','overview'));
 for(const [key,title] of [['decisions','החלטות'],['questions','שאלות פתוחות']]){summaryPanel.append(make('h4',title));const items=summary[key]||[];if(!items.length)summaryPanel.append(make('p','לא צוינו.','muted'));for(const item of items){const card=make('div',undefined,'summary-item');card.append(make('p',item.text));if(key==='tasks')card.append(make('p','אחראי/ת: '+(item.owner||'לא צוין')+' · מועד: '+(item.due||'לא צוין'),'muted'));card.append(sourceLinks(item,result.segments));summaryPanel.append(card);}}
 }body.append(summaryPanel);const transcript=make('section',undefined,'transcript-section');transcript.append(make('h3','התמלול'),make('p','לחצו על זמן כדי להאזין למקטע. שיוך דוברים אוטומטי דורש בדיקה מול ההקלטה.','muted'));
 for(const turn of groupTranscriptTurns(result.segments)){const paragraph=make('article',undefined,'transcript-segment');const meta=make('div',undefined,'segment-meta');meta.append(action(timeLabel(turn.start)+'–'+timeLabel(turn.end),()=>seekSegment(turn.segments[0]),'timestamp'),make('span',turn.speaker||'דובר/ת לא מזוהה'));if(turn.overlap)meta.append(make('span','דיבור חופף · דורש בדיקה','uncertain'));const text=make('p');for(const segment of turn.segments){const span=make('span',segment.text);span.id='segment-'+segment.id;text.append(span,document.createTextNode(' '));}paragraph.append(meta,text);transcript.append(paragraph);}body.append(transcript);setResultView(detailView);
}
function field(label,value,multiline=false){const wrapper=make('label',undefined,'editor-field');wrapper.append(make('span',label));const input=make(multiline?'textarea':'input');input.value=value??'';if(multiline)input.rows=3;wrapper.append(input);return {wrapper,input};}
function startEditing(){
 if(!detailData?.result||detailBusy||rowActions.size)return;editing=true;$('show-summary').disabled=true;$('show-transcript').disabled=true;const result=detailData.result,summary=result.summary||{},body=$('detail-body');body.replaceChildren();detailMessage('עריכה פתוחה · שמרו את השינויים או בטלו את העריכה כדי לחזור לתצוגה.');
 const form=make('form',undefined,'result-editor'),summaryEditor=make('section'),transcriptEditor=make('section');summaryEditor.hidden=detailView!=='summary';transcriptEditor.hidden=detailView!=='transcript';const overview=field('סיכום כללי',summary.overview,true);summaryEditor.append(make('h3','עריכת הסיכום'),overview.wrapper);const groups={};
 for(const [key,title] of [['decisions','החלטות'],['questions','שאלות פתוחות']]){const section=make('section',undefined,'edit-group'),items=[];groups[key]=items;section.append(make('h4',title));const addItem=item=>{const entry=make('div',undefined,'edit-item'),text=field('תוכן',item.text,true),owner=key==='tasks'?field('אחראי/ת',item.owner):null,due=key==='tasks'?field('מועד',item.due):null;const source=field('מזהי מקטעים כמקורות (מופרדים בפסיק)',(item.segment_ids||[]).join(', '));const model={entry,text,owner,due,source};items.push(model);entry.append(text.wrapper);if(owner)entry.append(owner.wrapper,due.wrapper);entry.append(source.wrapper,action('הסרה',()=>{items.splice(items.indexOf(model),1);entry.remove();},'text-button'));section.insertBefore(entry,add);};const add=action('＋ הוספת פריט',()=>addItem({text:'',segment_ids:[]}),'text-button');section.append(add);for(const item of summary[key]||[])addItem(item);summaryEditor.append(section);}
 transcriptEditor.append(make('h3','עריכת התמלול'));const segmentFields=result.segments.map(segment=>{const entry=make('div',undefined,'edit-segment'),text=field('מקטע '+segment.id+' · '+timeLabel(segment.start)+'–'+timeLabel(segment.end),segment.text,true),speaker=field('דובר/ת (ריק אם לא מזוהה)',segment.speaker);entry.append(text.wrapper,speaker.wrapper);transcriptEditor.append(entry);return {segment,text,speaker};});form.append(summaryEditor,transcriptEditor);
 const actions=make('div',undefined,'editor-actions'),save=make('button','שמירת השינויים','primary');save.type='submit';actions.append(save,action('ביטול העריכה',()=>{if(detailBusy)return;editing=false;renderDetail();}));form.append(actions);body.append(form);
 form.onsubmit=async event=>{event.preventDefault();if(detailBusy)return;const nextSummary={...summary,status:'draft',overview:overview.input.value};const knownIds=new Set(result.segments.map(s=>s.id));for(const [key,items] of Object.entries(groups)){nextSummary[key]=items.map(item=>{const entry={text:item.text.input.value,segment_ids:item.source.input.value.split(',').map(id=>id.trim()).filter(Boolean)};if(item.owner){entry.owner=item.owner.input.value||null;entry.due=item.due.input.value||null;}return entry;});if(nextSummary[key].some(item=>item.segment_ids.some(id=>!knownIds.has(id)))){detailMessage('יש מזהה מקטע שאינו קיים. השתמשו במזהים המופיעים בכותרות מקטעי התמלול.',true);return;}}
 detailBusy=true;save.disabled=true;try{await api(recordingPath(openedId)+'/result',{method:'PATCH',body:JSON.stringify({revision:result.revision,segments:segmentFields.map(({segment,text,speaker})=>({...segment,text:text.input.value,speaker:speaker.input.value.trim()||null})),summary:nextSummary})});detailData=await api(recordingPath(openedId)+'/result');editing=false;renderDetail();detailMessage('השינויים נשמרו כטיוטה. אפשר לבדוק ולאשר.');}catch(error){detailMessage(error.status===409?'הישיבה עודכנה במקום אחר. השינויים שלכם נשארו כאן; העתיקו אותם לפני ביטול העריכה ורענון.':error.message,true);}finally{detailBusy=false;save.disabled=false;}};
}
async function approveResult(){if(detailBusy||editing||rowActions.size||!detailData?.result)return;detailBusy=true;try{await api(recordingPath(openedId)+'/approve',{method:'POST',body:JSON.stringify({revision:detailData.result.revision})});detailData=await api(recordingPath(openedId)+'/result');renderDetail();detailMessage('הסיכום אושר.');}catch(error){detailMessage(error.status===409?'הישיבה עודכנה מאז שפתחתם אותה. רעננו ובדקו שוב לפני האישור.':error.message,true);}finally{detailBusy=false;}}
async function retryRecording(){if(detailBusy||rowActions.size)return;detailBusy=true;try{await api(recordingPath(openedId)+'/retry',{method:'POST',body:'{}'});detailData=await api(recordingPath(openedId)+'/result');renderDetail();await refresh();}catch(error){detailMessage(error.message,true);}finally{detailBusy=false;}}
async function pollProcessing(){if(pollBusy||$('workspace').hidden||document.hidden)return;pollBusy=true;try{await refresh();if(openedId&&!editing&&!detailBusy&&$('meeting-audio').paused){const id=openedId,version=detailVersion,data=await api(recordingPath(id)+'/result');if(openedId===id&&detailVersion===version&&!editing&&!detailBusy){const signature=value=>JSON.stringify([value?.processing,value?.result?.revision,value?.result?.summary_method,value?.result?.segments?.length]);const changed=signature(detailData)!==signature(data);detailData=data;if(changed)renderDetail();}}}catch(error){if(error.status!==401&&openedId&&!editing)detailMessage('העדכון האוטומטי נעצר זמנית. ננסה שוב בעוד רגע.',true);}finally{pollBusy=false;}}
setInterval(pollProcessing,5000);
setInterval(()=>{if(!$('workspace').hidden){const age=Date.now()-lastRefresh;$('activity-connection').textContent=age>20000?'החיבור לעדכונים מתעכב · המצב המוצג עשוי להיות ישן':'מתעדכן אוטומטית · העיבוד ממשיך בשרת';}},5000);
window.addEventListener('online',pollProcessing);document.addEventListener('visibilitychange',()=>{if(!document.hidden)pollProcessing();});
$('close-detail').onclick=()=>{if(editing||detailBusy){detailMessage('סיימו את העריכה או בטלו אותה לפני סגירת הישיבה.',true);return;}openedId=null;detailData=null;detailVersion++;$('meeting-audio').pause();$('meeting-audio').removeAttribute('src');$('recording-detail').hidden=true;renderRecordings();};
function pendingUI(){const exists=Boolean(pending);$('resume-note').hidden=!exists;$('cancel-button').hidden=!exists||busy;$('upload-button').textContent=exists?'המשך ההעלאה ←':'העלאת ההקלטה ←';if(exists){$('meeting-title').value=pending.assignedTitle||pending.title||'השם ומספר הישיבה ייווצרו אוטומטית';if(pending.projectId)selectedProject=pending.projectId;}}
function controls(active){busy=active;$('upload-button').disabled=active;$('audio-file').disabled=active;$('meeting-title').disabled=active;$('new-project').disabled=active;$('logout').disabled=active;$('pause-button').hidden=!active;$('cancel-button').hidden=active||!pending;renderProjects();}
function chooseFile(chosen){if(!chosen||busy)return;file=chosen;$('file-label').textContent=file.name;$('file-detail').textContent=bytes(file.size);$('upload-error').textContent='';$('upload-message').textContent='';}
async function chunkHash(buffer){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buffer)),b=>b.toString(16).padStart(2,'0')).join('');}
function progress(offset,total){if(!uploadMeter)uploadMeter={offset,total,baseline:offset,started:Date.now()};uploadMeter.offset=offset;uploadMeter.total=total;renderActivity();const percent=Math.floor(offset/total*100);$('progress-area').hidden=false;$('upload-progress').value=percent;$('progress-percent').textContent=percent+'%';$('progress-text').textContent=offset===total?'הקובץ הועלה. מסיימים שמירה…':'מעלים את ההקלטה';$('progress-detail').textContent=bytes(offset)+' מתוך '+bytes(total)+' · אפשר להשהות ולהמשיך בהמשך';}
$('login-form').onsubmit=async e=>{e.preventDefault();const button=e.submitter;button.disabled=true;$('login-error').textContent='';try{await api('/api/login',{method:'POST',body:JSON.stringify({password:$('password').value})});$('password').value='';await enter();}catch(error){$('login-error').textContent=error.message;}finally{button.disabled=false;}};
async function enter(){
  settings=await api('/api/session');
  if(pending){try{const saved=await api('/api/uploads/'+pending.id);
    if(saved.status==='ready'){await api('/api/uploads/'+pending.id+'/complete',{method:'POST'});trackRecording(pending.id);pending=null;savePending();}
    else uploadMeter={offset:saved.offset,total:saved.size,baseline:saved.offset,started:Date.now()};
  }catch(error){if(error.status===401)throw error;}}
  await refresh();pendingUI();renderProjects();$('login-view').hidden=true;$('workspace').hidden=false;$('logout').hidden=false;$('jump-upload').hidden=false;
}
$('logout').onclick=async()=>{if(editing||detailBusy){detailMessage('סיימו את העריכה או בטלו אותה לפני היציאה.',true);return;}try{await api('/api/logout',{method:'POST'});$('meeting-audio').pause();$('workspace').hidden=true;$('login-view').hidden=false;$('logout').hidden=true;$('jump-upload').hidden=true;}catch(e){$('upload-error').textContent=e.message;}};
$('new-project').onclick=()=>{$('project-error').textContent='';$('project-name').value='';$('project-dialog').showModal();};
$('close-dialog').onclick=()=>$('project-dialog').close();
$('project-form').onsubmit=async e=>{e.preventDefault();const button=e.submitter;button.disabled=true;try{const {project}=await api('/api/projects',{method:'POST',body:JSON.stringify({name:$('project-name').value})});selectedProject=project.id;await refresh();$('project-dialog').close();}catch(error){$('project-error').textContent=error.message;}finally{button.disabled=false;}};
$('audio-file').onchange=e=>chooseFile(e.target.files[0]);
const drop=$('drop-zone');drop.ondragover=e=>{e.preventDefault();if(!busy)drop.classList.add('dragging');};drop.ondragleave=()=>drop.classList.remove('dragging');drop.ondrop=e=>{e.preventDefault();drop.classList.remove('dragging');chooseFile(e.dataTransfer.files[0]);};
$('pause-button').onclick=()=>{paused=true;$('progress-text').textContent='מסיימים את המקטע הנוכחי ומשהים…';};
$('cancel-button').onclick=async()=>{if(busy||!pending)return;try{await api('/api/uploads/'+pending.id,{method:'DELETE'});pending=null;uploadMeter=null;savePending();pendingUI();renderActivity();$('progress-area').hidden=true;$('upload-message').textContent='ההעלאה בוטלה. אפשר לבחור הקלטה אחרת.';}catch(e){$('upload-error').textContent=e.message;}};
$('refresh').onclick=async()=>{try{await refresh();if(openedId&&!editing&&!detailBusy){const id=openedId,version=detailVersion,data=await api(recordingPath(id)+'/result');if(openedId===id&&version===detailVersion&&!editing&&!detailBusy){detailData=data;renderDetail();}}}catch(e){$('upload-error').textContent=e.message;}};
$('upload-form').onsubmit=async e=>{
 e.preventDefault();if(busy)return;$('upload-error').textContent='';$('upload-message').textContent='';
 if(!file){$('upload-error').textContent='בחרו קובץ הקלטה כדי להתחיל';return;}
 if(!selectedProject){$('upload-error').textContent='בחרו פרויקט לפני העלאת הקלטה';$('project-selected').focus();return;}
 if(file.size<1||file.size>settings.maxFileBytes){$('upload-error').textContent='בחרו הקלטה בגודל של עד 2GB';return;}
 if(!/\.(m4a|mp3|wav|aac|ogg|opus|webm|mp4|flac)$/i.test(file.name)){$('upload-error').textContent='בחרו קובץ שמע באחד הפורמטים שמופיעים למעלה';return;}
 controls(true);paused=false;uploadMeter=null;let wakeLock;
 try{
  try{wakeLock=await navigator.wakeLock?.request('screen');}catch{}
  const identity=await fileIdentity(file);
  if(pending&&pending.fingerprint!==identity)throw new Error('זו העלאה של קובץ אחר. בחרו את הקובץ המקורי או בטלו את ההעלאה הקודמת.');
  if(!pending){pending={id:crypto.randomUUID(),projectId:selectedProject,fingerprint:identity};savePending();}
  let state=await api('/api/uploads',{method:'POST',body:JSON.stringify({clientId:pending.id,projectId:pending.projectId,title:pending.title,filename:file.name,size:file.size,fingerprint:identity})});pending.assignedTitle=state.title;savePending();$('meeting-title').value=state.title;let failures=0;
  while(state.offset<file.size&&!paused){
   progress(state.offset,file.size);const offset=state.offset;const buffer=await file.slice(offset,Math.min(offset+settings.chunkBytes,file.size)).arrayBuffer();
   try{state=await api('/api/uploads/'+pending.id+'/chunk',{method:'PUT',headers:{'content-type':'application/octet-stream','upload-offset':String(offset),'chunk-sha256':await chunkHash(buffer)},body:buffer});failures=0;}
   catch(error){if([400,401,403,404,413,415].includes(error.status)||++failures>3)throw error;await new Promise(r=>setTimeout(r,1000*failures));state=await api('/api/uploads/'+pending.id);}
  }
  progress(state.offset,file.size);
  if(paused){$('progress-text').textContent='ההעלאה הושהתה';$('upload-message').textContent='המקטעים שכבר הועלו שמורים. אפשר ללחוץ על המשך ההעלאה.';return;}
  await api('/api/uploads/'+pending.id+'/complete',{method:'POST'});trackRecording(pending.id);uploadMeter=null;pending=null;savePending();file=null;$('audio-file').value='';$('file-label').textContent='בחירת הקלטה נוספת';$('file-detail').textContent='אפשר גם לגרור לכאן קובץ';$('meeting-title').value='';$('progress-area').hidden=true;trashView=false;$('upload-message').textContent='ההקלטה נשמרה ונוספה לתור העיבוד. התמלול והסיכום יופיעו בפרטי הישיבה. שמרו את המקור בטלפון עד לאימות הגיבוי.';await refresh();
 }catch(error){$('upload-error').textContent=error.message||'החיבור נקטע. המקטעים שנשמרו נשארים בשרת; נסו להמשיך את ההעלאה.';}
 finally{await wakeLock?.release().catch(()=>{});controls(false);pendingUI();renderActivity();}
};
window.addEventListener('beforeunload',e=>{if(busy||editing){e.preventDefault();e.returnValue='';}});
enter().catch(e=>{if(e.status!==401)$('login-error').textContent='לא ניתן להתחבר כרגע. נסו לרענן את העמוד.';});

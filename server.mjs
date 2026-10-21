import http from 'node:http';
import { mkdirSync,readFileSync,createReadStream } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { authentication } from './lib/auth.mjs';
import { Storage,ApiError } from './lib/storage.mjs';
import { Results } from './lib/results.mjs';

const here=path.dirname(fileURLToPath(import.meta.url));
export async function createApp(config){
  const options={maxFileBytes:2*1024**3,quotaBytes:10*1024**3,chunkBytes:4*1024**2,secureCookies:true,...config};
  mkdirSync(options.dataDir,{recursive:true,mode:0o700});
  const auth=authentication(options.dataDir,options.password,options.secureCookies),store=new Storage(options),attempts=new Map();
  const results=new Results(store,options.dataDir);
  const send=(res,status,data)=>{res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});res.end(JSON.stringify(data));};
  async function body(req,max){
    const length=Number(req.headers['content-length']);if(Number.isFinite(length)&&length>max)throw new ApiError(413,'הבקשה גדולה מדי');
    const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>max)throw new ApiError(413,'הבקשה גדולה מדי');chunks.push(chunk);}return Buffer.concat(chunks);
  }
  async function json(req,max=4096){
    if(!req.headers['content-type']?.startsWith('application/json'))throw new ApiError(415,'יש לשלוח JSON');
    try{const data=JSON.parse((await body(req,max)).toString('utf8'));if(!data||typeof data!=='object'||Array.isArray(data))throw new ApiError(400,'בקשה לא תקינה');return data;}catch(e){if(e instanceof ApiError)throw e;throw new ApiError(400,'בקשה לא תקינה');}
  }
  const server=http.createServer(async(req,res)=>{
    res.setHeader('x-content-type-options','nosniff');res.setHeader('referrer-policy','no-referrer');
    res.setHeader('content-security-policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    try{
      const url=new URL(req.url,'http://localhost'),route=url.pathname,method=req.method;
      if(!['GET','HEAD','POST','PUT','PATCH','DELETE'].includes(method))throw new ApiError(405,'פעולה לא נתמכת');
      if(!['GET','HEAD'].includes(method)){
        const origin=req.headers.origin;
        const expected=options.origin||`${options.secureCookies?'https':'http'}://${req.headers.host}`;
        if(req.headers['sec-fetch-site']==='cross-site'||origin&&origin!==expected)throw new ApiError(403,'מקור הבקשה אינו מורשה');
      }
      if(route==='/health'&&method==='GET')return send(res,200,{ok:true});
      if(route==='/api/login'&&method==='POST'){
        const key=req.socket.remoteAddress;const now=Date.now();
        if(attempts.size>1000)for(const [k,v]of attempts)if(now-v.start>900000)attempts.delete(k);
        let attempt=attempts.get(key);if(!attempt||now-attempt.start>900000){attempt={count:0,start:now};attempts.set(key,attempt);}
        if(attempt.count>=10)throw new ApiError(429,'יותר מדי ניסיונות. נסו שוב בעוד רבע שעה');
        const data=await json(req);attempt.count++;
        if(!auth.checkPassword(data.password))throw new ApiError(401,'קוד הכניסה אינו נכון');
        attempts.delete(key);res.setHeader('set-cookie',auth.issue());return send(res,200,{ok:true});
      }
      if(route.startsWith('/api/')){
        if(!auth.authorized(req))throw new ApiError(401,'נדרשת כניסה מחדש');
        if(route==='/api/session'&&method==='GET')return send(res,200,{ok:true,chunkBytes:options.chunkBytes,maxFileBytes:options.maxFileBytes});
        if(route==='/api/logout'&&method==='POST'){res.setHeader('set-cookie',auth.clear());return send(res,200,{ok:true});}
        if(route==='/api/projects'&&method==='GET')return send(res,200,{projects:store.projects()});
        if(route==='/api/projects'&&method==='POST')return send(res,201,{project:store.project((await json(req)).name)});
        if(route==='/api/projects/trash'&&method==='GET')return send(res,200,{projects:store.projectTrash()});
        const projectAction=route.match(/^\/api\/projects\/([^/]+)(?:\/(restore))?$/);
        if(projectAction&&method==='DELETE'&&!projectAction[2]){store.trashProject(projectAction[1]);return send(res,200,{ok:true});}
        if(projectAction&&method==='POST'&&projectAction[2]==='restore'){store.restoreProject(projectAction[1]);return send(res,200,{ok:true});}
        if(route==='/api/uploads'&&method==='POST')return send(res,201,store.start(await json(req)));
        if(route==='/api/recordings'&&method==='GET')return send(res,200,{recordings:store.recordings().map(r=>({...r,processing:results.state(r.id)}))});
        if(route==='/api/trash'&&method==='GET')return send(res,200,{recordings:store.trashed().map(r=>({...r,processing:results.state(r.id)}))});
        const remove=route.match(/^\/api\/recordings\/([^/]+)$/);
        if(remove&&method==='DELETE'){store.trash(remove[1]);return send(res,200,{ok:true});}
        const restore=route.match(/^\/api\/recordings\/([^/]+)\/restore$/);
        if(restore&&method==='POST'){const recording=store.restore(restore[1]);results.enqueue(recording.id);return send(res,200,{recording});}
        const output=route.match(/^\/api\/recordings\/([^/]+)\/(result|retry|approve|export|audio)$/);
        if(output){const [,id,action]=output;
          if(action==='result'&&method==='GET')return send(res,200,results.detail(id));
          if(action==='result'&&method==='PATCH')return send(res,200,{result:results.edit(id,await json(req,4*1024**2))});
          if(action==='approve'&&method==='POST')return send(res,200,{result:results.edit(id,await json(req),true)});
          if(action==='retry'&&method==='POST'){results.retry(id);return send(res,200,{ok:true});}
          if(action==='export'&&method==='GET'){const text=results.markdown(id);res.writeHead(200,{'content-type':'text/markdown; charset=utf-8','cache-control':'no-store','content-disposition':'attachment; filename="meeting.md"'});res.end(text);return;}
          if(action==='audio'&&method==='GET'){
            const r=results.recording(id),range=req.headers.range;let start=0,end=r.size-1,status=200;
            if(range){const m=range.match(/^bytes=(\d*)-(\d*)$/);if(!m||!m[1]&&!m[2])throw new ApiError(416,'טווח שמע אינו תקין');
              if(!m[1])start=Math.max(0,r.size-Number(m[2]));else{start=Number(m[1]);if(m[2])end=Math.min(end,Number(m[2]));}
              if(start>=r.size||start>end){res.setHeader('content-range',`bytes */${r.size}`);throw new ApiError(416,'טווח שמע אינו תקין');}status=206;
            }
            const types={m4a:'audio/mp4',mp4:'audio/mp4',mp3:'audio/mpeg',wav:'audio/wav',aac:'audio/aac',ogg:'audio/ogg',opus:'audio/ogg',webm:'audio/webm',flac:'audio/flac'};
            const headers={'content-type':types[r.filename.split('.').pop().toLowerCase()]||'application/octet-stream','content-length':end-start+1,'accept-ranges':'bytes','cache-control':'no-store'};
            if(status===206)headers['content-range']=`bytes ${start}-${end}/${r.size}`;res.writeHead(status,headers);
            const stream=createReadStream(store.file(id,true),{start,end});stream.on('error',()=>res.destroy());stream.pipe(res);return;
          }
        }
        const match=route.match(/^\/api\/uploads\/([^/]+)(?:\/(chunk|complete))?$/);
        if(match){const [,id,action]=match;
          if(!action&&method==='GET')return send(res,200,store.get(id));
          if(!action&&method==='DELETE'){store.cancel(id);return send(res,200,{ok:true});}
          if(action==='chunk'&&method==='PUT'){
            if(req.headers['content-type']!=='application/octet-stream')throw new ApiError(415,'פורמט מקטע אינו תקין');
            const bytes=await body(req,options.chunkBytes);
            return send(res,200,store.append(id,Number(req.headers['upload-offset']),bytes,req.headers['chunk-sha256']));
          }
          if(action==='complete'&&method==='POST'){const recording=store.complete(id);results.enqueue(id);return send(res,200,recording);}
        }
        const download=route.match(/^\/api\/recordings\/([^/]+)\/download$/);
        if(download&&method==='GET'){
          const u=store.get(download[1]);if(u.status!=='ready')throw new ApiError(404,'ההקלטה עדיין לא מוכנה');
          res.writeHead(200,{'content-type':'application/octet-stream','content-length':u.size,'cache-control':'no-store',
            'content-disposition':`attachment; filename="recording.${u.filename.split('.').pop().toLowerCase()}"; filename*=UTF-8''${encodeURIComponent(u.filename)}`});
          const stream=createReadStream(store.file(u.id,true));stream.on('error',()=>res.destroy());stream.pipe(res);return;
        }
        throw new ApiError(404,'הכתובת לא נמצאה');
      }
      const files={'/processing-status.js':['processing-status.js','text/javascript; charset=utf-8'],'/':['index.html','text/html; charset=utf-8'],'/style.css':['style.css','text/css; charset=utf-8'],'/app.js':['app.js','text/javascript; charset=utf-8'],'/theme.js':['theme.js','text/javascript; charset=utf-8'],'/brand/nix-stt.png':['brand/nix-stt.png','image/png'],'/upload-identity.js':['upload-identity.js','text/javascript; charset=utf-8'],'/transcript-turns.js':['transcript-turns.js','text/javascript; charset=utf-8'],'/fonts/Assistant-Variable.ttf':['fonts/Assistant-Variable.ttf','font/ttf'],'/fonts/OFL.txt':['fonts/OFL.txt','text/plain; charset=utf-8']};
      if(method!=='GET'||!files[route])throw new ApiError(404,'הכתובת לא נמצאה');
      const [file,type]=files[route];res.writeHead(200,{'content-type':type,'cache-control':'no-cache'});res.end(readFileSync(path.join(here,'public',file)));
    }catch(e){if(res.headersSent){res.destroy();return;}if(!(e instanceof ApiError))console.error('Request error:',e.message);send(res,e.status||500,{error:e.status?e.message:'אירעה תקלה בשמירה. אפשר לנסות שוב'});}
  });
  server.requestTimeout=120000;server.headersTimeout=15000;
  return {server,close:async()=>{await new Promise(resolve=>server.close(resolve));store.close();}};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const app=await createApp({dataDir:process.env.DATA_DIR||path.join(here,'data'),password:process.env.TEAM_PASSWORD,
    secureCookies:process.env.COOKIE_SECURE!=='false',origin:process.env.APP_ORIGIN||undefined});
  const port=Number(process.env.PORT||8097);app.server.listen(port,process.env.HOST||'127.0.0.1',()=>console.log(`NIX STT listening on port ${port}`));
  const stop=async()=>{await app.close();process.exit(0);};process.on('SIGTERM',stop);process.on('SIGINT',stop);
}

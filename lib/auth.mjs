import { randomBytes, scryptSync, timingSafeEqual, createHmac } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export function authentication(dataDir, password, secure) {
  if (typeof password !== 'string' || password.length < 12) throw new Error('TEAM_PASSWORD must have at least 12 characters');
  const file=path.join(dataDir,'.session-secret');
  let secret;
  try { secret=readFileSync(file); } catch(e) {
    if(e.code!=='ENOENT')throw e;
    secret=randomBytes(32);writeFileSync(file,secret,{mode:0o600,flag:'wx'});
  }
  const salt=randomBytes(16),hash=scryptSync(password,salt,32);
  const sign=text=>createHmac('sha256',secret).update(text).digest('hex');
  const cookie=(value,maxAge)=>`nix_session=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure?'; Secure':''}`;
  return {
    checkPassword:value=>typeof value==='string'&&value.length<=256&&timingSafeEqual(hash,scryptSync(value,salt,32)),
    issue:()=>{const payload=`${Math.floor(Date.now()/1000)+604800}.${randomBytes(16).toString('hex')}`;return cookie(payload+'.'+sign(payload),604800);},
    clear:()=>cookie('',0),
    authorized:req=>{
      const token=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('nix_session='))?.slice(12);
      if(!token)return false;
      const [expires,nonce,sig,...extra]=token.split('.');
      if(extra.length||!/^\d+$/.test(expires)||!/^\w{32}$/.test(nonce||'')||!/^\w{64}$/.test(sig||''))return false;
      return Number(expires)>Date.now()/1000&&timingSafeEqual(Buffer.from(sig),Buffer.from(sign(expires+'.'+nonce)));
    }
  };
}

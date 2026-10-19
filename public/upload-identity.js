export async function fileIdentity(file){
  const edge=64*1024;
  const sample=await new Blob([file.slice(0,edge),file.slice(Math.max(0,file.size-edge))]).arrayBuffer();
  const sampleHash=await crypto.subtle.digest('SHA-256',sample);
  const hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
  const identity=new TextEncoder().encode(JSON.stringify([file.name,file.size,file.lastModified,hex(sampleHash)]));
  return hex(await crypto.subtle.digest('SHA-256',identity));
}

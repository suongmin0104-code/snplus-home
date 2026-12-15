import {requireAdmin,sendJson} from '../../lib/admin-auth.js';
import {backup,live,read,report,restore,setLimit,snapshot,dateKey} from '../../lib/sn-vault.js';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {put} from '@vercel/blob';
import {mapLimited} from '../../lib/portal-records.js';
import yazl from 'yazl';

async function download(res,day){
 const files=day?await snapshot(day):await live();
 const labels=new Map();
 const types={'image/jpeg':'jpg','image/heic':'heic','image/heif':'heif','image/webp':'webp','image/png':'png','image/avif':'avif','application/pdf':'pdf'};
 await mapLimited(files.filter(f=>f.pathname.startsWith('sn-field-v2/logs/')),async f=>{
  const row=await new Response(await read(f.source||f.pathname)).json();
  for(const img of row.photos||[]){
   const name='sn-field-v2/parts/'+(row.kind==='dispatch'?'dispatch':'work')+'/'+row.actor+'/'+img.id;
   labels.set(name,types[img.type]||'bin');
  }
 },10);
 const zip=new yazl.ZipFile(),groups=new Map();
 res.setHeader('Cache-Control','private, no-store');
 res.setHeader('Content-Type','application/zip');
 res.setHeader('Content-Disposition','attachment; filename="SN-'+(day||dateKey())+'.zip"');
 const done=pipeline(zip.outputStream,res);
 zip.on('error',err=>zip.outputStream.destroy(err));
 for(const f of files){
  const p=f.pathname;
  const part=/^(sn-field-v2\/parts\/[^/]+\/[^/]+\/[^/]+)\/(\d+)$/.exec(p);
  const key=part?part[1]:p;
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push({...f,index:part?Number(part[2]):0});
 }
 const lookup=[];
 for(const [path,parts] of groups){
  parts.sort((a,b)=>a.index-b.index);
  const joined=path.startsWith('sn-field-v2/parts/');
  const size=parts.reduce((s,f)=>s+f.size,0);
  const ext=joined?labels.get(path)||'bin':path.slice(path.lastIndexOf('.')+1);
  const filename=joined?path+'.'+ext:path;
  lookup.push([filename,size]);
  zip.addReadStreamLazy(filename,{compress:ext==='json',size},cb=>{
   const stream=Readable.from((async function*(){
    for(const f of parts){
     if(res.destroyed)throw Error('download cancelled');
     yield* await read(f.source||f.pathname);
    }
   })());
   stream.on('error',err=>zip.outputStream.destroy(err));
   cb(null,stream);
  });
 }
 zip.addBuffer(Buffer.from(JSON.stringify({files:lookup},null,2)),'SN-index.json');
 zip.end();
 await done;
}
export default async function handler(req,res){
 const q=req.query||{},method=req.method;
 const reply=(status,data)=>sendJson(res,status,data);
 try{
  if(method==='GET'&&req.headers['user-agent']==='vercel-cron/1.0'){
   const secret=process.env.CRON_SECRET;
   if(secret?req.headers.authorization!=='Bearer '+secret:
     new Date().getUTCHours()!==18)return reply(403,{ok:false});
   // Only a fixed daily run. No user input, records or export data on this route.
   const lock='sn-vault/v1/bin/runs/'+dateKey();
   try{await put(lock,'1',{access:'private',allowOverwrite:false,addRandomSuffix:false})}
   catch(e){if(!/exists|already/i.test(e.message))throw e;return reply(200,{ok:true})}
   await backup();return reply(200,{ok:true});
  }
  const auth=await requireAdmin(req,res);
  if(!auth)return;
  const owner=auth.user.role==='owner';
  if(!owner&&!auth.user.canCreateStaff)return reply(403,{ok:false});
  if(method==='GET'&&!q.action)return reply(200,await report(owner,q.details==='1'));
  if(!owner)return reply(403,{ok:false});
  if(method==='GET'&&q.action==='zip')return await download(res,q.day);
  if(method!=='POST'||req.headers['x-sn-vault']!=='1')return reply(403,{ok:false});
  if(q.action==='restore')await restore(q.id);
  else if(q.action==='limit')await setLimit(Number(q.limit));
  else if(q.action==='backup')await backup();
  else return reply(400,{ok:false});
  return reply(200,{ok:true});
 }catch(e){
  console.error('SN_STORAGE',e.name);
  if(res.headersSent)return res.destroy();
  return reply(500,{ok:false,message:e.message==='conflict'?'같은 위치에 새 자료가 있어 복구를 중단했습니다.':'저장소 작업을 마치지 못했습니다. 상태를 다시 확인하세요.'});
 }
}

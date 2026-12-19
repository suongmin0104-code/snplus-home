import {copy,del,get,head,list,put,BlobNotFoundError} from '@vercel/blob';
import {createHash,randomUUID} from 'node:crypto';
import {mapLimited} from './portal-records.js';
import {indexWorklogs, ENTRY_ROOT} from './worklog-links.js';
import {assignmentPath,readAssignments} from './receipt-assignments.js';

const root='sn-vault/v1/', bin=root+'bin/', objects=root+'objects/', days=root+'days/';
const privateRead={access:'private',useCache:false};
const create={access:'private',addRandomSuffix:false,allowOverwrite:false};
const dayMs=86400000;
export const dateKey=()=>new Date(Date.now()+9*3600000).toISOString().slice(0,10);
const allowed=['admin-worklog/','admin-receipts/v1/','admin-receipt-values/v1/','admin-receipt-usage/v1/','sn-field-v2/','admin-operations/snplus/','admin-tax/snplus/','admin-templates/','contact-inquiries/'];
const business=p=>allowed.some(k=>p.startsWith(k))&&!p.includes('..')&&!p.includes('\\');
const json=(path,data,overwrite=false)=>put(path,JSON.stringify(data),{...create,allowOverwrite:overwrite,contentType:'application/json'});
export async function read(path){
 const file=await get(path,privateRead);
 if(!file?.stream)throw Error('자료를 읽을 수 없습니다.');
 return file.stream;
}
async function info(path){
 try{return await head(path)}catch(e){if(e instanceof BlobNotFoundError||e.name==='BlobNotFoundError')return null;throw e}
}
const parse=async p=>new Response(await read(p)).json();
async function all(prefix=''){
 let cursor;const files=[];
 do{
  const batch=await list({prefix,cursor,limit:1000});
  files.push(...batch.blobs);
  cursor=batch.hasMore?batch.cursor:undefined;
 }while(cursor);
 return files;
}
export const live=async()=> (await all()).filter(f=>business(f.pathname));
const expired=ms=>Date.now()-ms>=30*dayMs;
const label=async p=>{
 if(!p.endsWith('.json'))return p.split('/').pop();
 const r=await parse(p);
 return [r.date||r.dueDate,r.title||r.name||r.clientName||r.memo||r.category||r.id].filter(Boolean).join(' · ').slice(0,100);
};

// Finish the recovery copy before removing anything. Never delete a newer revision.
export async function recycle(paths,expectedEtag){
 const unique=[...new Set([paths].flat())];
 if(unique.some(p=>!business(p)))throw Error('잘못된 경로');
 const id=randomUUID(),prefix=bin+id+'/';
 const rows=(await mapLimited(unique,async p=>{
  const h=await info(p);
  if(expectedEtag&&h?.etag!==expectedEtag)throw Error("CALENDAR_CONFLICT");
  if(!h)return null;
  if(!h.etag)throw Error('파일 버전 확인 실패');
  return {path:p,etag:h.etag,size:h.size,type:h.contentType};
 },6)).filter(Boolean);
 if(!rows.length)return;
 const title=await label(rows[0].path);
 await mapLimited(rows,r=>copy(r.path,prefix+r.path,{...create,contentType:r.type}),6);
 await json(prefix+'meta.json',{id,time:Date.now(),title,rows});
 for(const r of rows)await del(r.path,{ifMatch:r.etag});
}
export async function restore(id){
 if(!/^[a-f0-9-]{36}$/.test(id))throw Error('invalid');
 const prefix=bin+id+'/',meta=prefix+'meta.json',item=await parse(meta);
 if(item.id!==id||expired(item.time))throw Error('expired');
 for(const r of item.rows){
  if(!business(r.path))throw Error('invalid');
  const existing=await info(r.path);
  if(existing&&existing.etag!==r.etag)throw Error('conflict');
 }
 for(const r of item.rows.slice().reverse()){
  if(!await info(r.path))await copy(prefix+r.path,r.path,{...create,contentType:r.type});
 }
 await del(meta);
 await del(item.rows.map(r=>prefix+r.path));
}
const digest=f=>createHash('sha256').update(JSON.stringify([f.pathname,f.etag,f.size,f.uploadedAt])).digest('hex');
async function cleanup(files){
 const keep=new Set(),remove=[];
 const manifests=files.filter(f=>f.pathname.startsWith(days));
 for(const f of manifests){
  if(expired(+new Date(f.uploadedAt)))remove.push(f.pathname);
  else for(const r of (await parse(f.pathname)).rows)keep.add(r.object);
 }
 for(const f of files){
  if(!expired(+new Date(f.uploadedAt)))continue;
  if(f.pathname.startsWith(bin)||f.pathname.startsWith(objects)&&!keep.has(f.pathname))remove.push(f.pathname);
 }
 for(let i=0;i<remove.length;i+=100)await del(remove.slice(i,i+100));
}
export async function backup(){
 const day=dateKey(),marker=days+day+'.json';
 if((await all(marker)).some(f=>f.pathname===marker))return;
 const files=await all(),existing=new Map(files.map(f=>[f.pathname,f]));
 const rows=await mapLimited(files.filter(f=>business(f.pathname)),async f=>{
  const object=objects+digest(f);
  if(!existing.has(object)){
   await copy(f.pathname,object,create);
   if(f.etag&&(await info(f.pathname))?.etag!==f.etag)throw Error('자료가 변경되었습니다. 다시 시도하세요.');
  }else if(existing.get(object).size!==f.size)throw Error('사본 용량 불일치');
  return {path:f.pathname,size:f.size,object};
 },6);
 await json(marker,{day,rows});
 await cleanup(await all());
}
export async function snapshot(day){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day))throw Error('invalid');
 return (await parse(days+day+'.json')).rows.map(r=>({pathname:r.path,size:r.size,source:r.object}));
}
export async function setLimit(limit){
 if(!Number.isFinite(limit)||limit<0.01||limit>100000)throw Error('invalid');
 await json(root+'limit.json',{limit},true);
}
export async function report(owner,details){
 const files=await all(),groups=new Map(),sites=new Map();
 const links=indexWorklogs(files);
 const assigned=new Map();
 if(details&&files.some(f=>f.pathname===assignmentPath)){
  for(const item of (await readAssignments()).items)assigned.set("admin-receipts/v1/"+item.key,item.entry);
 }
 const limit=files.some(f=>f.pathname===root+'limit.json')?(await parse(root+'limit.json')).limit:5;
 let total=0,archive=0,work=0;
 const snapshots=[],trash=[],logs=[];
 function add(id,size){
  id=links.canonical(id);
  if(!groups.has(id))groups.set(id,{id,bytes:0,count:0});
  const g=groups.get(id);g.bytes+=size;g.count++;
 }
 for(const f of files){
  const p=f.pathname;total+=f.size;
  if(p.startsWith(root))archive+=f.size;
  if(business(p))work+=f.size;
  if(p.startsWith(days))snapshots.push(p.slice(days.length,-5));
  if(!details)continue;
  if(owner&&p.startsWith(bin)&&p.endsWith('/meta.json')&&p.split('/').length===5)trash.push(p);
  if(p.startsWith('admin-receipts/v1/'))add(assigned.get(p)||p.split('/')[3],f.size);
  if(p.startsWith('contact-inquiries/photos/'))add('contact',f.size);
  if(p.startsWith('admin-worklog/photos/'))add(p.split('/')[2],f.size);
  if(/^sn-field-v2\/logs\/(daily|dispatch|order)\//.test(p)||(p.startsWith(ENTRY_ROOT)&&links.activeId(p)))logs.push(p);
  if(p.startsWith('admin-operations/snplus/inventory-photos/'))add('stock',f.size);
 }
 await mapLimited(logs,async p=>{
  const r=await parse(p);
  if(p.startsWith('admin-worklog/')){sites.set(r.id,[r.title,r.date].join(' · '));return}
  for(const photo of r.photos||[])if(photo.type.startsWith('image/'))add(r.entry||(r.kind==='dispatch'?'dispatch':'order'),photo.size);
 },12);
 const names={contact:'홈페이지 문의',outing:'외근·기타',factory:'공장 카드',stock:'재고',dispatch:'출고',order:'발주·입고'};
 const photos=[...groups.values()].map(g=>({...g,name:sites.get(g.id)||names[g.id]||g.id})).sort((a,b)=>b.bytes-a.bytes);
 const removed=(await mapLimited(trash,parse,6)).filter(x=>!expired(x.time)).map(x=>({id:x.id,title:x.title,time:x.time,until:x.time+30*dayMs}));
 return {total,archive,work,limit,estimate:total/1e9*0.023,photos,removed,snapshots:snapshots.sort().reverse(),owner};
}

import {listedRecord, mapLimited} from "./portal-records.js";
import {heicPreview} from "./heic-preview.js";
import {get,put,list} from "@vercel/blob";
import {createHash,randomUUID,createHmac} from "node:crypto";
import {Readable} from "node:stream";
import {sendJson,readJsonBody} from "./admin-auth.js";
import {readWorklog,isWorklogId} from "./worklog-store.js";
import {readAssignments} from "./receipt-assignments.js";

const base="sn-field-v2/", chunk=3*1024*1024;
const uuid=s=>typeof s==="string"&&/^[a-f0-9-]{36}$/.test(s);
const date=s=>typeof s==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const str=(v,n=128)=>String(v||"").trim().slice(0,n);
const opts={access:"private",useCache:false};
const save=(path,data,type="application/json")=>put(base+path,data,{access:"private",addRandomSuffix:false,allowOverwrite:false,contentType:type});
async function read(path){
 const obj=await get(base+path,opts);
 if(!obj?.stream)return null;
 return await new Response(obj.stream).json();
}
async function rows(prefix){
 const paths=[];let cursor;
 do{
   const p=await list({prefix:base+prefix,cursor,limit:1000});
   paths.push(...p.blobs);
   cursor=p.hasMore?p.cursor:undefined;
 }while(cursor);
 const items=await mapLimited(paths,b=>listedRecord(b,()=>read(b.pathname.slice(base.length))));
 return items.filter(Boolean).sort((a,b)=>b.time.localeCompare(a.time));
}
function checkFile(b,type){
 const sig=b.subarray(0,12).toString("hex");
 if(type==="image/jpeg")return sig.startsWith("ffd8ff");
 if(type==="image/png")return sig.startsWith("89504e470d0a1a0a");
 if(type==="image/webp")return sig.startsWith("52494646")&&sig.endsWith("57454250");
 if(type==="application/pdf")return sig.startsWith("255044462d");
 return ["image/heic","image/heif","image/avif"].includes(type)&&b.toString("ascii",4,8)==="ftyp";
}
async function binary(req){
 if(Buffer.isBuffer(req.body))return req.body;
 if(req.body instanceof Uint8Array||req.body instanceof ArrayBuffer)return Buffer.from(req.body);
 if(typeof req.body==="string")return Buffer.from(req.body,"binary");
 const parts=[];let size=0;
 for await(const buf of req){size+=buf.length;if(size>chunk)throw Error("size");parts.push(buf)}
 return Buffer.concat(parts);
}
export async function fieldRecords(req,res,auth){
 const q=req.query, area=q.field, files=area==="dispatch"?"dispatch":"work";
 const user=auth.user, lead=user.role==="owner"||user.status==="active";
 const actor=createHash("sha256").update("sn-person/"+user.id).digest("hex").slice(0,24);
 const name=str(user.name,40)||"직원";
 const sign=value=>createHmac("sha256",auth.config.sessionSecret).update(JSON.stringify(value)).digest("hex");
 const fail=(message,status=400)=>sendJson(res,status,{ok:false,message});
 const ok=data=>sendJson(res,200,{ok:true,...data});
 if(!["daily","dispatch","order","leave"].includes(area))return fail("업무를 선택하세요.");
 const entry=area==="daily"?String(q.entry||""):"";
 if(area==="daily"&&!isWorklogId(entry))return fail("일정을 확인하세요.");
 const root="logs/"+area+"/"+(entry?entry+"/":"");
 const key=id=>root+id+".json";
 const path=(owner,id,i)=>"parts/"+files+"/"+owner+"/"+id+"/"+i;
 if(req.method==="GET"&&q.file){
   if(area==="leave"||!uuid(q.record)||!uuid(q.file))return fail("파일 오류");
   const record=await read(key(q.record));
   const f=record?.photos?.find(v=>v.id===q.file);
   if(!f)return fail("파일이 없습니다.",404);
   res.statusCode=200;
   res.setHeader("Cache-Control","private, no-store");
   if(!q.download && q.preview==="1" && /^image\/hei[cf]$/i.test(f.type)){
     const chunks=[];
     for await(const part of parts())chunks.push(part);
     const buffer=Buffer.concat(chunks);
     if(buffer.length!==f.size)return fail("원본을 불러오지 못했습니다.",502);
     const image=await heicPreview(buffer);
       res.setHeader("Content-Type","image/jpeg");
       res.setHeader("Content-Length",String(image.length));
       res.setHeader("Content-Disposition","inline");

       return res.end(image);

   }
   res.setHeader("Content-Type",f.type);
   res.setHeader("Content-Length",String(f.size));
   res.setHeader("Content-Disposition",(q.download||f.type==="application/pdf"?"attachment":"inline")+"; filename*=UTF-8''"+encodeURIComponent(f.name).replaceAll("'","%27"));
   res.setHeader("X-Content-Type-Options","nosniff");
   async function* parts(){
     // Overlap one private read with streaming, keeping the original order.
     const fetchPart=async i=>{
       try{return await get(base+path(record.actor,f.id,i),opts)}
       catch(error){return {error}}
     };
     let next=fetchPart(0);
     try{
       for(let i=0;i<f.count;i++){
         const file=await next;
         next=null;
         if(file?.error)throw file.error;
         if(!file?.stream)throw Error("missing file");
         if(i+1<f.count)next=fetchPart(i+1);
         yield* file.stream;
       }
     }finally{
       if(next)await (await next)?.stream?.cancel().catch(()=>{});
     }
   }
   return Readable.from(parts()).on("error",()=>res.destroy()).pipe(res);
 }
 if(req.method==="GET"){
   let records=await rows(root);
   if(area==="leave"&&!lead)records=records.filter(x=>x.actor===actor||x.forActor===actor);
   const sharedLeaveTypes=["월차","연차","오전 반차","오후 반차","회사 휴가","지각","조퇴"];
   if(area==="leave"&&user.role!=="owner")records=records.map(r=>r.actor!==actor&&r.kind==="leave"?{...r,reason:sharedLeaveTypes.includes(r.reason)?r.reason:"휴무",text:""}:r);
   return ok({records,lead,actor,name});
 }
 if(req.method!=="POST")return fail("허용되지 않는 요청",405);
 if(q.part!==undefined){
   const id=q.id,i=Number(q.part),type=String(req.headers["x-image-type"]||"");
   if(area==="leave"||!uuid(id)||!Number.isInteger(i)||i<0||i>=10||type==="application/pdf"&&area!=="order")return fail("파일 정보를 확인하세요.");
   const b=await binary(req);
   if(!b.length||b.length>chunk||(!i&&!checkFile(b,type)))return fail("지원하는 사진 또는 PDF를 선택하세요.");
   await save(path(actor,id,i),b,"application/octet-stream");
   return ok({size:b.length,proof:sign([area,actor,id,i,type,b.length])});
 }
 const body=await readJsonBody(req);
 const {day,kind}=body;
 if(!date(day))return fail("날짜를 확인하세요.");
 const item={id:randomUUID(),kind,day,entry,actor,name,time:new Date().toISOString(),text:str(body.text,2000),photos:[]};
 if(!Array.isArray(body.photos)||body.photos.length>50)return fail("한 번에 50장까지 등록할 수 있습니다.");
 for(const f of body.photos){
   if(!uuid(f.id)||!Array.isArray(f.parts)||!f.parts.length||f.parts.length>10||f.parts.some((p,i)=>p.proof!==sign([area,actor,f.id,i,f.type,p.size])))return fail("파일을 다시 선택하세요.");
   item.photos.push({id:f.id,name:str(f.name,100).replace(/[\r\n\\/]/g,"_"),type:f.type,count:f.parts.length,size:f.parts.reduce((n,p)=>n+p.size,0)});
 }
 if(area==="daily"){
   const event=await readWorklog(entry);
   if(!event||event.excludedDates?.includes(day)||day<event.date||day>(event.endDate||event.date))return fail("일정 기간을 확인하세요.");
   if(kind==="crew"){
     if(!lead)return fail("부서장 확인이 필요합니다.",403);
     item.people=str(body.people,1500);
   }else if(!["work","chat"].includes(kind)||(!item.text&&!item.photos.length))return fail("작업 내용이나 사진을 등록하세요.");
 }else if(area==="dispatch"){
   if(kind!=="dispatch"||!item.photos.length)return fail("출고 사진을 추가하세요.");
   item.drawing=str(body.drawing);
 }else if(area==="order"){
   if(kind==="inbound"&&!body.parent){
     item.vendor=str(body.vendor);
     if(!item.text&&!item.photos.length)return fail("거래명세서 또는 제품 사진을 선택하세요.");
   }else if(kind==="order"){
     item.vendor=str(body.vendor);item.entry=isWorklogId(body.entry)?body.entry:"";
     if(!item.vendor||!item.text)return fail("거래처와 발주 품목을 입력하세요.");
   }else{
     const order=uuid(body.parent)&&await read(key(body.parent));
     if(!order||order.kind!=="order"||!["reply","received"].includes(kind))return fail("발주를 선택하세요.");
     item.parent=order.id;item.entry=order.entry;item.vendor=order.vendor;
   }
 }else{
   if(kind==="leave"){
     if(!date(body.end)||body.end<day)return fail("종료일을 확인하세요.");
     item.end=body.end;item.reason=str(body.reason,40);
     if(item.reason.endsWith("반차")&&item.end!==day)return fail("반차는 하루씩 등록하세요.");
   }else{
     const target=lead&&uuid(body.parent)&&await read(key(body.parent));
     if(!target||target.kind!=="leave"||kind!=="review")return fail("부서장 확인이 필요합니다.",403);
     item.parent=target.id;item.forActor=target.actor;
   }
 }
 if(area==="daily")item.id=String(item.photos.length).padStart(2,"0")+item.id.slice(2);
 await save(key(item.id),JSON.stringify(item));
 return ok({item});
}

export async function dailyCounts(){
 const byId=new Map();
 const prefix=base+"logs/daily/";
 let cursor;
 do{
   const p=await list({prefix,cursor,limit:1000});
   for(const x of p.blobs){
     const [entry,file]=x.pathname.slice(prefix.length).split("/");
     if(!file)continue;
     const e=byId.get(entry)||{};byId.set(entry,e);
     e.dailyCount=(e.dailyCount||0)+1;
     e.dailyPhotos=(e.dailyPhotos||0)+(Number(file.slice(0,2))||0);
   }
   cursor=p.hasMore?p.cursor:undefined;
 }while(cursor);
 return byId;
}
export async function dailyIndex(entries,counts){
 const byId=counts||await dailyCounts();
 for(const e of entries)Object.assign(e,byId.get(e.id));
}
export async function hasLogs(id){
 if(!isWorklogId(id))return true;
 if((await list({prefix:base+"logs/daily/"+id+"/",limit:1})).blobs.length)return true;
 if((await readAssignments()).items.some(item=>item.entry===id))return true;
 let cursor;
 do{
   const page=await list({prefix:"admin-receipts/v1/",cursor,limit:1000});
   if(page.blobs.some(b=>b.pathname.split("/")[3]===id))return true;
   cursor=page.hasMore?page.cursor:undefined;
 }while(cursor);
 return false;
}

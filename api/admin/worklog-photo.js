import {recycle} from "../../lib/sn-vault.js";
import { worklogLinks } from "../../lib/worklog-links.js";
import { fillUsage, normalizeUsage, saveUsage } from "../../lib/receipt-usage.js";
import { assignmentPath, readAssignments, indexAssignments } from "../../lib/receipt-assignments.js";
import {listedRecord, mapLimited} from "../../lib/portal-records.js";
import {heicPreview} from "../../lib/heic-preview.js";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { Readable } from "node:stream";

import { del, get, put, list } from "@vercel/blob";

import { readJsonBody, requireAdmin, sendJson } from "../../lib/admin-auth.js";
import { listWorklogs, readWorklog, isWorklogId, isWorklogPhotoPath, WORKLOG_PHOTO_PREFIX } from "../../lib/worklog-store.js";

const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
const CONTENT_TYPES = Object.freeze({
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp"
});

async function readBinaryBody(req,limit=MAX_PHOTO_BYTES) {
  const announcedLength = Number(req.headers?.["content-length"] ?? 0);
  if (announcedLength > limit) {
    throw new Error("PHOTO_TOO_LARGE");
  }

  let parsedBody = null;
  if (Buffer.isBuffer(req.body)) parsedBody = req.body;
  else if (req.body instanceof Uint8Array) parsedBody = Buffer.from(req.body);
  else if (req.body instanceof ArrayBuffer) parsedBody = Buffer.from(req.body);
  else if (typeof req.body === "string") parsedBody = Buffer.from(req.body, "binary");
  if (parsedBody) {
    if (parsedBody.length > limit) throw new Error("PHOTO_TOO_LARGE");
    return parsedBody;
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > limit) throw new Error("PHOTO_TOO_LARGE");
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}

function matchesImageSignature(buffer, contentType) {
  if (contentType === "image/jpeg") {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (contentType === "image/png") {
    return buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  }
  if (contentType === "image/webp") {
    return buffer.length >= 12 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP";
  }
  return false;
}

function safeFileName(value) {
  let decoded = String(value ?? "현장사진");
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // Keep the original header value when it is not URI encoded.
  }
  return decoded.replace(/[\r\n"\\/]/g, "").trim().slice(0, 120) || "현장사진";
}

const receiptTypes={jpg:"image/jpeg",png:"image/png",webp:"image/webp",heic:"image/heic",heif:"image/heif",avif:"image/avif"};
const receiptRoot = "admin-receipts/v1/";
function usageError(operation,error) {
  const stage=error?.stage || "READ";
  // Do not log the storage URL, receipt key, author or the submitted text.
  console.warn("RECEIPT_USAGE_FAILED",operation,stage,error?.cause?.constructor?.name || error?.constructor?.name);
  if(stage==="VERIFY")return "저장 결과를 확인하지 못했습니다. 사진을 다시 올리지 말고 사용내역 저장을 한 번 더 눌러 주세요.";
  if(stage==="BUSY")return "같은 날짜의 영수증이 여러 건 변경됐습니다. 사용내역 저장을 다시 눌러 주세요.";
  if(stage==="READ")return "기존 사용내역을 불러오지 못했습니다. 입력한 내용을 유지하고 있으니 잠시 후 다시 저장해 주세요.";
  return "사용내역을 저장하지 못했습니다. 입력한 내용을 유지하고 있으니 잠시 후 다시 저장해 주세요.";
}
const receiptPattern = /^(\d{4}-\d{2}-\d{2})\/(factory|outing|[A-Za-z0-9_-]{8,80})\/([a-f0-9]{64})\/([A-Za-z0-9_-]{1,200})\.(\d{1,10})\.([a-f0-9-]{36})\.(jpg|heic|heif|png|webp|avif)$/;
async function receipts(req,res,auth) {
  const {user,config}=auth;
  const actor=createHmac("sha256",config.sessionSecret).update(String(user.id)).digest("hex");
  const canRead=m=>Boolean(m && user.status==="active");
  const fail=(message,status=400)=>sendJson(res,status,{ok:false,message});
  const q=req.query;
  const day=String(q.day||"");
  const entry=String(q.entryId||"");
  const standalone=entry==="factory"||entry==="outing";
  res.setHeader("Cache-Control","private, no-store");
  const canFill=m=>canRead(m)&&(m[3]===actor||user.role==="owner"||user.canCreateStaff===true);
  const amountRoot="admin-receipt-values/v1/";
  async function fillAmounts(rows,prefix){
    const wanted=new Map(rows.filter(r=>!r.amount).map(r=>[amountRoot+r.key+".json",r]));
    if(!wanted.size)return;
    let cursor;
    do{
      const page=await list({prefix:amountRoot+prefix,cursor,limit:1000});
      const hits=page.blobs.filter(b=>wanted.has(b.pathname));
      await mapLimited(hits,async b=>{
        const value=await listedRecord(b,async()=>{
          const data=await get(b.pathname,{access:"private"});
          if(!data?.stream)throw Error("RECEIPT_AMOUNT_UNAVAILABLE");
          return new Response(data.stream).json();
        });
        wanted.get(b.pathname).amount=value.amount;
      });
      cursor=page.hasMore?page.cursor:undefined;
    }while(cursor);
  }
  // Short-lived admin action. Match only the reviewed receipt and schedule IDs.
  if(q.adjust==="1"){
    if((user.role!=="owner"&&!user.canCreateStaff)||user.status!=="active"||req.headers["x-sn-adjust"]!=="reviewed")
      return fail("계정 관리자만 정리할 수 있습니다.",403);
    if(!["GET","POST"].includes(req.method))return fail("요청 방식을 확인하세요.",405);
    const ledger=await readAssignments();
    if(ledger.groups.length||ledger.items.length)return sendJson(res,200,{ok:true,done:true});
    const hash=x=>createHash("sha256").update(x).digest("hex");
    const approved=["1dad390688413246ecd91c052ae3828dbf62d0fdf7132256672d4fb2d82d7380","1760092771b42d42379432ab08de229b0cc590078c8ae0f3e9c06315cbf8432d","86d97d7076278a16f34697815fbf28148ea41af0fe45bb924f4dbd394c773379","c8cede45d125aee42374fb062ba200bb84200ed5e80944c842bb7111901969b0","1262ff27b7a341d46cfe7aa5938c980b8b5a15b6a9a65ca2237a22386dae80b2","466622b9018d4e2ddde53b29632b8b66ca993b416badbdd1d9a886e1948e35ef"];
    const conflict=()=>fail("검토한 영수증이나 일정이 변경됐습니다. 다시 확인하세요.",409);
    const works=await listWorklogs();
    const [dest,first,second]=approved.slice(0,3).map(h=>works.find(w=>hash(w.id)===h));
    if(!dest||!first||!second)return conflict();
    const selected=[],parts=[[],[]];
    let cursor;
    do{
      const response=await list({prefix:receiptRoot,limit:1000,cursor});
      for(const blob of response.blobs){
        const key=blob.pathname.slice(receiptRoot.length),m=receiptPattern.exec(key);
        if(!m)continue;
        const row={key,date:m[1],id:m[6],amount:Number(m[5])};
        if(m[2]==="outing"){
          const i=approved.indexOf(hash(m[6]))-3;
          if(i>=0){
            if(selected[i])return conflict();
            selected[i]=row;
          }
        }
        if(m[2]===first.id)parts[0].push(row);
        if(m[2]===second.id)parts[1].push(row);
      }
      cursor=response.hasMore?response.cursor:undefined;
    }while(cursor);
    if(!selected[0]||!selected[1]||!selected[2]||!parts[0].length||!parts[1].length)return conflict();
    const date=selected[0].date;
    if(selected.some(row=>row.date!==date)||dest.date>date||(dest.endDate||dest.date)<date||dest.excludedDates?.includes(date))return conflict();
    await fillAmounts([...selected,...parts.flat()],"");
    const sums=parts.map(rows=>[rows.length,rows.reduce((n,r)=>n+r.amount,0)]);
    const amounts=selected.map(r=>r.amount);
    const ids=[dest.id,first.id,second.id,...selected.map(r=>r.id)];
    const version=hash(JSON.stringify([ids,date,amounts,sums,dest.title,first.title,second.title]));
    if(req.method==="GET")return sendJson(res,200,{ok:true,date,version,amounts,destination:dest.title,
      sites:[first.title,second.title].map((title,i)=>({title,count:sums[i][0],sum:sums[i][1]}))});
    if(!/^application\/json\b/i.test(req.headers["content-type"]||""))return fail("입력 형식을 확인하세요.");
    const input=await readJsonBody(req);
    if(input.version!==version||
        hash(JSON.stringify([ids,date,amounts,sums,input.title,input.amount]))!=="9b221e67eb68b1bfb5630f587cc2c1db8a55b0dfe23880ab990c519f553306f1")return conflict();
    const data={version:1,createdAt:new Date().toISOString(),actor,
      items:selected.map(({key,amount},i)=>({key,entry:dest.id,previousAmount:amount,...(i===0?{amount:input.amount}:{})})),
      groups:[{members:[first.id,second.id],title:input.title}]};
    try {
      await put(assignmentPath,JSON.stringify(data),{access:"private",contentType:"application/json",addRandomSuffix:false,allowOverwrite:false});
    } catch {
      // A lost response must not issue a second write. Verify the private record below.
    }
    const saved=await readAssignments();
    if(JSON.stringify(saved.items)!==JSON.stringify(data.items)||JSON.stringify(saved.groups)!==JSON.stringify(data.groups))
      return fail("저장 결과를 확인하지 못했습니다.",503);
    return sendJson(res,200,{ok:true,done:true});
  }
  if(req.method==="POST"&&q.key){
    const key=String(q.key),m=receiptPattern.exec(key);
    if(!canFill(m))return fail("등록자 또는 계정 관리자만 입력할 수 있습니다.",403);
    const receiptExists=async()=> (await list({prefix:receiptRoot+key,limit:2})).blobs.some(b=>b.pathname===receiptRoot+key);
    if(q.usage==="1"){
      if(!/^application\/json\b/i.test(req.headers["content-type"]||""))return fail("입력 형식을 확인하세요.");
      const data=await readJsonBody(req);
      const usage=normalizeUsage(data);
      if(!usage||typeof data.usageRevision!=="string")return fail("사용내역은 40자, 메모는 160자 이내로 입력해 주세요.");
      if(!await receiptExists())return fail("영수증을 찾을 수 없습니다.",404);
      try{
        const result=await saveUsage(key,usage,data.usageRevision,actor);
        if(!result)return fail("다른 사용자가 먼저 수정했습니다. 영수증 목록을 다시 열어 확인하세요.",409);
        return sendJson(res,200,{ok:true,...result});
      }catch(error){return fail(usageError("edit",error),503)}
    }
    const raw=String(req.headers["x-amount"]||"");
    if(!/^[1-9]\d{0,9}$/.test(raw))return fail("1원 이상 입력하세요.");
    const path=amountRoot+key+".json";
    const conflict=()=>fail("이미 금액이 입력되었습니다. 내역을 다시 열어주세요.",409);
    if(Number(m[5]))return conflict();
    if(!await receiptExists())return fail("영수증을 찾을 수 없습니다.",404);
    const exists=async()=> (await list({prefix:path,limit:1})).blobs.some(b=>b.pathname===path);
    if(await exists())return conflict();
    try{
      await put(path,JSON.stringify({amount:Number(raw),actor,time:new Date().toISOString()}),{access:"private",allowOverwrite:false,addRandomSuffix:false,contentType:"application/json"});
    }catch(error){if(await exists())return conflict();throw error}
    return sendJson(res,200,{ok:true,amount:Number(raw)});
  }
  if(req.method==="GET" && q.key){
    const key=String(q.key);
    if(!canRead(receiptPattern.exec(key)))return fail("영수증을 찾을 수 없습니다.",404);
    const file=await get(receiptRoot+key,{access:"private"});
    if(!file?.stream)return fail("영수증을 찾을 수 없습니다.",404);
    const ext=key.split(".").pop();
    if(q.download==="1")res.setHeader("Content-Disposition","attachment; filename=receipt."+ext);
    else if(ext==="heic"||ext==="heif"){
      const bytes=Buffer.from(await new Response(file.stream).arrayBuffer());
      res.setHeader("Content-Type","image/jpeg");
      return res.end(await heicPreview(bytes));
    }
    res.setHeader("Content-Type",receiptTypes[ext]);
    res.setHeader("X-Content-Type-Options","nosniff");
    return Readable.fromWeb(file.stream).pipe(res);
  }
  if(req.method==="GET"){
    const [links,ledger]=await Promise.all([worklogLinks(),readAssignments()]);
    const assigned=indexAssignments(ledger,links.canonical);
    const parseReceipt=key=>{
      const m=receiptPattern.exec(key);
      if(m){
        const edit=assigned.edits.get(key);
        m[2]=edit?.entry??links.canonical(m[2]);
        if(edit?.amount!==undefined)m[5]=String(edit.amount);
      }
      return m;
    };
    const siteId=links.canonical(entry);
    const expenseId=assigned.expenseId(siteId);
    if(q.dashboard==="1"){
      const rows=[];
      let cursor;
      do{
        const page=await list({prefix:receiptRoot,cursor,limit:1000});
        for(const file of page.blobs){
          const key=file.pathname.slice(receiptRoot.length),m=parseReceipt(key);
          if(canRead(m))rows.push({key,month:m[1].slice(0,7),entry:assigned.expenseId(m[2]),amount:Number(m[5])});
        }
        cursor=page.hasMore?page.cursor:undefined;
      }while(cursor);
      const ids=new Set(rows.map(r=>r.entry).filter(id=>id!=="factory"&&id!=="outing"));
      const [titles]=await Promise.all([ids.size?listWorklogs(ids):[],fillAmounts(rows,"")]);
      const workById=new Map(titles.map(t=>[t.id,t]));
      const groups=new Map();
      for(const r of rows){
        if(!groups.has(r.entry))groups.set(r.entry,{id:r.entry,months:{}});
        const months=groups.get(r.entry).months;
        const bucket=months[r.month]??={sum:0,missing:0};
        bucket.sum+=r.amount;
        if(!r.amount)bucket.missing++;
      }
      const sites=[...groups.values()];
      for(const site of sites){
        if(site.id==="factory"||site.id==="outing")continue;
        const work=workById.get(site.id);
        const group=assigned.labels.get(site.id);
        site.title=group?.title||work?.title||"기존 현장 "+site.id.slice(-6);
        site.detail=[work?.directClient,group?group.count+"개 일정 합산":work?.date].filter(Boolean).join(" · ");
      }
      return sendJson(res,200,{ok:true,sites});
    }
    if(q.summary==="1"){
      if(!standalone&&!isWorklogId(entry))return fail("현장을 확인하세요.");
      let cursor,total=0,count=0,missing=0;const blanks=[];
      do{
        const page=await list({prefix:receiptRoot,cursor,limit:1000});
        for(const file of page.blobs){
          const m=parseReceipt(file.pathname.slice(receiptRoot.length));
          if(!canRead(m)||assigned.expenseId(m[2])!==expenseId)continue;
          count++;total+=Number(m[5]);if(!Number(m[5]))blanks.push({key:file.pathname.slice(receiptRoot.length),amount:0});
        }
        cursor=page.hasMore?page.cursor:undefined;
      }while(cursor);
      await fillAmounts(blanks,"");
      for(const row of blanks){total+=row.amount;if(!row.amount)missing++}
      return sendJson(res,200,{ok:true,total,count,missing,groupTitle:assigned.labels.get(expenseId)?.title});
    }
    if(q.countMonth!==undefined){
      const month=String(q.countMonth);
      if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))return fail("월을 확인하세요.");
      const days=Object.create(null);
      let cursor;
      do{
        const page=await list({prefix:receiptRoot+month+"-",cursor,limit:1000});
        for(const file of page.blobs){
          const m=parseReceipt(file.pathname.slice(receiptRoot.length));
          if(!canRead(m)||!m[1].startsWith(month+"-"))continue;
          const counts=days[m[1]]??=Object.create(null);
          counts[m[2]]=(counts[m[2]]||0)+1;
        }
        cursor=page.hasMore?page.cursor:undefined;
      }while(cursor);
      return sendJson(res,200,{ok:true,days});
    }
    if(q.counts==="1"){
      if(!/^\d{4}-\d\d-\d\d$/.test(day))return fail("날짜를 확인하세요.");
      const counts=Object.create(null);
      let cursor;
      do{
        const page=await list({prefix:receiptRoot+day+"/",cursor,limit:500});
        for(const file of page.blobs){
          const match=parseReceipt(file.pathname.slice(receiptRoot.length));
          if(canRead(match)&&match[1]===day)counts[match[2]]=(counts[match[2]]||0)+1;
        }
        cursor=page.hasMore?page.cursor:undefined;
      }while(cursor);
      return sendJson(res,200,{ok:true,counts});
    }
    const month=String(q.month||"");
    const byMonth=/^\d{4}-(0[1-9]|1[0-2])$/.test(month);
    if(!byMonth && (month || !/^\d{4}-\d\d-\d\d$/.test(day)))return fail("날짜를 확인하세요.");
    if((!byMonth || entry) && !standalone && !isWorklogId(entry))return fail("일정을 확인하세요.");
    // The factory calendar needs only its own receipts. Filter before looking
    // up corrected amounts or attaching monthly usage notes.
    const allSites=byMonth&&!entry;
    const scanDay=links.joined.has(siteId)||assigned.receives(day,siteId);
    const prefix=receiptRoot+(byMonth?month+"-":day+"/"+(scanDay?"":entry+"/"));
    const groupTitles={};
    let cursor;const rows=[];
    do{
      const page=await list({prefix,cursor,limit:500});
      for(const file of page.blobs){
        const key=file.pathname.slice(receiptRoot.length);
        const m=parseReceipt(key);
        if(!canRead(m)||(!allSites&&m[2]!==siteId))continue;
        const id=allSites?assigned.expenseId(m[2]):m[2];
        if(allSites&&assigned.labels.has(id))groupTitles[id]=assigned.labels.get(id).title;
        rows.push({key,canFill:canFill(m),date:m[1],entry:id,author:Buffer.from(m[4],"base64url").toString(),amount:Number(m[5]),time:file.uploadedAt});
      }
      cursor=page.hasMore?page.cursor:undefined;
    }while(cursor);
    const [,usageAvailable]=await Promise.all([
      fillAmounts(rows,prefix.slice(receiptRoot.length)),
      fillUsage(rows).then(()=>true,error=>{usageError("list",error);return false})
    ]);
    return sendJson(res,200,{ok:true,rows,groupTitles,usageAvailable,owner:user.role==="owner"});
  }
  if(req.method!=="POST")return fail("지원하지 않는 요청입니다.",405);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||(!standalone&&!isWorklogId(entry)))return fail("일정을 확인하세요.");
  if(!Number.isFinite(Date.parse(day))||new Date(day).toISOString().slice(0,10)!==day)return fail("날짜를 확인하세요.");
  if(!standalone){
    const work=await readWorklog(entry);
    if(!work||work.excludedDates?.includes(day)||day<work.date||day>(work.endDate||work.date))return fail("등록할 현장 일정을 다시 확인하세요.");
  }
  const upload=String(q.upload||q.id||"");
  const chunkSize=3*1024*1024;
  const partKey=i=>"admin-receipt-parts/"+actor+"/"+upload+"/"+i;
  if(q.part!==undefined||q.upload){
    if(!/^[a-f0-9-]{36}$/.test(upload))return fail("사진 정보 오류");
    if(q.part!==undefined){
      const i=Number(q.part);
      if(!Number.isInteger(i)||i<0||i>9)return fail("사진 크기 오류");
      const part=await readBinaryBody(req,chunkSize);
      if(!part.length)return fail("빈 사진입니다.");
      await put(partKey(i),part,{access:"private",addRandomSuffix:false,allowOverwrite:false,contentType:"application/octet-stream"});
      return sendJson(res,200,{ok:true,size:part.length});
    }
  }
  const amount=String(req.headers["x-amount"]||"0");
  if(!/^\d{1,10}$/.test(amount))return fail("금액은 숫자로 입력해 주세요.");
  let details;
  if(req.headers["x-receipt-usage"]){
    try{details=normalizeUsage(JSON.parse(decodeURIComponent(req.headers["x-receipt-usage"])))}catch{}
    if(!details)return fail("사용내역은 40자, 메모는 160자 이내로 입력해 주세요.");
  }
  let body,ext="jpg";
  const paths=[];
  if(q.upload){
    const count=Number(q.count);
    if(!Number.isInteger(count)||count<1||count>10)return fail("사진 크기 오류");
    const chunks=[];
    for(let start=0;start<count;start+=4){
      const batch=await Promise.all(Array.from({length:Math.min(count-start,4)},async(_,n)=>{
        const file=await get(partKey(start+n),{access:"private"});
        return file?.stream?Buffer.from(await new Response(file.stream).arrayBuffer()):null;
      }));
      if(batch.some(b=>!b))return fail("사진을 다시 선택하세요.");
      chunks.push(...batch);
    }
    for(let i=0;i<count;i++)paths.push(partKey(i));
    body=Buffer.concat(chunks);
  }else{
    body=await readBinaryBody(req,q.direct==="1"?4*1024*1024:MAX_PHOTO_BYTES);
  }
  if(q.upload||q.direct==="1"){
    ext=Object.keys(receiptTypes).find(x=>matchesImageSignature(body,receiptTypes[x]));
    if(!ext&&body.toString("ascii",4,8)==="ftyp"){
      const brand=body.toString("ascii",8,12);
      if(["heic","heix","hevc","hevx","mif1","msf1"].includes(brand))ext=brand==="mif1"?"heif":"heic";
      if(["avif","avis"].includes(brand))ext="avif";
    }
    if(!ext){if(paths.length)await del(paths);return fail("영수증 사진 형식을 확인하세요.");}
  }else{
    if(!matchesImageSignature(body,"image/jpeg"))return fail("영수증 사진을 확인하세요.");
  }
  const name=Buffer.from(String(user.name||"직원").slice(0,40)).toString("base64url");
  const key=[day,entry,actor,name+"."+amount+"."+randomUUID()+"."+ext].join("/");
  await put(receiptRoot+key,body,{access:"private",addRandomSuffix:false,allowOverwrite:false,contentType:receiptTypes[ext]});
  let usage={usage:"",memo:"",usageRevision:""};
  if(details?.usage||details?.memo){
    // The image already exists. Let the user retry only the details, never the upload.
    try{usage=await saveUsage(key,details,"",actor)}catch(error){usageError("upload",error);usage=null}
  }
  if(paths.length)try{await del(paths)}catch{console.warn("receipt temporary cleanup failed")}
  return sendJson(res,200,{ok:true,key,canFill:true,date:day,entry,author:user.name,amount:Number(amount),
    ...(usage||{usagePending:true})});
}

export default async function handler(req, res) {
  const auth = await requireAdmin(req, res, "worklog");
  if (!auth) return;

  const path = String(req.query?.path ?? "").trim();

  try {
    if(req.query?.receipt==="1")return await receipts(req,res,auth);
    if (req.method === "GET") {
      if (!isWorklogPhotoPath(path)) {
        return sendJson(res, 404, { ok: false, message: "사진을 찾을 수 없습니다." });
      }

      const result = await get(path, { access: "private" });
      if (!result?.stream) {
        return sendJson(res, 404, { ok: false, message: "사진을 찾을 수 없습니다." });
      }

      res.statusCode = 200;
      res.setHeader("Content-Type", result.blob.contentType || "image/jpeg");
      if (Number.isFinite(result.blob.size)) res.setHeader("Content-Length", String(result.blob.size));
      res.setHeader("Cache-Control", "private, no-store, max-age=0");
      res.setHeader("Content-Disposition", "inline");
      res.setHeader("X-Content-Type-Options", "nosniff");
      Readable.fromWeb(result.stream).pipe(res);
      return;
    }

    if (req.method === "POST") {
      const entryId = String(req.query?.entryId ?? "").trim();
      const contentType = String(req.headers?.["content-type"] ?? "").split(";")[0].trim().toLowerCase();
      const extension = CONTENT_TYPES[contentType];

      if (!isWorklogId(entryId) || !extension) {
        return sendJson(res, 400, { ok: false, message: "JPEG, PNG 또는 WEBP 사진만 등록할 수 있습니다." });
      }

      const body = await readBinaryBody(req);
      if (!body.length) {
        return sendJson(res, 400, { ok: false, message: "사진 파일이 비어 있습니다." });
      }
      if (!matchesImageSignature(body, contentType)) {
        return sendJson(res, 400, { ok: false, message: "사진 파일 형식을 확인해 주세요." });
      }

      const photoId = randomUUID();
      const photoPath = `${WORKLOG_PHOTO_PREFIX}${entryId}/${photoId}.${extension}`;
      await put(photoPath, body, {
        access: "private",
        addRandomSuffix: false,
        allowOverwrite: false,
        contentType,
        cacheControlMaxAge: 3600
      });

      return sendJson(res, 200, {
        ok: true,
        photo: {
          id: photoId,
          path: photoPath,
          name: safeFileName(req.headers?.["x-file-name"]),
          contentType,
          size: body.length,
          uploadedAt: new Date().toISOString()
        }
      });
    }

    if (req.method === "DELETE") {
      if (!isWorklogPhotoPath(path)) {
        return sendJson(res, 400, { ok: false, message: "삭제할 사진 정보가 올바르지 않습니다." });
      }
      await recycle(path);
      return sendJson(res, 200, { ok: true });
    }

    res.setHeader("Allow", "GET, POST, DELETE");
    return sendJson(res, 405, { ok: false, message: "Method Not Allowed" });
  } catch (error) {
    console.error("ADMIN_WORKLOG_PHOTO_FAILED", error?.message ?? error);
    const message = error?.message === "PHOTO_TOO_LARGE"
      ? "사진은 한 장당 2MB 이하로 등록해 주세요."
      : "사진을 처리하지 못했습니다.";
    return sendJson(res, 400, { ok: false, message });
  }
}

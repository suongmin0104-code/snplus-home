import { registerHooks } from "node:module";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";

// In-memory store. Small pages exercise joins across separate list pages.
const db = new Map();
const seed = (path, data) => db.set(path, typeof data === "string" ? data : JSON.stringify(data));
const meta = pathname => ({ pathname, size: Buffer.byteLength(db.get(pathname)),
  etag: createHash("sha256").update(db.get(pathname)).digest("hex"), uploadedAt:new Date(0) });
globalThis.blobs = {
  async get(key) { return db.has(key) ? {stream:new Response(db.get(key)).body,blob:meta(key)} : null; },
  async list({prefix="",cursor="0",limit}) {
    const names = [...db.keys()].filter(s => s.startsWith(prefix)).sort();
    const end = Number(cursor) + Math.min(limit, 3);
    return {blobs:names.slice(Number(cursor),end).map(meta),hasMore:end<names.length,cursor:String(end)};
  },
  async put(path, value, opts) {
    assert.equal(opts.access,"private");
    assert.equal(opts.addRandomSuffix,false);
    if (!opts.allowOverwrite && db.has(path)) throw Error("exists");
    seed(path,value);
  },
  del(){throw Error("Unexpected deletion");}
};
registerHooks({resolve(name, context, next) {
  if(name !== "@vercel/blob") return next(name,context);
  return {url:"data:text/javascript,export const {get,list,put,del,head,copy}=globalThis.blobs;export class BlobNotFoundError extends Error{}",shortCircuit:true};
}});
const {default: work} = await import("../api/admin/worklog.js");
const {default: photos} = await import("../api/admin/worklog-photo.js");
const {report} = await import("../lib/sn-vault.js");
const {readWorklog,saveWorklog,deleteWorklog} = await import("../lib/worklog-store.js");
const {ENTRY_ROOT,JOIN_ROOT} = await import("../lib/worklog-links.js");
const {ADMIN_COOKIE_NAME,createSessionToken} = await import("../lib/admin-auth.js");
process.env.ADMIN_USERNAME="test-owner";
process.env.ADMIN_PASSWORD_HASH="scrypt$test";
process.env.ADMIN_SESSION_SECRET=randomUUID();
const cookie=ADMIN_COOKIE_NAME+"="+createSessionToken("test-owner",process.env.ADMIN_SESSION_SECRET);
async function call(handler,query,options={},expected=200) {
  let body;
  const res={setHeader(){},end(s){body=JSON.parse(s)}};
  await handler({method:"GET",headers:{cookie},query,...options},res);
  assert.equal(res.statusCode,expected,JSON.stringify(body));
  return body;
}
const bills=q=>call(photos,{receipt:"1",...q});
const source="single-day", target="period-job", other="other-job";
const day="2025-02-04", holiday="2025-02-03";
const period={id:target,title:"시험장 설치",date:"2025-02-01",endDate:"2025-02-07",
  excludedDates:[holiday,day],workers:"A",workersByDay:{"2025-02-05":"A, B, C"},
  directClient:"테스트",description:"준비",updatedAt:"v1",photos:[]};
const single={id:source,title:"시험 장 설치",site:"테스트",date:day,description:"조립",workers:"B, C",updatedAt:"v2"};
seed(ENTRY_ROOT+target+".json",period);
seed(ENTRY_ROOT+source+".json",single);
seed(ENTRY_ROOT+other+".json",{...period,id:other,title:"별도 현장"});
const receiptKeys=[];
const receipt=(date,id,amount,fill)=>{
  const key=[date,id,"f".repeat(64),"QQ."+amount+"."+randomUUID()+".jpg"].join("/");
  seed("admin-receipts/v1/"+key,"image");
  if(fill)seed("admin-receipt-values/v1/"+key+".json",{amount:fill});
  return key;
};
for(let n=0;n<4;n++)receiptKeys.push(receipt(period.date,target,100));
receiptKeys.push(receipt(day,source,0,45),receipt(day,source,55));
seed("admin-receipt-usage/v1/2025-02.json",{[receiptKeys[4]]:{usage:"주유",memo:"작업차",usageRevision:"v1"}});
receipt(day,other,777);
receipt(day,"outing",333);
seed("sn-field-v2/logs/daily/"+target+"/02sample.json",{
  id:"02sample",entry:target,kind:"work",day:period.date,time:"v1",
  photos:[{type:"image/jpeg",size:5},{type:"image/jpeg",size:5}]
});
const original = new Map(db);
assert.equal((await call(work,{})).entries.length,3);
assert.equal((await bills({summary:"1",entryId:source})).total,100);
assert.equal((await bills({summary:"1",entryId:target})).total,400);
await call(work,{},{headers:{}},401);
await call(photos,{receipt:"1",dashboard:"1"},{headers:{}},401);
const joinPath=JOIN_ROOT+source+"."+target+".json";
seed(joinPath,{...period,excludedDates:[holiday],updatedAt:"v3",joinedDay:{date:day,note:single.description},
  description:period.description+"\n["+day+"] "+single.description,workersByDay:{...period.workersByDay,[day]:single.workers}});
const result=await call(work,{});
assert.equal(result.entries.length,2);
assert.equal(result.summary.photos,2);
const main=result.entries.find(row=>row.id===target);
assert.equal(main.dailyPhotos,2);
assert.deepEqual(main.excludedDates,[holiday]);
assert.equal(main.workersByDay[day],single.workers);
assert.equal(main.workersByDay["2025-02-05"],"A, B, C");
assert.equal(main.joinedDay.note,single.description);
assert.match(main.description,/준비[\s\S]*조립/);
assert.equal(await readWorklog(source),null);
assert.equal((await readWorklog(target)).updatedAt,main.updatedAt);
const sites=(await bills({dashboard:"1"})).sites;
assert.equal(sites.some(s=>s.id===source),false);
assert.deepEqual(sites.find(s=>s.id===target).months["2025-02"],{sum:500,missing:0});
assert.equal(sites.find(s=>s.id===other).months["2025-02"].sum,777);
assert.equal(sites.find(s=>s.id==="outing").months["2025-02"].sum,333);
for(const entryId of [target,source]){
  const total=await bills({summary:"1",entryId});
  assert.deepEqual([total.total,total.count,total.missing],[500,6,0]);
  const daily=(await bills({entryId,day})).rows;
  assert.equal(daily.length,2);
  assert.equal(daily.find(r=>r.amount===45).usage,"주유");
  assert.equal(daily.reduce((sum,row)=>sum+row.amount,0),100);
  assert.ok(daily.every(r=>r.entry===target&&r.date===day));
}
assert.deepEqual((await bills({counts:"1",day})).counts,{[target]:2,[other]:1,outing:1});
assert.deepEqual((await bills({countMonth:"2025-02"})).days[day],{[target]:2,[other]:1,outing:1});
const rows=(await bills({month:"2025-02"})).rows.filter(r=>r.entry===target);
assert.deepEqual(rows.map(r=>r.key).sort(),receiptKeys.sort());
const storage=(await report(false,true)).photos;
assert.equal(storage.find(r=>r.id===target).count,8);
assert.equal(storage.some(r=>r.id===source),false);
await assert.rejects(deleteWorklog(source),/CONFLICT/);
await assert.rejects(deleteWorklog(target),/CONFLICT/);
await assert.rejects(saveWorklog(single),/CONFLICT/);
await assert.rejects(saveWorklog(period),/CONFLICT/);
await assert.rejects(saveWorklog({...period,revision:main.updatedAt}),/JOINED_DAY/);
await saveWorklog({...main,revision:main.updatedAt,site:"updated"});
assert.equal((await readWorklog(target)).site,"updated");
assert.equal((await readWorklog(target)).joinedDay.date,day);
for(const [key,value] of original) assert.equal(db.get(key),value);
assert.equal(db.size,original.size+1);
console.log("Verified calendar, original files, permissions, receipt amounts and IDs, pagination, storage and stale edits.");

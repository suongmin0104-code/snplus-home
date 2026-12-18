import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { createHash, randomUUID } from "node:crypto";
import { monthView } from "../admin-departments.js";
import { holidayName, todayKey, addDays } from "../admin-calendar-dates.js";

// Small pages, real session verification and private conditional writes.
const files = new Map();
const seed = (key, row) => files.set(key, Buffer.from(JSON.stringify(row)));
function meta(key) {
  if (!files.has(key)) throw Object.assign(Error("missing"),{name:"BlobNotFoundError"});
  const value=files.get(key);
  return {pathname:key, uploadedAt:new Date(0), contentType:"application/json",size:value.length,
    etag:createHash("sha256").update(value).digest("hex")};
}
globalThis.store = {
  async list({prefix="",cursor="0"}) {
    const keys=[...files.keys()].filter(k=>k.startsWith(prefix)).sort();
    const next=Number(cursor)+2;
    return {blobs:keys.slice(Number(cursor),next).map(meta),hasMore:next<keys.length,cursor:String(next)};
  },
  async head(key){return meta(key)},
  async get(key){return files.has(key)?{stream:new Response(files.get(key)).body,blob:meta(key)}:null},
  async put(key,value,options){
    assert.equal(options.access,"private");
    if (files.has(key)) {
      if (!options.allowOverwrite || options.ifMatch!==meta(key).etag) throw Error("conflict");
    }
    files.set(key,Buffer.from(value));
  },
  async copy(key,to,options){await globalThis.store.put(to,files.get(key),options)},
  async del(keys,options) {
    for(const key of [keys].flat()){
      if(options?.ifMatch) assert.equal(options.ifMatch,meta(key).etag);
      files.delete(key);
    }
  }
};
registerHooks({ resolve(name,context,next){
  if(name!=="@vercel/blob")return next(name,context);
  return {shortCircuit:true,url:"data:text/javascript,export const {get,list,put,head,del,copy}=globalThis.store;export class BlobNotFoundError extends Error{}export class BlobPreconditionFailedError extends Error{}"};
}});
const {default:operations}=await import("../api/admin/operations.js");
const {default:worklog}=await import("../api/admin/worklog.js");
const {PRODUCTION_PREFIX,OFFICE_PREFIX}=await import("../lib/operations-store.js");
const {ADMIN_COOKIE_NAME,createSessionToken}=await import("../lib/admin-auth.js");
const {live}=await import("../lib/sn-vault.js");
process.env.ADMIN_USERNAME="department-test";
process.env.ADMIN_PASSWORD_HASH="scrypt$test";
process.env.ADMIN_SESSION_SECRET=randomUUID();
const session=id=>ADMIN_COOKIE_NAME+"="+createSessionToken(id,process.env.ADMIN_SESSION_SECRET);
const cookie=session(process.env.ADMIN_USERNAME);
const employee="01000000001";
seed("admin-users/entries/"+employee+".json",{id:employee,name:"직원",role:"staff",status:"active",passwordHash:"test"});
async function request(handler,query,{body,method=body?"POST":"GET",headers={cookie},expected=200}={}){
  let payload;
  const res={setHeader(){},end(value){payload=JSON.parse(value)}};
  await handler({query,headers,method,body},res);
  assert.equal(res.statusCode,expected,JSON.stringify(payload));
  return payload;
}

const id="same-identifier",date="2026-12-18";
const fieldKey="admin-worklog/entries/"+id+".json";
seed(fieldKey,{id,title:"현장 기록",date,photos:[],updatedAt:"v1"});
const before=files.get(fieldKey);
const previous={id,title:"기존 생산일보",date,shipped:false,drawingNumber:"A-01",workers:"공장",updatedAt:"v0"};
seed(PRODUCTION_PREFIX+id+".json",previous);
const call=(type,options)=>request(operations,{type},options);
for (const type of ["office","production"]){
  await call(type,{headers:{"x-sn-team":"test","x-sn-session":"test"},expected:401});
  await call(type,{headers:{},body:{type,title:"x",date},expected:401});
  await call(type,{body:{type,date,endDate:"2026-12-17",title:"x"},expected:400});
  await call(type,{body:{type,date:"2026-02-29",title:"x"},expected:400});
}
assert.deepEqual((await call("office")).entries,[]);
assert.equal((await call("production")).entries[0].drawingNumber,"A-01");
const office={type:"office",id,title:"납품 일정 조율",location:"회의실",time:"09:00",category:"회의",
  workers:"담당자",date,endDate:"2026-12-21",revision:"",memo:"준비사항",done:false};
await call("office",{body:{...office,time:"13:65"},expected:400});
const registered=(await call("office",{body:office,headers:{cookie:session(employee)}})).entry;
assert.equal(registered.createdBy,employee);
assert.equal(registered.location,"회의실");
const production=(await call("production",{body:{...previous,type:"production",revision:"v0",
    endDate:"2026-12-20",shipped:true}})).entry;
assert.ok(production.shippedAt);
assert.equal(production.title,previous.title);
assert.equal((await call("office")).entries[0].title,office.title);
const edited=(await call("office",{body:{...office,revision:registered.updatedAt,done:true}})).entry;
assert.equal(edited.done,true);
assert.equal(edited.time,"09:00");
await call("office",{body:{...office,revision:registered.updatedAt,title:"이전 화면"},expected:409});
await request(operations,{type:"office",id,revision:"old"},{method:"DELETE",expected:409});
const today=todayKey();
await call("production",{body:{date:addDays(today,-1),endDate:addDays(today,1),title:"납기",id:"month-test"}});
await call("production",{body:{date:today,title:"추가 작업",id:"second-test"}});
const result=await call("production");
assert.equal(result.entries.length,3);
assert.equal(result.summary.today,result.entries.filter(e=>e.date<=today&&today<=(e.endDate||e.date)).length);
const calendar=monthView(date,[previous,office,{date:"2026-11-15",endDate:"2026-12-02"}]);
assert.equal(calendar.entries.length,3);
assert.equal(calendar.days.find(d=>d.key===date).items.length,2);
assert.equal(calendar.days.find(d=>d.key==="2026-12-19").items.length,1);
assert.equal(calendar.days.find(d=>d.key==="2026-12-01").items.length,1);
assert.equal(monthView("2028-02-01",[]).days.some(d=>d.key==="2028-02-29"),true);
assert.equal(holidayName("2026-12-25"),"크리스마스");
assert.equal(holidayName("2027-01-01"),"신정");
assert.ok((await live()).some(item=>item.pathname===OFFICE_PREFIX+id+".json"));
assert.equal((await request(worklog,{})).entries.length,1);
await request(operations,{type:"office",id,revision:edited.updatedAt},{method:"DELETE"});
assert.equal((await call("office")).entries.length,0);
assert.ok([...files.keys()].some(k=>k.startsWith("sn-vault/v1/bin/")&&k.endsWith(OFFICE_PREFIX+id+".json")));
assert.equal((await call("production")).entries.find(r=>r.id===id).title,previous.title);
assert.equal(files.get(fieldKey),before);
console.log("Production, office, field isolation, date ranges, original daily logs, staff access, conflicts and recovery passed.");

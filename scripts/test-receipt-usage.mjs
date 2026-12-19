import { registerHooks } from "node:module";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { usageGroups } from "../admin-receipt-usage.js";
import { factoryMonth } from "../admin-factory-receipts.js";

// Exercise the deployed handler with private, create-only writes and short pages.
const files=new Map(), monthly="admin-receipt-usage/v1/";
const seed=(path,value)=>files.set(path,Buffer.from(typeof value==="string"?value:JSON.stringify(value)));
const meta=pathname=>({pathname,uploadedAt:new Date(0),size:files.get(pathname).length,
  etag:createHash("sha256").update(files.get(pathname)).digest("hex")});
let failUsage=false,failRead=false;
let noUsageEtag=false,dropReply=false,failNextWrite=false,failConfirmation=false;
let lastWrite,writeAttempts=0;
globalThis.store={
  async get(key,options){
    if(key.startsWith(monthly)){
      assert.equal(options.useCache,false);
      if(failRead||(failConfirmation&&key===lastWrite))throw Error("read unavailable");
      if(noUsageEtag&&files.has(key))return {stream:new Response(files.get(key)).body,blob:{etag:""}};
    }
    return files.has(key)?{stream:new Response(files.get(key)).body,blob:meta(key)}:null;
  },
  async list({prefix="",cursor="0"}){
    if(failRead&&prefix.startsWith(monthly))throw Error("listing unavailable");
    const paths=[...files.keys()].filter(path=>path.startsWith(prefix)).sort();
    const end=Number(cursor)+2;
    return {blobs:paths.slice(Number(cursor),end).map(meta),hasMore:end<paths.length,cursor:String(end)};
  },
  async put(path,value,options){
    assert.equal(options.access,"private");assert.equal(options.addRandomSuffix,false);
    if(path.startsWith(monthly)){
      writeAttempts++;
      if(options.allowOverwrite||options.ifMatch)throw Error("usage overwrites unavailable");
      if(failUsage||failNextWrite){failNextWrite=false;throw Error("write unavailable")}
    }
    if(files.has(path)&&(!options.allowOverwrite||options.ifMatch!==meta(path).etag))throw Error("version");
    files.set(path,Buffer.from(value));
    if(path.startsWith(monthly)){
      lastWrite=path;
      if(dropReply){dropReply=false;throw Error("response lost")}
    }
    return meta(path);
  },
  async del(keys){for(const path of [keys].flat())files.delete(path)}
};
registerHooks({resolve(name,context,next){
  if(name!=="@vercel/blob")return next(name,context);
  return {shortCircuit:true,url:"data:text/javascript,export const {get,list,put,del,copy,head}=globalThis.store;export class BlobNotFoundError extends Error{}"};
}});
const {default:handler}=await import("../api/admin/worklog-photo.js");
const {ADMIN_COOKIE_NAME,createSessionToken}=await import("../lib/admin-auth.js");
const day="2026-12-18",month=day.slice(0,7),owner="test-owner",a="01000000001",b="01000000002";
process.env.ADMIN_USERNAME=owner;
process.env.ADMIN_PASSWORD_HASH="scrypt$test";
process.env.ADMIN_SESSION_SECRET=randomUUID();
const cookie=id=>ADMIN_COOKIE_NAME+"="+createSessionToken(id,process.env.ADMIN_SESSION_SECRET);
for(const id of [a,b])seed("admin-users/entries/"+id+".json",{id,name:"등록자",status:"active",role:"staff",passwordHash:"test"});
const field="site-1234";
seed("admin-worklog/entries/"+field+".json",{id:field,date:day,title:"현장",photos:[]});
const image=Buffer.from([255,216,255,1,2,3]);
async function call(query,{user=a,body,headers={},status=200}={}){
  let result;
  const res={setHeader(){},end(s){result=JSON.parse(s)}};
  await handler({method:body?"POST":"GET",query:{receipt:"1",...query},body,
    headers:{cookie:user?cookie(user):"","content-type":"application/json",...headers}},res);
  assert.equal(res.statusCode,status,JSON.stringify(result));return result;
}
const tagged=(usage,memo="")=>({"x-receipt-usage":encodeURIComponent(JSON.stringify({usage,memo}))});
const add=(entryId,amount,headers={},status=200)=>call({entryId,day,direct:"1"},
  {body:image,headers:{"x-amount":String(amount),...headers},status});
const edit=(row,usage,memo="",user=a,status=200)=>call({key:row.key,usage:"1"},
  {user,body:{usage,memo,usageRevision:row.usageRevision},status});
const rows=async(user=a)=>(await call({month},{user})).rows;
{
  // A saved photo with a price but no category, alongside older monthly data.
  const initial=new Map(files);
  const snack=await add(field,6900);
  const older=await add("factory",12300);
  const otherDate=await call({entryId:"outing",day:"2026-12-11",direct:"1"},{body:image,headers:{"x-amount":"7000"}});
  const legacyFile=monthly+month+".json";
  seed(legacyFile,{
    [older.key]:{usage:"식대",memo:"점심",usageRevision:"previous"},
    [otherDate.key]:{usage:"교통비",memo:"출장",usageRevision:"other"}
  });
  const original=Buffer.from(files.get(legacyFile));
  noUsageEtag=true;
  const first=await edit(snack,"간식");
  const reload=(await call({day,entryId:field})).rows.find(r=>r.key===snack.key);
  assert.equal(reload.usage,"간식");assert.equal(reload.amount,6900);
  assert.equal(reload.usageRevision,first.usageRevision);
  assert.equal((await rows()).find(r=>r.key===older.key).memo,"점심");
  assert.equal((await rows()).find(r=>r.key===otherDate.key).usage,"교통비");
  assert.ok(!Object.hasOwn(JSON.parse(files.get(lastWrite)),otherDate.key));
  assert.deepEqual(files.get("admin-receipts/v1/"+snack.key),image);
  noUsageEtag=false;
  const once=writeAttempts;
  assert.equal((await edit(snack,"간식")).usageRevision,first.usageRevision);
  assert.equal(writeAttempts,once);
  failNextWrite=true;
  const second=await edit(reload,"간식","현장");
  assert.equal(writeAttempts,once+2);
  dropReply=true;
  const third=await edit({...reload,...second},"식대","두 명");
  assert.equal(writeAttempts,once+3);
  assert.equal(third.memo,"두 명");
  lastWrite=null;failConfirmation=true;
  const uncertain=await edit({...reload,...third},"주유","",a,503);
  assert.match(uncertain.message,/저장 결과/);
  failConfirmation=false;
  const verified=await edit({...reload,...third},"주유");
  assert.equal(writeAttempts,once+4);
  assert.equal(verified.usage,"주유");
  const version={...reload,...verified};
  const race=await Promise.all(["공구비","운반비"].map(async usage=>{
    const res={setHeader(){},end(){}};
    await handler({method:"POST",query:{receipt:"1",usage:"1",key:version.key},
      body:{usage,memo:"",usageRevision:version.usageRevision},headers:{cookie:cookie(a),"content-type":"application/json"}},res);
    return res.statusCode;
  }));
  assert.deepEqual(race.slice().sort(),[200,409]);
  assert.equal((await rows()).find(r=>r.key===snack.key).usage,["공구비","운반비"][race.indexOf(200)]);
  await edit({...older,usageRevision:"previous"},"");
  assert.equal((await rows()).find(r=>r.key===older.key).usage,"");
  assert.deepEqual(files.get(legacyFile),original);
  files.clear();for(const [key,value] of initial)files.set(key,value);
  console.log("Existing receipts without ETags, legacy data, response loss, retries, verification and race handling passed.");
}
const meal=await add(field,30000,tagged(" 식대 "," 점심 3명 "));
assert.equal(meal.usage,"식대");assert.equal(meal.memo,"점심 3명");
assert.ok(meal.usageRevision);
assert.deepEqual(files.get("admin-receipts/v1/"+meal.key),image);
assert.equal((await call({day,entryId:field})).rows[0].memo,"점심 3명");
const untagged=await add("factory",0);
const fuel=await add("outing",60000,tagged("주유"));
await add("factory",10,tagged("가".repeat(41)),400);
await add("outing",10,{"x-receipt-usage":"%"},400);
assert.equal((await rows()).length,3);
assert.equal((await rows(b)).find(r=>r.key===meal.key).canFill,false);
await edit(meal,"식대","다른 직원",b,403);
await edit(meal,"숙박","","",401);
await edit({...meal,key:meal.key.replace(/[^.]+\.jpg$/,"0".repeat(36)+".jpg")},"숙박","",owner,404);
await edit(meal,"식대","a".repeat(161),a,400);
const [custom,updated]=await Promise.all([edit(untagged,"장비 대여","굴착기 1대"),edit(meal,"식대","현장 점심",owner)]);
assert.equal(custom.usage,"장비 대여");assert.equal(updated.memo,"현장 점심");
await edit(meal,"주유","",a,409);
await call({key:untagged.key},{body:{},headers:{"x-amount":"95000"}});
await call({key:untagged.key},{body:{},headers:{"x-amount":"1"},status:409});
const original=await rows();
assert.equal(original.find(r=>r.key===untagged.key).amount,95000);
assert.equal(original.find(r=>r.key===untagged.key).usage,"장비 대여");
assert.equal(original.find(r=>r.key===meal.key).memo,"현장 점심");
const id=randomUUID(),route={entryId:"factory",day};
await call({...route,id,part:"0"},{body:image});
const split=await call({...route,upload:id,count:"1"},{body:{},headers:tagged("식대","<현장> & 회식")});
assert.equal(split.memo,"<현장> & 회식");
assert.deepEqual(usageGroups(await rows()).find(g=>g.name==="식대"),{name:"식대",count:2,total:30000,missing:1});
assert.equal((await call({summary:"1",entryId:"factory"})).total,95000);
assert.equal((await call({dashboard:"1"})).sites.find(s=>s.id===field).months[month].sum,30000);
failUsage=true;
const partial=await add("outing",200,tagged("숙박"));
assert.equal(partial.usagePending,true);
failUsage=false;
await edit({...partial,usageRevision:""},"숙박");
assert.equal((await rows()).length,5);
assert.equal((await rows()).find(r=>r.key===partial.key).usage,"숙박");
await edit(fuel,"");
assert.equal((await rows()).find(r=>r.key===fuel.key).usage,"");
failRead=true;
const limited=await call({month});
assert.equal(limited.usageAvailable,false);
assert.equal(limited.rows.length,5);
assert.equal((await call({day,counts:"1"})).counts.factory,2);
assert.equal((await call({month:"2026-11"})).rows.length,0);
const factoryQuery={month,entryId:"factory"};
const limitedFactory=await call(factoryQuery);
assert.equal(limitedFactory.usageAvailable,false);
assert.equal(limitedFactory.rows.length,2);
assert.equal(factoryMonth(limitedFactory.rows,month).total,95000);
failRead=false;
const addOn=(day,amount,details)=>call({entryId:"factory",day,direct:"1"},
  {body:image,headers:{"x-amount":String(amount),...details}});
const dayOff="2026-12-20";
const extra=await addOn(dayOff,12345,tagged("공구비","공장 구매"));
const legacy=await addOn(dayOff,0,{});
const nextMonth=await addOn("2027-01-01",1000,tagged("간식"));
await call(factoryQuery,{user:"",status:401});
await call({month:"2026-13",entryId:"factory"},{status:400});
const scoped=await call(factoryQuery,{user:b});
assert.equal(scoped.usageAvailable,true);
assert.equal(scoped.rows.length,4);
assert.ok(scoped.rows.every(r=>r.entry==="factory" && !r.canFill));
assert.equal(scoped.rows.find(r=>r.key===extra.key).memo,"공장 구매");
assert.equal(scoped.rows.find(r=>r.key===legacy.key).usage,"");
const calendar=factoryMonth([...scoped.rows,...await rows(),nextMonth],month);
assert.equal(calendar.total,107345);
assert.equal(calendar.count,4);
assert.equal(calendar.missing,2);
assert.equal(calendar.days.size,2);
assert.equal(calendar.days.get(day).total,95000);
assert.equal(calendar.days.get(day).rows.find(r=>r.key===untagged.key).usage,"장비 대여");
assert.equal(calendar.days.get(dayOff).count,2);
assert.equal(calendar.days.get(dayOff).missing,1);
assert.equal(calendar.days.get(dayOff).total,12345);
assert.equal((await call({entryId:"factory",day:dayOff})).rows.length,2);
assert.equal((await call({month:"2027-01",entryId:"factory"})).rows.length,1);
assert.equal((await rows()).length,7);
assert.equal((await call({dashboard:"1"})).sites.find(r=>r.id==="factory").months[month].sum,calendar.total);
console.log("Factory calendar by card date, receipts without a production job, metadata, corrected and missing amounts, previous records and month isolation passed.");
console.log("Receipt usage, permissions, grouped expenses, revision conflicts and partial saves passed.");

// Expense corrections use the exact original key. Jobs, other outings and
// rights to edit notes stay independent of the accounting group.
const secondJob="second-1234",dest="target-1234";
for(const id of [secondJob,dest])seed("admin-worklog/entries/"+id+".json",{id,date:day,title:id,photos:[]});
const jobBill=await add(secondJob,18000,tagged("식대"));
const move=await add("outing",25000,tagged("식대","출장"));
const moveLate=await add("outing",0,tagged("자재비"));
await call({key:moveLate.key},{body:{},headers:{"x-amount":"8700"}});
const untouched=await add("outing",25000);
const beforeTotal=(await rows()).reduce((s,r)=>s+r.amount,0);
const originals=new Map(files);
seed("admin-receipt-values/v1/assignments.json",{
  version:1,items:[{key:move.key,entry:dest,amount:26000},{key:moveLate.key,entry:dest}],
  groups:[{members:[field,secondJob],title:"통합 현장"}]
});
const daily=async entryId=>(await call({day,entryId})).rows;
assert.deepEqual((await daily(dest)).map(r=>r.key).sort(),[move.key,moveLate.key].sort());
assert.equal((await daily(dest)).find(r=>r.key===moveLate.key).amount,8700);
assert.equal((await daily(dest)).find(r=>r.key===move.key).memo,"출장");
assert.equal((await daily(dest)).find(r=>r.key===move.key).amount,26000);
assert.equal((await daily("outing")).some(r=>r.key===move.key),false);
assert.ok((await daily("outing")).some(r=>r.key===untouched.key));
assert.equal((await call({day,counts:"1"})).counts[dest],2);
assert.equal((await call({countMonth:month})).days[day][dest],2);
assert.equal((await daily(secondJob))[0].key,jobBill.key);
assert.equal((await daily(field)).length,1);
for(const entryId of [field,secondJob]){
  const report=await call({summary:"1",entryId});
  assert.equal(report.total,48000);assert.equal(report.count,2);assert.equal(report.groupTitle,"통합 현장");
}
assert.equal((await call({summary:"1",entryId:dest})).total,34700);
const totalAfter=await call({month});
assert.equal(totalAfter.groupTitles[field],"통합 현장");
assert.equal(totalAfter.rows.find(r=>r.key===jobBill.key).entry,field);
assert.equal(new Set(totalAfter.rows.map(r=>r.key)).size,totalAfter.rows.length);
assert.equal(totalAfter.rows.reduce((s,r)=>s+r.amount,0),beforeTotal+1000);
const grouped=(await call({dashboard:"1"})).sites;
assert.equal(grouped.some(r=>r.id===secondJob),false);
assert.equal(grouped.find(r=>r.title==="통합 현장").months[month].sum,48000);
assert.equal(grouped.find(r=>r.id===dest).months[month].sum,34700);
assert.equal(grouped.reduce((n,r)=>n+r.months[month].sum,0),beforeTotal+1000);
assert.equal((await rows(b)).find(r=>r.key===move.key).canFill,false);
await edit(move,"주유","",b,403);
for(const [key,value] of originals)assert.deepEqual(files.get(key),value);
await edit(move,"식대","수정");
assert.equal((await daily(dest)).find(r=>r.key===move.key).memo,"수정");
console.log("Receipt moves, amount corrections, grouped totals, dates, unrelated jobs and original permissions passed.");

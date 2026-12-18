import { registerHooks } from "node:module";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { usageGroups } from "../admin-receipt-usage.js";
import { factoryMonth } from "../admin-factory-receipts.js";

// Exercise the deployed handler with private, conditional writes and short pages.
const files=new Map(), monthly="admin-receipt-usage/v1/";
const seed=(path,value)=>files.set(path,Buffer.from(typeof value==="string"?value:JSON.stringify(value)));
const meta=pathname=>({pathname,uploadedAt:new Date(0),size:files.get(pathname).length,
  etag:createHash("sha256").update(files.get(pathname)).digest("hex")});
let failUsage=false,failRead=false;
globalThis.store={
  async get(key,options){
    if(key.startsWith(monthly)){
      assert.equal(options.useCache,false);
      if(failRead)throw Error("read unavailable");
    }
    return files.has(key)?{stream:new Response(files.get(key)).body,blob:meta(key)}:null;
  },
  async list({prefix="",cursor="0"}){
    const paths=[...files.keys()].filter(path=>path.startsWith(prefix)).sort();
    const end=Number(cursor)+2;
    return {blobs:paths.slice(Number(cursor),end).map(meta),hasMore:end<paths.length,cursor:String(end)};
  },
  async put(path,value,options){
    assert.equal(options.access,"private");assert.equal(options.addRandomSuffix,false);
    if(failUsage&&path.startsWith(monthly))throw Error("write unavailable");
    if(files.has(path)&&(!options.allowOverwrite||options.ifMatch!==meta(path).etag))throw Error("version");
    files.set(path,Buffer.from(value));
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

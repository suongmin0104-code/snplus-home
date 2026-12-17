import { registerHooks } from "node:module";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";

// In-memory store. Exercise team isolation across several pages.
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
const {ADMIN_COOKIE_NAME,createSessionToken} = await import("../lib/admin-auth.js");
process.env.ADMIN_USERNAME="test-owner";
process.env.ADMIN_PASSWORD_HASH="scrypt$test";
process.env.ADMIN_SESSION_SECRET=randomUUID();
const cookie=ADMIN_COOKIE_NAME+"="+createSessionToken("test-owner",process.env.ADMIN_SESSION_SECRET);
async function call(handler,query,options={},expected=200,setHeader=()=>{}) {
  let body;
  const res={setHeader,end(s){body=JSON.parse(s)}};
  await handler({method:"GET",headers:{cookie},query,...options},res);
  assert.equal(res.statusCode,expected,JSON.stringify(body));
  return body;
}
const admin=(payload,status=200)=>call(work,{calendar:"staff"},payload?{method:"POST",headers:{cookie,"x-sn-calendar":"1","content-type":"application/json"},body:payload}:{},status);
const sessions=new Map();
const team=(key,payload,status=200)=>call(work,{calendar:"external"},{
  method:payload?"POST":"GET",headers:{"x-sn-session":sessions.get(key),"x-sn-team":key,"x-sn-calendar":"1","content-type":"application/json"},body:payload},status);
for(const name of ["A","C","I"])await admin({action:"create",name});
await admin({action:"create",name:"A"},409);
const {teams}=await admin();
assert.equal(teams.length,3);
assert.deepEqual(Object.fromEntries(teams.map(t=>[t.name,t.color])),{A:"yellow",C:"blue",I:"red"});
const [a,b,c]=teams;
const link=async t=>(await admin({action:"link",id:t.id})).key;
const [ka,kb,kc]=await Promise.all(teams.map(link));
async function visit({key,device,token,payload,status=200}){
  let header;
  const result=await call(work,{calendar:"external"},{
    method:payload?"POST":"GET",
    headers:{cookie:device,"x-sn-session":token,"x-sn-team":key,"x-sn-calendar":"1","content-type":"application/json"},
    body:payload
  },status,(k,v)=>{if(k==="Set-Cookie")header=v});
  return {result,header};
}
const connection={action:"connection"};
assert.deepEqual((await visit({device:cookie,payload:connection})).result,{ok:true,connected:false});
const login=async (key,t)=>sessions.set(key,(await team(key,{action:"login",name:t.name,password:"010-0000-0000"})).session);
await team(ka,null,401);
for(const t of teams)await admin({action:"setup",id:t.id,name:t.name,password:"01000000000"});
await team(ka,null,401);
await team(ka,{action:"add"},401);
await team(ka,{action:"login",name:b.name,password:"01000000000"},401);
await team(ka,{action:"login",name:a.name,password:"01000000001"},401);
await login(ka,a);sessions.set(kb,sessions.get(ka));await team(kb,null,401);
await login(kb,b);await login(kc,c);
for(const [i,key] of [ka,kb,kc].entries()){
  const page=await team(key);
  assert.equal(page.color,teams[i].color);
  assert.deepEqual(Object.keys(page).sort(),["color","entries","name","ok"]);
}
const signIn={action:"login",name:a.name,password:"01000000000",remember:true};
assert.equal((await visit({key:ka,payload:{...signIn,remember:false}})).header,undefined);
assert.equal((await visit({key:ka,payload:{...signIn,name:b.name},status:401})).header,undefined);
const {header}=await visit({key:ka,payload:signIn});
assert.match(header,/Path=\/api\/admin\/worklog; Max-Age=7776000; Secure; HttpOnly; SameSite=Strict/);
const device=header.split(";")[0];
assert.ok(!header.includes(ka)&&!header.includes(signIn.password));
assert.deepEqual((await visit({device:cookie+"; "+device,payload:connection})).result,{ok:true,connected:true});
await visit({device,status:401});
await visit({device,payload:{action:"add"},status:401});
await visit({device,token:sessions.get(kb),status:401});
await visit({device,payload:{...signIn,name:b.name},status:401});
const {result:{session:resumed}}=await visit({device,payload:signIn});
const forged=device.replace(/\.[a-f0-9]{64}\./,"."+"0".repeat(64)+".");
await visit({device:forged,token:resumed,status:403});
await visit({device:device.replace(/\d{13}$/,"9999999999999"),token:resumed,status:403});
await call(work,{calendar:"staff"},{headers:{cookie:device,"x-sn-session":resumed}},401);
assert.match((await visit({device,payload:{action:"forget"}})).header,/Max-Age=0;/);
const realNow=Date.now;
try{
  Date.now=()=>realNow()+9*3600000;
  await visit({device,token:resumed,status:401});
  Date.now=()=>realNow()+91*86400000;
  assert.equal((await visit({device,payload:connection})).result.connected,false);
}finally{Date.now=realNow}
await team("",null,403);
await team(a.id+kb.slice(36),null,403);
await call(work,{calendar:"staff"},{headers:{"x-sn-team":ka}},401);
await call(work,{},{headers:{"x-sn-team":ka}},401);
await call(photos,{receipt:"1",dashboard:"1"},{headers:{"x-sn-team":ka}},401);
const form={action:"add",date:"2026-03-10",endDate:"2026-03-12",title:"first",team:b.id};
await team(ka,form);
await team(kb,{...form,title:"second"});
await team(ka,{...form,date:"2026-02-31"},400);
const first=(await team(ka)).entries[0];
assert.equal((await team(kb)).entries.length,1);
assert.equal((await team(kc)).entries.length,0);
assert.equal((await team(ka)).entries.length,1);
assert.equal(first.title,"first");
assert.deepEqual((await visit({device,token:resumed})).result.entries,[first]);
assert.equal((await admin()).entries.length,2);
for(const row of (await admin()).entries)assert.equal(row.teamColor,teams.find(t=>t.id===row.team).color);
assert.equal((await call(work,{})).entries.length,0);
await team(kb,{...first,action:"cancel"},409);
await team(ka,{...first,action:"edit",title:"changed"});
await team(ka,{...first,action:"cancel"},409);
assert.equal((await admin()).entries.find(e=>e.team===a.id).title,"changed");
await admin({action:"rotate",id:a.id});
await team(ka,null,403);
await visit({device,token:resumed,status:403});
assert.equal((await visit({device,payload:connection})).result.connected,false);
const updated=await link(a);
sessions.set(updated,sessions.get(ka));await team(updated,null,401);await login(updated,a);
assert.equal((await team(updated)).color,a.color);
await team(updated,{...(await team(updated)).entries[0],action:"cancel"});
assert.equal((await admin()).entries.length,1);
await admin({action:"disable",id:b.id});
await team(kb,null,403);
const cDevice=(await visit({key:kc,payload:{...signIn,name:c.name}})).header.split(";")[0];
await admin({action:"setup",id:c.id,name:c.name,password:"01000000001"});
await visit({device:cDevice,token:sessions.get(kc),status:403});
assert.equal((await visit({device:cDevice,payload:connection})).result.connected,false);
assert.equal((await admin()).entries[0].title,"second");
console.log("Team calendars, staff aggregation, remembered devices, expiry, isolation, conflicts and revocation passed");

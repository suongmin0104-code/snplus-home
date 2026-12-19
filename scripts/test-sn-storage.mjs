import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {Writable} from 'node:stream';
import {createHash} from 'node:crypto';
const db=new Map();
const stats=p=>{if(!db.has(p))throw Object.assign(Error(),{name:'BlobNotFoundError'});const {data,time}=db.get(p);return {pathname:p,size:data.length,uploadedAt:new Date(time),etag:createHash('sha256').update(data).digest('hex')}};
globalThis.mock={
 head:async p=>stats(p),
 list:async ({prefix})=>({blobs:[...db.keys()].filter(k=>k.startsWith(prefix)).map(stats)}),
 get:async p=>db.has(p)?{stream:new Response(db.get(p).data).body}:null,
 put:async(p,b,o)=>{if(db.has(p)&&!o.allowOverwrite)throw Error('exists');db.set(p,{data:Buffer.from(b),time:Date.now()})},
 copy:async(p,to,o)=>{if(mock.fail)throw Error('failed');return mock.put(to,db.get(p).data,o)},
 del:async(paths,o)=>{for(const k of [paths].flat()){if(o?.ifMatch)assert.equal(o.ifMatch,stats(k).etag);db.delete(k)}}
};
registerHooks({resolve(s,c,next){if(s==='@vercel/blob')return {url:'data:text/javascript,export const {head,get,put,copy,list,del}=globalThis.mock;export class BlobNotFoundError extends Error{};export class BlobPreconditionFailedError extends Error{}',shortCircuit:true};return next(s,c)}});
const mod=p=>import(pathToFileURL(process.cwd()+'/'+p));
const v=await mod('lib/sn-vault.js');
const k='admin-worklog/entries/entry123.json',raw=JSON.stringify({title:'현장',id:'entry123',date:'2026-12-15'});
await mock.put(k,raw,{});
await mock.put('admin-users/entries/secret.json','private',{});
await mock.put('sn-field-v2/logs/daily/entry123/01log.json',JSON.stringify({entry:'entry123',actor:'test',photos:[{id:'a',type:'image/jpeg',size:6}]}),{});
for(const i of [1,0])await mock.put('sn-field-v2/parts/work/test/a/'+i,i?'def':'abc',{});
await mock.put('admin-receipts/v1/2026-12-15/entry123/xx.jpg','1234',{});
await mock.put('admin-receipts/v1/2026-12-15/outing/yy.jpg','12',{});
await mock.put('admin-receipt-values/v1/assignments.json',JSON.stringify({version:1,items:[{key:"2026-12-15/outing/yy.jpg",entry:"entry123"}],groups:[]}),{});
await mock.put('admin-receipt-usage/v1/2026-12.json','{}',{});
await mock.put('admin-receipt-usage/v1/2026-12-15/0000000001.json','{}',{});
await v.backup();await v.backup();
let z=await v.report(true,true);assert.equal(z.photos[0].bytes,12);assert.equal(z.snapshots.length,1);
mock.fail=true;await assert.rejects(v.recycle(k));assert.ok(db.has(k));mock.fail=false;
await v.recycle(k);assert.ok(!db.has(k));const first=(await v.report(true,true)).removed[0];assert.ok(first);
await mock.put(k,'{}',{});await assert.rejects(v.restore(first.id));await mock.del(k);await v.restore(first.id);assert.equal(db.get(k).data.toString(),raw);
await v.setLimit(1);assert.equal((await v.report(true,false)).limit,1);
const {default:api}=await mod('api/admin/storage.js');
const {createSessionToken,ADMIN_COOKIE_NAME}=await mod('lib/admin-auth.js');
process.env.ADMIN_USERNAME='test';process.env.ADMIN_PASSWORD_HASH='scrypt$test';process.env.ADMIN_SESSION_SECRET='x'.repeat(42);
const cookie=ADMIN_COOKIE_NAME+'='+createSessionToken('test',process.env.ADMIN_SESSION_SECRET);
for(const day of ['',v.dateKey()]){
 const chunks=[];const res=new Writable({write(b,enc,done){chunks.push(b);done()}});res.setHeader=()=>{};
 await api({method:'GET',query:{action:'zip',day},headers:{cookie}},res);
 const zip=Buffer.concat(chunks);
 assert.ok(zip.includes('admin-receipt-usage/v1/2026-12.json'));
 assert.ok(zip.includes('admin-receipt-usage/v1/2026-12-15/0000000001.json'));
 assert.ok(zip.includes('admin-receipt-values/v1/assignments.json'));
 assert.ok(zip.includes('abcdef'));assert.ok(zip.includes('a.jpg'));assert.ok(!zip.includes('admin-users/'));
}
const res={setHeader(){},end(){}};
await api({method:'GET',query:{action:'zip'},headers:{}},res);assert.equal(res.statusCode,401);
await v.recycle(k);const item=(await v.report(true,true)).removed[0];
const now=Date.now();Date.now=()=>now+31*86400000;await assert.rejects(v.restore(item.id));await v.backup();assert.equal((await v.report(true,true)).removed.length,0);
assert.ok(db.has('admin-users/entries/secret.json'));
console.log('snapshot, totals, recycle, conflict, retention, private zip and unauthorized checks passed');

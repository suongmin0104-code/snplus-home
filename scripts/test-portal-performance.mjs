import assert from "node:assert/strict";
import {setTimeout as delay} from "node:timers/promises";
import {listedRecord, mapLimited} from "../lib/portal-records.js";

const row = {pathname:"test/row.json", url:"https://a.invalid/test/row.json", etag:"one"};
let reads = 0;
const read = async () => ({version:++reads, fields:{photos:[]}});

// Concurrent readers only fetch once, and cannot change another user's view.
const [a,b] = await Promise.all([listedRecord(row,read), listedRecord(row,read)]);
a.fields.photos.push("local");
assert.deepEqual(b.fields.photos, []);
assert.equal((await listedRecord(row,read)).fields.photos.length, 0);
assert.equal(reads, 1);
assert.equal((await listedRecord({...row,etag:"two"},read)).version, 2);
assert.equal((await listedRecord({...row,url:"https://b.invalid/test/row.json"},read)).version, 3);
for(let n=0;n<2;n++)await listedRecord({...row,etag:""},read);
assert.equal(reads,5);
const bad={...row,etag:"retry"};
await assert.rejects(listedRecord(bad,()=>{throw Error("transient")}), /transient/);
assert.equal(await listedRecord(bad,()=>null), null);
assert.equal((await listedRecord(bad,read)).version, 6);
const realNow=Date.now;
try{
  Date.now=()=>realNow()+121000;
  assert.equal((await listedRecord(row,read)).version,7);
}finally{Date.now=realNow}

let active=0,peak=0;
const sequence=Array.from({length:83},(_,i)=>i);
const results=await mapLimited(sequence,async n=>{
  peak=Math.max(++active,peak);
  await delay(1+n%3);
  active--;
  return n;
},4);
assert.equal(peak,4);
assert.deepEqual(results,sequence);
assert.deepEqual(await mapLimited([],read),[]);
await assert.rejects(mapLimited([1,2],async()=>{throw Error("test")}),/test/);
console.log("Portal read isolation, revision, retry and concurrency checks passed.");

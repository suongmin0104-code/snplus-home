// Optional mobile UI check after npm run build. Requires Playwright with Chromium.
// Serve only build artifacts and fixtures. No staff session or remote server is used.
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try {
  const page=await browser.newPage({viewport:{width:360,height:740},isMobile:true,hasTouch:true,serviceWorkers:"block"});
  page.setDefaultTimeout(5000);
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  const rows=["", "식대", "공구비"].map((usage,i)=>({
    usage,usageRevision:"",key:"receipt-"+i,entry:"factory",date:"2026-12-18",
    amount:i*12000,author:"테스트",memo:"",canFill:i!==2
  }));
  const changes=[];
  await page.route("**/*",route=>{
    const req=route.request();
    const {origin,pathname,searchParams:q}=new URL(req.url());
    if(origin!=="https://portal.invalid")return route.abort();
    if(pathname==="/admin.html"||/^\/assets\/[\w.-]+\.(css|js)$/.test(pathname))
      return route.fulfill({body:readFileSync("dist"+pathname),contentType:pathname.endsWith(".js")?"text/javascript":pathname.endsWith(".css")?"text/css":"text/html"});
    if(pathname==="/api/admin/overview")
      return route.fulfill({json:{ok:true,user:{name:"테스트",role:"staff",permissions:["worklog","production"]}}});
    if(pathname==="/api/admin/worklog-photo"&&q.has("receipt")){
      if(req.method()==="POST"){
        const row=rows.find(r=>r.key===q.get("key"));
        if(!row?.canFill||q.get("usage")!=="1")return route.abort();
        const {usage,memo}=req.postDataJSON();
        changes.push([row.key,usage,memo]);
        Object.assign(row,{usage,memo,usageRevision:String(changes.length)});
        return route.fulfill({json:row});
      }
      if(q.has("key"))return route.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg"/>'});
      return route.fulfill({json:{ok:true,rows,total:36000,count:3,sites:[]}});
    }
    return route.fulfill({json:{ok:true,records:[],entries:[],rows:[]}});
  });
  await page.goto("https://portal.invalid/admin.html");
  await page.locator('[data-card-expense="factory"]').tap();
  const card=text=>page.locator(".receipt-card").filter({hasText:text});
  const editor=page.locator("#bill-usage-editor");
  const submit=editor.locator('[type="submit"]');
  const usage=editor.locator('[name="usage"]');
  const tapEdit=async (label,initial)=>{
    await card(label).locator(".receipt-controls button").filter({hasText:"사용내역"}).tap();
    await editor.waitFor();
    assert.equal(await page.locator("dialog[open]").count(),1);
    assert.equal(await usage.inputValue(),initial);
  };
  await tapEdit("사용내역 미입력","");
  const hotel=editor.getByRole("button",{name:"숙박",exact:true});
  await hotel.tap();
  await hotel.tap();
  assert.equal(await usage.inputValue(),"숙박");
  await submit.tap();
  await card("숙박").locator(".usage-saved").waitFor();
  await tapEdit("식대","식대");
  await usage.fill("장비 대여");
  await editor.locator('[name="memo"]').fill("공장");
  await submit.tap();
  await card("장비 대여").locator(".usage-label").tap();
  await editor.waitFor();
  assert.equal(await usage.inputValue(),"장비 대여");
  await editor.getByRole("button",{name:"취소"}).tap();
  await card("숙박").locator("img").tap();
  await page.locator(".usage-preview .usage-label").tap();
  await editor.waitFor();
  assert.equal(await usage.inputValue(),"숙박");
  await editor.getByRole("button",{name:"취소"}).tap();
  assert.equal(await card("공구비").locator("button").count(),0);
  assert.deepEqual(changes,[["receipt-0","숙박",""],["receipt-1","장비 대여","공장"]]);
  assert.deepEqual(errors,[]);
  console.log("Existing receipt input, editing, repeated taps, thumbnail, cancel and read-only access passed.");
} finally { await browser.close(); }

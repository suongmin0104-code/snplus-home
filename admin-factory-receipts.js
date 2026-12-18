import { todayKey } from "./admin-calendar-dates.js";
import { usageLabel } from "./admin-receipt-usage.js";

const won = value => value.toLocaleString("ko-KR")+"원";
const icon = '<i data-lucide="receipt-text"></i>';
const amountText = group => group.missing === group.count ? "금액 미입력" : won(group.total);
const describe = group => group.count+"장 · "+amountText(group)
  + (group.missing && group.missing < group.count ? " · 금액 미입력 "+group.missing+"장" : "");

// Only the card-use date determines the bucket. A receipt does not belong
// to a production job, even when several jobs cover the same day.
export function factoryMonth(rows, month) {
  const days = new Map();
  const result = { days, count:0, missing:0, total:0 };
  const seen = new Set();
  for (const row of rows) {
    if (row.entry !== "factory" || !row.date.startsWith(month+"-") || seen.has(row.key)) continue;
    seen.add(row.key);
    if (!days.has(row.date)) days.set(row.date,{ rows:[], count:0, missing:0, total:0 });
    const day = days.get(row.date);
    day.rows.push(row);
    for (const group of [day,result]) {
      group.count++;
      group.total+=row.amount;
      if (!row.amount) group.missing++;
    }
  }
  for (const day of days.values()) day.rows.sort((a,b)=>String(b.time||"").localeCompare(String(a.time||"")));
  return result;
}

export function setupFactoryReceipts(root, services, selectDate) {
  const { fetchJson, refreshIcons, openFactoryBills, canReadReceipts, escapeHtml:esc, preview, handleError } = services;
  const header = root.querySelector("#bill-factory");
  const grid = root.querySelector(".dept-grid");
  const monthList = document.createElement("details");
  monthList.className = "factory-month";
  root.querySelector(".dept-month").append(monthList);
  const daily = document.createElement("section");
  daily.className = "factory-day";
  daily.setAttribute("aria-label","공장 영수증 사용내역");
  root.querySelector(".dept-items").before(daily);
  let day="", month="", snapshot=null, request=0, pending=false, failed=false, updated=0;
  const open = key => openFactoryBills(day || todayKey(),key,day ? selectDate : undefined);
  header.onclick = () => open();

  function markDays() {
    for (const cell of grid.children) {
      const key=cell.dataset.day, group=snapshot?.days.get(key);
      cell.querySelector(".factory-mark")?.remove();
      cell.removeAttribute("aria-describedby");
      if (!group) continue;
      const badge=document.createElement("span");
      badge.className="factory-mark";
      badge.id="factory-bill-"+key;
      badge.title="공장 영수증 "+describe(group);
      badge.setAttribute("aria-label",badge.title);
      badge.innerHTML=icon+group.count+"장";
      cell.setAttribute("aria-describedby",badge.id);
      cell.append(badge);
    }
    refreshIcons(grid);
  }

  function monthBreakdown() {
    monthList.hidden=!snapshot?.count;
    if (monthList.hidden) {monthList.replaceChildren();return}
    const list = [...snapshot.days].sort(([a],[b])=>a.localeCompare(b)).map(([key,group])=>{
      const names = [...new Set(group.rows.map(r=>r.usage===undefined?"사용내역 조회 실패":usageLabel(r.usage)))];
      return `<button type="button" data-receipt-day="${esc(key)}" aria-pressed="${key===day}">
        <b>${Number(key.slice(-2))}일</b><span>${esc(names.join(" · "))}</span>
        <span>${group.count}장 · ${amountText(group)}${group.missing && group.missing<group.count?`<small>미입력 ${group.missing}장</small>`:""}</span></button>`;
    });
    monthList.innerHTML=`<summary title="날짜별 사용내역 보기"><span>${Number(month.slice(-2))}월 공장 영수증 ${snapshot.count}장</span>
      <b>${amountText(snapshot)}</b></summary>
      <div>${snapshot.missing?`<p>금액 미입력 ${snapshot.missing}장 · 입력된 금액만 합산합니다.</p>`:""}${list.join("")}</div>`;
  }

  function showDay() {
    const group=snapshot?.days.get(day);
    const summary = snapshot ? "공장 영수증 "+(group?.count||0)+"장" : "공장 영수증";
    const title=group ? amountText(group) : "+ 등록";
    const content = [`<button type="button" class="factory-open" data-receipt-open>
      <span>${icon}${summary}</span><b>${title}</b><i data-lucide="chevron-right"></i></button>`];
    if (failed || snapshot?.usageAvailable===false) {
      content.push(`<button type="button" class="factory-retry" data-receipt-retry>
        ${failed ? "공장 영수증 조회 실패" : "사용내역 조회 실패"} · 다시 불러오기</button>`);
    } else if (!snapshot) content.push("<p>영수증 조회 중…</p>");
    if (group) {
      if (group.missing && group.missing<group.count) content.push(`<p>금액 미입력 ${group.missing}장 · 입력된 금액만 합산합니다.</p>`);
      const bills=group.rows.map((row,index)=>{
        const usage=row.usagePending?"사용내역 저장 필요":row.usage===undefined?"사용내역 조회 실패":usageLabel(row.usage);
        const note=[row.memo,row.author].filter(Boolean).join(" · ");
        return `<button type="button" class="factory-item" data-receipt-index="${index}">
          <span>${esc(usage)}</span><b>${row.amount?won(row.amount):"금액 미입력"}</b>
          ${note?`<small>${esc(note)}</small>`:""}</button>`;
      });
      content.push(...bills.slice(0,3));
      if (bills.length>3) content.push(`<details><summary>나머지 ${bills.length-3}장 보기</summary>${bills.slice(3).join("")}</details>`);
    }
    const keepOpen = daily.dataset.cardDay===day && daily.querySelector("details")?.open;
    daily.dataset.cardDay=day;
    daily.innerHTML=content.join("");
    if (keepOpen && daily.querySelector("details")) daily.querySelector("details").open=true;
    refreshIcons(daily);
  }

  function paint() {
    if (!day) return;
    markDays();
    monthBreakdown();
    showDay();
  }

  async function reload() {
    if (!day || pending || !root.classList.contains("is-active")) return;
    const id=++request;
    pending=true;
    try {
      const data=preview() ? {rows:[]} : await fetchJson("/api/admin/worklog-photo?receipt=1&month="+month+"&entryId=factory");
      if (id!==request) return;
      snapshot=factoryMonth(data.rows,month);
      snapshot.usageAvailable=data.usageAvailable!==false;
      failed=false;
    } catch (error) {
      if (id!==request) return;
      snapshot=null;
      failed=true;
      if ([401,403].includes(error.status)) handleError(error,"영수증을 조회할 수 없습니다.");
    } finally {
      if (id===request) {
        pending=false;
        updated=Date.now();
        paint();
      }
    }
  }

  function reset() {
    request++;
    month=day="";snapshot=null;pending=failed=false;updated=0;
    monthList.open=false;monthList.hidden=daily.hidden=true;
    monthList.replaceChildren();daily.replaceChildren();
    markDays();
  }
  monthList.addEventListener("click",event=>{
    const key=event.target.closest("[data-receipt-day]")?.dataset.receiptDay;
    if (!key) return;
    monthList.open=false;
    selectDate(key);
  });
  daily.addEventListener("click",event=>{
    const button=event.target.closest("button");
    if (!button) return;
    if (button.hasAttribute("data-receipt-retry")) return reload();
    const key=snapshot?.days.get(day)?.rows[button.dataset.receiptIndex]?.key;
    open(key);
  });
  return {
    render(selected,full) {
      header.hidden=!canReadReceipts();
      if (header.hidden) return reset();
      daily.hidden=full;
      if (full) {day="";return}
      if (day!==selected) monthList.open=false;
      if (month!==selected.slice(0,7)) {
        reset();
        month=selected.slice(0,7);
        daily.hidden=false;
      }
      day=selected;
      paint();
      if (!updated || Date.now()-updated>=30000) reload();
    },
    saved(row) {
      if (!month || !row.date.startsWith(month+"-")) return;
      // Invalidate any request started before this edit. A complete snapshot
      // can be updated directly, without a second monthly read after each save.
      const refresh = pending || !snapshot?.usageAvailable;
      request++;pending=false;
      if (snapshot) {
        const rows=[...snapshot.days.values()].flatMap(bucket=>bucket.rows);
        snapshot={...factoryMonth([{...row},...rows],month),usageAvailable:snapshot.usageAvailable};
        paint();
      }
      if (refresh) {updated=0;reload()}
    },
    reload,
    reset
  };
}

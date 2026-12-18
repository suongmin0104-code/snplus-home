import { addDays, dateKey, holidayName, parseDate, todayKey } from "./admin-calendar-dates.js";
import { setupFactoryReceipts } from "./admin-factory-receipts.js";

const endOf = entry => entry.endDate || entry.date;
const covers = (entry, day) => entry.date <= day && day <= endOf(entry);
const weekday = "일월화수목금토";
const dayLabel = key => {
  const date = parseDate(key);
  return `${date.getMonth()+1}월 ${date.getDate()}일 (${weekday[date.getDay()]})`;
};

// Only expand dates in the current grid. A job contributes once to each month's total.
export function monthView(selected, entries) {
  const first = parseDate(selected);
  first.setDate(1);
  const last = new Date(first.getFullYear(), first.getMonth()+1, 0);
  const from = dateKey(first), to = dateKey(last);
  const start = addDays(from, -first.getDay());
  const count = Math.ceil((first.getDay()+last.getDate())/7)*7;
  const days = Array.from({length:count}, (_,i)=>({key:addDays(start,i),items:[]}));
  const epoch = Date.parse(start);
  for (const item of entries) {
    const left = Math.max(0,(Date.parse(item.date)-epoch)/86400000);
    const right = Math.min(count-1,(Date.parse(endOf(item))-epoch)/86400000);
    for (let i=left;i<=right;i++) days[i].items.push(item);
  }
  return { from, to, days, entries:entries.filter(row=>row.date<=to && endOf(row)>=from) };
}

export function setupDepartmentCalendar(type, services) {
  const { fetchJson, showToast, refreshIcons, handleError, newId, escapeHtml:esc, loader, preview } = services;
  const factory = type === "production";
  const title = factory ? "공장 생산" : "사무실";
  const noun = factory ? "생산일보" : "사무실 일정";
  const status = factory ? ["생산중","생산완료"] : ["미완료","완료"];
  const doneField = factory ? "shipped" : "done";
  const complete = row => !!row[doneField];
  const api = "/api/admin/operations?type=" + type;
  const root = document.querySelector(`[data-module-view="${type}"]`);
  root.append(document.getElementById("dept-calendar-template").content.cloneNode(true));
  const find = selector => root.querySelector(selector);
  const grid = find(".dept-grid"), items = find(".dept-items"), agenda = find(".dept-agenda");
  const receipts = factory ? setupFactoryReceipts(root,services,selectDate) : null;
  if (factory) find("[data-add-day]").lastChild.textContent="생산일보";
  const notice = find(".dept-notice"), search = find(".dept-search");
  const dialog = document.querySelector(`[data-${type}-dialog]`);
  const form = dialog.querySelector("form"), fields = form.elements;
  const remove = form.querySelector(`[data-${type}-delete]`), submit = form.querySelector('[type="submit"]');
  const errorBox = document.createElement("div");
  errorBox.className = "dept-error";
  errorBox.setAttribute("role","alert");
  form.querySelector(".operation-form-body").append(errorBox);
  search.placeholder = factory ? "작업명, 도면번호, 작업자 검색" : "제목, 담당자, 장소 검색";
  search.setAttribute("aria-label",search.placeholder);
  grid.setAttribute("aria-label",title+" 월간 달력");
  grid.setAttribute(`data-${type}-calendar`,"");
  items.setAttribute(`data-${type}-list`,"");
  find('[data-state="open"] span').textContent = status[0];
  find('[data-state="done"] span').textContent = status[1];
  refreshIcons(root);

  let rows = [], selected = todayKey(), mode = "calendar", filter = "all";
  let loaded = false, editing = null, busy = false, generation = 0, refreshed = 0;
  const matches = row => filter === "all" || complete(row) === (filter === "done");
  const ordered = (a,b) => Number(complete(a))-Number(complete(b))
    || (a.time||"").localeCompare(b.time||"") || a.title.localeCompare(b.title,"ko");

  function renderDay({key,items:entries},month,today) {
    const holiday = holidayName(key);
    const day = parseDate(key);
    const done = entries.filter(complete).length, open = entries.length-done;
    const classes = ["dept-day"];
    if (!key.startsWith(month)) classes.push("outside");
    if (holiday) classes.push("holiday");
    const detail = entries.slice(0,2).map(row =>
      `<span class="dept-line ${complete(row)?"done":""}">${esc([row.time,row.title].filter(Boolean).join(" "))}</span>`).join("");
    const flags = (open?'<i></i>':'') + (done?'<i class="done"></i>':'');
    const label = [day.getFullYear()+"년",dayLabel(key),holiday,today===key?"오늘":"",
      entries.length ? [open?status[0]+" "+open+"건":"",done?status[1]+" "+done+"건":""].filter(Boolean).join(", ") : "일정 없음"
    ].filter(Boolean).join(" ");
    return `<button type="button" class="${classes.join(" ")}" data-day="${key}" aria-label="${esc(label)}"
      aria-pressed="${selected===key}" ${today===key?'aria-current="date"':""}>
      <span class="dept-number">${day.getDate()}</span>
      ${holiday?`<small class="dept-holiday">${esc(holiday)}</small>`:""}
      ${entries.length?`<span class="dept-dots">${flags}${entries.length}건</span>`:""}
      ${detail}${entries.length>2?`<small class="dept-more">+${entries.length-2}건</small>`:""}
    </button>`;
  }

  function card(row) {
    const done = complete(row);
    const period = row.date === endOf(row) ? row.date : row.date+" ~ "+endOf(row);
    const info = [
      row.drawingNumber && "도면 "+row.drawingNumber,
      row.workers && (factory?"작업자 ":"담당자 ")+row.workers,
      row.location && "장소 "+row.location
    ].filter(Boolean);
    const heading = [!factory && row.category, row.time].filter(Boolean).join(" · ");
    return `<article class="dept-card ${done?"done":""}">
      <button type="button" data-${type}-edit="${esc(row.id)}" aria-label="${esc(row.title)} 수정">
        <span class="dept-meta"><em>${status[Number(done)]}</em>${esc(heading)}<i data-lucide="pencil"></i></span>
        <strong>${esc(row.title)}</strong>
        ${row.date!==endOf(row)||mode==="list"?`<span class="dept-period">${esc(period)}</span>`:""}
        ${info.length?`<span class="dept-info">${esc(info.join(" · "))}</span>`:""}
        ${row.memo?`<span class="dept-memo">${esc(row.memo)}</span>`:""}
      </button>
      ${mode==="list"?`<button type="button" class="dept-locate" data-locate="${row.date}">달력에서 보기</button>`:""}
    </article>`;
  }

  function renderAgenda() {
    const full = mode === "list";
    const query = full ? search.value.trim().toLocaleLowerCase("ko") : "";
    const visible = rows.filter(row=>matches(row) && (full || covers(row,selected)) && (!query ||
      [row.title,row.drawingNumber,row.workers,row.category,row.location,row.memo,row.date]
        .filter(Boolean).join(" ").toLocaleLowerCase("ko").includes(query)));
    visible.sort((a,b)=>(full?b.date.localeCompare(a.date):0)||ordered(a,b));
    const count=loaded?" · "+visible.length+"건":"";
    find(".dept-agenda-head h2").textContent = (full ? (factory?"전체 생산일보":"사무실 전체 일정") : dayLabel(selected))
      + (factory&&!full?"":count);
    let html = visible.map(card).join("");
    if (!html && loaded) {
      const next = !full && rows.filter(row=>matches(row)&&row.date>selected).sort((a,b)=>a.date.localeCompare(b.date)||ordered(a,b))[0];
      html = `<div class="dept-empty"><i data-lucide="${factory?"factory":"calendar-days"}"></i>
        <strong>${full||filter!=="all"?"조건에 맞는 일정이 없습니다.":factory?"이날은 등록된 생산일보가 없습니다.":"이날은 등록된 일정이 없습니다."}</strong>
        ${next?`<button type="button" data-locate="${next.date}">다음 일정 · ${esc(dayLabel(next.date))}<br>${esc(next.title)}</button>`:""}
      </div>`;
    }
    items.innerHTML = (factory&&!full?'<h3 class="factory-jobs">생산일보'+count+'</h3>':"")+html;
    refreshIcons(items);
  }

  function render(resetting=false) {
    const full = mode === "list", today = todayKey();
    const view = full ? null : monthView(selected,rows);
    const scope = full ? rows : view.entries;
    const done = scope.filter(complete).length;
    const stats = {all:scope.length, open:scope.length-done, done};
    root.querySelectorAll("[data-state]").forEach(button=>{
      button.setAttribute("aria-pressed", String(button.dataset.state===filter));
      button.querySelector("b").textContent = loaded ? stats[button.dataset.state] : "";
    });
    root.querySelectorAll("[data-view]").forEach(button=>button.setAttribute("aria-pressed",String(button.dataset.view===mode)));
    find(".dept-month").hidden = full;
    find(".dept-layout").classList.toggle("is-list",full);
    find("[data-add-day]").hidden = full;
    search.hidden = !full;
    if (!full) {
      const date = parseDate(selected);
      find(".dept-month-head h2").textContent = date.getFullYear()+"년 "+(date.getMonth()+1)+"월";
      find("[data-today]").textContent = "오늘"+(loaded?" "+rows.filter(row=>covers(row,today)).length+"건":"");
      grid.innerHTML = view.days.map(day=>renderDay({
        key:day.key,items:day.items.filter(matches).sort(ordered)
      },selected.slice(0,7),today)).join("");
      find(".dept-caption").innerHTML = `<span><i></i>${status[0]}</span><span><i class="done"></i>${status[1]}</span><span><i class="red"></i>공휴일</span>`
        + (receipts&&services.canReadReceipts()?'<span class="factory-key"><i data-lucide="receipt-text"></i>영수증</span>':"");
      if (receipts) refreshIcons(find(".dept-caption"));
    }
    if (!resetting) receipts?.render(selected,full);
    renderAgenda();
  }

  function selectDate(day,focus=false) {
    selected = day;
    mode = "calendar";
    render();
    const cell = grid.querySelector(`[data-day="${day}"]`);
    if (focus) cell?.focus({preventScroll:true});
    if (receipts && find(".factory-item") && !document.querySelector("#sn-bills[open]")) {
      find(".factory-day").scrollIntoView({block:"nearest"});
      return;
    }
    if (window.matchMedia("(max-width: 900px)").matches && agenda.getBoundingClientRect().top>window.innerHeight-195) {
      const move = Math.min(Math.max(0,cell.getBoundingClientRect().top-95),agenda.getBoundingClientRect().top-window.innerHeight+235);
      if (move>0) window.scrollBy({top:move,behavior:"instant"});
    }
  }

  function message(text,retry=false) {
    notice.replaceChildren(text);
    notice.hidden = !text;
    if (retry) {
      const button=document.createElement("button");
      button.type="button";button.textContent="다시 불러오기";button.onclick=reload;
      notice.append(button);
    }
  }
  function reload() {
    if (busy) return Promise.resolve(false);
    receipts?.reload();
    if (!loaded) message("일정을 불러오는 중…");
    return loader.run({
      load:()=> {
        const samples=preview();
        return samples ? Promise.resolve({entries:samples}) : fetchJson(api);
      },
      apply:payload=>{
        const focused = document.activeElement?.dataset.day;
        rows=payload.entries;
        loaded=true;refreshed=Date.now();message("");
        render();
        if (focused && root.classList.contains("is-active")) grid.querySelector(`[data-day="${focused}"]`)?.focus({preventScroll:true});
      },
      onError:error=>{
        message(loaded?"새로고침 실패 · 이전 일정을 표시합니다.":"일정을 불러오지 못했습니다.",true);
        handleError(error,"일정을 불러오지 못했습니다.");
      }
    });
  }

  const start=fields.namedItem("date"),end=fields.namedItem("endDate");
  start.onchange=()=>{
    if (end.value===end.min || end.value<start.value) end.value=start.value;
    end.min=start.value;
  };
  function edit(row=null) {
    if (busy) return;
    editing=row;
    form.reset();
    const value=row||{id:newId(type),date:mode==="list"?todayKey():selected};
    for (const field of form.elements) {
      if (!field.name || value[field.name]===undefined) continue;
      if (field.type==="checkbox") field.checked=!!value[field.name];
      else field.value=value[field.name]??"";
    }
    end.min=start.value;end.value=endOf(value);
    form.querySelector("h2").textContent=noun+(row?" 수정":" 등록");
    remove.hidden=!row||!!preview();
    errorBox.textContent="";
    dialog.showModal();
    form.scrollTop=0;
    fields.namedItem("title").focus({preventScroll:true});
  }
  function lock(on) {
    busy=on;
    for (const field of form.elements) field.disabled=on;
    submit.querySelector("span").textContent=on?"처리 중":"저장";
  }
  async function change(deleting) {
    if (busy || (deleting&&!editing)) return;
    if (preview()) {showToast("로그인 후 등록할 수 있습니다.");return}
    if (deleting && !confirm(factory?"이 생산일보를 삭제할까요?":"이 사무실 일정을 삭제할까요?")) return;
    const token=generation;
    const payload={...Object.fromEntries(new FormData(form)),type,revision:editing?.updatedAt||"",
      [doneField]:fields.namedItem(doneField).checked};
    if (!deleting && !payload.title.trim()) {fields.namedItem("title").focus();errorBox.textContent="제목을 입력해 주세요.";return}
    lock(true);errorBox.textContent="";
    loader.invalidate();
    try {
      const result=deleting
        ? await fetchJson(api+"&id="+encodeURIComponent(payload.id)+"&revision="+encodeURIComponent(payload.revision),{method:"DELETE"})
        : await fetchJson(api,{method:"POST",body:JSON.stringify(payload)});
      if (token!==generation) return;
      if (!deleting && !result.entry) throw Error("저장 결과를 확인해 주세요.");
      rows=rows.filter(row=>row.id!==payload.id);
      if (!deleting) {
        rows.push(result.entry);
        if (!matches(result.entry)) filter="all";
        if (!covers(result.entry,selected)) selected=result.entry.date;
        if (!editing) mode="calendar";
        search.value="";
      }
      dialog.close();
      message("");
      render();
      showToast(deleting?"삭제했습니다.":"저장했습니다.");
    } catch (error) {
      if (token!==generation) return;
      errorBox.textContent=error.message;
      errorBox.scrollIntoView({block:"nearest"});
      if (error.status===409) refreshed=0;
      if ([401,403].includes(error.status)) handleError(error,"저장할 수 없습니다.");
    } finally {
      if (token===generation) {
        lock(false);
        if (!loaded||!refreshed) reload();
      }
    }
  }
  form.onsubmit=e=>{e.preventDefault();change(false)};
  remove.onclick=()=>change(true);
  dialog.oncancel=e=>{if(busy)e.preventDefault()};
  form.querySelectorAll(`[data-${type}-close]`).forEach(button=>button.onclick=()=>{if(!busy)dialog.close()});
  root.querySelector("[data-operation-new]").onclick=find("[data-add-day]").onclick=()=>edit();
  root.querySelectorAll("[data-view]").forEach(button=>button.onclick=()=>{
    mode=button.dataset.view;
    render();
  });
  root.querySelectorAll("[data-state]").forEach(button=>button.onclick=()=>{
    filter=button.dataset.state;
    render();
  });
  root.querySelectorAll("[data-step]").forEach(button=>button.onclick=()=>{
    const first=parseDate(selected);first.setDate(1);
    first.setMonth(first.getMonth()+Number(button.dataset.step));
    const month=dateKey(first).slice(0,7),today=todayKey();
    selected=today.startsWith(month)?today:dateKey(first);
    render();
  });
  find("[data-today]").onclick=()=>selectDate(todayKey());
  grid.onclick=event=>{
    const day=event.target.closest("[data-day]")?.dataset.day;
    if (day) selectDate(day,true);
  };
  search.oninput=renderAgenda;
  items.onclick=event=>{
    const button=event.target.closest("button");
    if (!button) return;
    if (button.dataset.locate) {
      selectDate(button.dataset.locate,true);
      find(".dept-month").scrollIntoView({block:"nearest"});
      return;
    }
    const id=button.getAttribute(`data-${type}-edit`);
    const row=rows.find(entry=>entry.id===id);
    if(row)edit(row);
  };
  function refreshIfVisible() {
    if (root.classList.contains("is-active")&&!document.hidden&&!dialog.open&&!busy&&Date.now()-refreshed>=30000) reload();
  }
  document.addEventListener("visibilitychange",refreshIfVisible);
  setInterval(refreshIfVisible,60000);
  return {
    activate(){
      render();
      if (!loaded||Date.now()-refreshed>=30000) return reload();
      return true;
    },
    reload,
    receiptSaved(row){receipts?.saved(row)},
    reset(){
      generation++;loader.invalidate();lock(false);
      if(dialog.open)dialog.close();
      form.reset();editing=null;search.value="";
      selected=todayKey();filter="all";mode="calendar";refreshed=0;loaded=false;rows=[];
      message("");errorBox.textContent="";receipts?.reset();render(true);
    }
  };
}

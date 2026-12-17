import {setupTeamCalendar} from "./admin-team-calendar.js";
import {usageFields,usageGroups,usageLabel,usageSummary} from "./admin-receipt-usage.js";
function roster(e,d){
  return e?.workersByDay?.[d]??e?.workers??"";
}
function assignedDuring(e,from,to,name){
  let d=firstWork(e,from,to);
  while(d){
    if(roster(e,d).includes(name))return true;
    if(!Object.hasOwn(e.workersByDay||{},d)&&!(e.workers||"").includes(name))
      return Object.keys(e.workersByDay||{}).some(k=>k>d&&k<=to&&spans(e,k)&&roster(e,k).includes(name));
    if(d>=to||d>=(e.endDate||e.date))break;
    d=firstWork(e,addDays(d,1),to);
  }
  return false;
}
function firstWork(e,from=e.date,to=e.endDate||e.date){
  let d=from>e.date?from:e.date;
  const end=to<(e.endDate||e.date)?to:(e.endDate||e.date);
  if(d>end)return "";
  if(!e.excludedDates?.length)return d;
  const skip=new Set(e.excludedDates);
  while(d<=end){
    if(!skip.has(d))return d;
    if(d===end)break;
    d=new Date(Date.parse(d)+86400000).toISOString().slice(0,10);
  }
  return "";
}
function clientOf(entry) {
  if (typeof entry.directClient === "string") return entry.directClient;
  const raw=(entry.site||"").trim();
  const names=[...new Set((raw.match(/삼신기업|현빈개발|미경산업|에스앤/g)||[]))];
  if(names.length===1) return names[0];
  if(names.length>1) return "복수 거래처";
  return raw==="삼신"?"삼신기업":raw==="현빈"?"현빈개발":"";
}
function spans(entry,key) {
  return !entry.excludedDates?.includes(key) && entry.date<=key && key<=(entry.endDate||entry.date);
}
function inMonth(entry,month) {
  return !!firstWork(entry,month+"-01",month+"-31");
}

const MAX_UPLOAD_BYTES = 1.8 * 1024 * 1024;

function pad(value) {
  return String(value).padStart(2, "0");
}

function dateKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function parseDate(value) {
  const [year, month, day] = String(value).split("-").map(Number);
  return new Date(year, month - 1, day);
}

function todayKey() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function teamColorAttribute(color) {
  return color ? ` data-team-color="${escapeHtml(color)}"` : "";
}

function newId() {
  return globalThis.crypto?.randomUUID?.() || `work-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function photoUrl(photo) {
  return photo.previewUrl || `/api/admin/worklog-photo?path=${encodeURIComponent(photo.path)}`;
}

function addDays(value, amount) {
  const date = parseDate(value);
  date.setDate(date.getDate() + amount);
  return dateKey(date);
}

// Holiday labels are informational until the user explicitly excludes dates.
// Korean lunar dates converted with KoreanLunarCalendar (설날, 부처님오신날, 추석).
const lunarDates = {
  2024:["02-10","05-15","09-17"], 2025:["01-29","05-05","10-06"],
  2026:["02-17","05-24","09-25"], 2027:["02-07","05-13","09-15"],
  2028:["01-27","05-02","10-03"], 2029:["02-13","05-20","09-22"],
  2030:["02-03","05-09","09-12"], 2031:["01-23","05-28","10-01"],
  2032:["02-11","05-16","09-19"], 2033:["01-31","05-06","09-08"],
  2034:["02-19","05-25","09-27"], 2035:["02-08","05-15","09-16"]
};
const holidayYears = new Map();
function holidayName(key) {
  const year = Number(key.slice(0,4));
  if (holidayYears.has(year)) return holidayYears.get(year).get(key) || "";
  const days = new Map(), substitutes = new Set();
  const day = md => year + "-" + md;
  function mark(date, name, rule = "") {
    const weekday = parseDate(date).getDay();
    const existing = days.get(date);
    if (rule && (weekday === 0 || (rule === "weekend" && weekday === 6) || (existing && weekday !== 6))) {
      substitutes.add(date);
    }
    days.set(date, existing ? existing + "·" + name : name);
  }
  mark(day("01-01"),"신정");
  mark(day("06-06"),"현충일");
  const fixed = {"03-01":"삼일절","05-05":"어린이날","08-15":"광복절","10-03":"개천절","10-09":"한글날","12-25":"크리스마스"};
  if (year >= 2026) Object.assign(fixed, {"05-01":"노동절","07-17":"제헌절"});
  for (const [md,name] of Object.entries(fixed)) mark(day(md),name,"weekend");
  if (lunarDates[year]) {
    const [seol,buddha,chuseok] = lunarDates[year];
    mark(day(buddha),"부처님오신날","weekend");
    for (const [md,name] of [[seol,"설날"],[chuseok,"추석"]]) {
      for (const n of [-1,0,1]) mark(addDays(day(md),n), n ? (name==="설날"?"설 연휴":"추석 연휴") : name,"sunday");
    }
  }
  const special = {"2024-04-10":"총선","2024-10-01":"임시공휴일","2025-01-27":"임시공휴일","2025-06-03":"대선","2026-06-03":"지방선거"};
  for (const [date,name] of Object.entries(special)) if (date.startsWith(year+"-")) mark(date,name);
  for (const date of [...substitutes].sort()) {
    let next = addDays(date,1);
    while (days.has(next) || [0,6].includes(parseDate(next).getDay())) next = addDays(next,1);
    mark(next,"대체공휴일");
  }
  holidayYears.set(year,days);
  return days.get(key) || "";
}

function previewEntries() {
  const today = todayKey();
  return [
    {
      id: "preview-field-install",
      title: "디자인난간 현장 설치",
      date: today,
      category: "field",
      site: "화성시 현장",
      workers: "시공팀 3명",
      description: "기초 위치 확인 후 난간 설치와 수평 점검을 진행합니다.",
      photos: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    },
    {
      id: "preview-delivery-plan",
      title: "볼라드 납품 일정 확인",
      date: addDays(today, 1),
      category: "delivery",
      site: "부천 납품 현장",
      workers: "영업1팀",
      description: "현장 진입로와 하차 위치를 담당자와 최종 확인합니다.",
      photos: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    },
    {
      id: "preview-inspection-done",
      title: "교량난간 설치 상태 점검",
      date: addDays(today, -1),
      category: "inspection",
      site: "김포 교량 현장",
      workers: "백명욱 외 1명",
      description: "체결 상태와 마감 도장을 확인했습니다.",
      photos: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }
  ];
}

export function setupWorklog({ fetchJson, showToast, onUnauthorized, refreshIcons }) {
  const calendar = document.querySelector("[data-worklog-calendar]");
  const list = document.querySelector("[data-worklog-list]");
  const monthLabel = document.querySelector("[data-worklog-month-label]");
  const selectedLabel = document.querySelector("[data-worklog-selected-label]");
  const dialog = document.querySelector("[data-worklog-dialog]");
  const form = document.querySelector("[data-worklog-form]");
  const photoInput = document.querySelector("[data-worklog-photo-input]");
  const photoGrid = document.querySelector("[data-worklog-photo-grid]");
  const submitButton = document.querySelector("[data-worklog-submit]");
  const deleteButton = document.querySelector("[data-worklog-delete]");

  if (!calendar || !list || !dialog || !form) {
    return { activate() {}, reload() {}, enablePreview() {}, reset() {} };
  }

  const today = parseDate(todayKey());
  const state = {
    entries: [],
    selectedDate: dateKey(today),
    visibleMonth: new Date(today.getFullYear(), today.getMonth(), 1),
    loaded: false,
    loading: false,
    preview: false,
    formPhotos: [],
    pendingPhotos: [],
    loadRequest: 0
  };

  const filter=document.querySelector("#sn-filter");
  const clientName=e=>clientOf(e)||"거래처 미지정";
  const projectFilter=document.querySelector("#project-select");
  const projects=()=>[...new Map(state.entries.filter(x=>x.projectId).map(x=>[x.projectId,x.projectName])).entries()];
  const projectOptions=()=>projects().map(([id,name])=>new Option(name+" · "+id.slice(0,8),id));
  const teams=setupTeamCalendar(fetchJson,()=>{if(state.loaded||teams.dedicated)render()},onUnauthorized);
  const calendarRows=()=>[...(teams.company()?state.entries:[]),...teams.entries()];
  const matches=e=>teams.dedicated?!!e.team:(!filter.value||clientName(e)===filter.value)&&(!projectFilter.value||projectFilter.value===e.projectId);
  projectFilter.onchange=()=>{filter.value="";render();document.querySelector("#project-chart").open=!!projectFilter.value};
  let orders=[],absences=[];
  const chart=document.querySelector("#project-chart");
  chart.addEventListener("toggle",()=>drawChart());
  let chartRows=new Map(),chartMonth="";
  function drawChart(){
    const month=dateKey(state.visibleMonth).slice(0,7);
    const items=state.entries.filter(e=>matches(e)&&(projectFilter.value||inMonth(e,month)));
    const byId=new Map(items.map(e=>[e.id,e]));
    let first,last;
    if(chart.open)for(const item of items){
      const end=item.endDate||item.date;
      if(!first||item.date<first)first=item.date;
      if(!last||end>last)last=end;
    }
    const done=items.filter(e=>e.progress==="완료").length;
    chart.querySelector("summary").textContent=(projectFilter.value?"전체 공정표":"월간 공정표")+" · "+done+"/"+items.length+"건 완료"+(items.length?" · "+Math.round(done*100/items.length)+"%":"");
    const box=chart.querySelector("div");box.replaceChildren();
    if(chart.open)for(const item of items){
      const b=document.createElement("button");
      b.type="button";b.textContent=[item.phase,item.title,item.progress].filter(Boolean).join(" · ");
      const pre=byId.get(item.beforeId);
      const info=document.createElement("small");
      info.textContent=[item.date+" ~ "+(item.endDate||item.date),spans(item,state.selectedDate)?roster(item,state.selectedDate):item.workers,pre&&"선행 "+pre.title,pre&&(pre.endDate||pre.date)>item.date&&"일정 검토 필요"].filter(Boolean).join(" · ");
      const bar=document.createElement("i"),span=Date.parse(last)-Date.parse(first)+86400000;
      bar.style.marginLeft=(Date.parse(item.date)-Date.parse(first))*100/span+"%";
      bar.style.width=(Date.parse(item.endDate||item.date)-Date.parse(item.date)+86400000)*100/span+"%";
      if(item.progress==="지연")bar.style.background="#bd4c22";
      if(item.excludedDates?.length){
        info.textContent+=" · "+item.excludedDates.length+"일 제외";
        const n=1+(Date.parse(item.endDate)-Date.parse(item.date))/86400000;
        const gaps=item.excludedDates.map(d=>{const x=(Date.parse(d)-Date.parse(item.date))/86400000;return "#000 "+100*x/n+"%,transparent "+100*x/n+"% "+100*(x+1)/n+"%,#000 "+100*(x+1)/n+"%"});
        bar.style.maskImage="linear-gradient(to right,"+gaps.join(",")+")";
      }
      if(spans(item,state.selectedDate))b.className="chosen";
      b.append(info,bar);b.onclick=()=>{if(!spans(item,state.selectedDate))state.selectedDate=firstWork(item);state.visibleMonth=parseDate(state.selectedDate);state.visibleMonth.setDate(1);render();openForm(item)};
      box.append(b);
    }
    chartRows=byId;chartMonth=month;
    drawAlerts();
  }
  function drawAlerts(){
    const byId=chartRows, month=chartMonth;
    const notices=document.querySelector("#field-alerts");notices.replaceChildren();
    function notify(message){const el=document.createElement("p");el.textContent=message;notices.append(el)}
    if(leaveFailed)notify("휴가 현황을 새로 확인하지 못했습니다.");
    const onLeave=absences.filter(x=>x.kind==="leave"&&x.day<=state.selectedDate&&x.end>=state.selectedDate);
    const assignments=onLeave.length?entriesForSelectedDate():[];
    for(const r of onLeave){
      const review=absences.some(x=>x.kind==="review"&&x.parent===r.id);
      const conflicts=assignments.filter(e=>roster(e,state.selectedDate).split(/[,、·;\s]+/).includes(r.name));
      const row=document.createElement("p");
      row.className="sn-away";
      row.textContent=r.name+" · "+leaveType(r)+" ("+(review?"확인":"신청")+")";
      notices.append(row);
      if(conflicts.length)notify("배정 확인 · "+r.name+" · "+conflicts.map(e=>e.title).join(", "));
    }
    const latestByOrder=new Map();
    for(const row of orders)if(row.parent&&!latestByOrder.has(row.parent))latestByOrder.set(row.parent,row);

    for(const r of orders.filter(x=>x.kind==="order")){
      const latest=latestByOrder.get(r.id);
      const linked=byId.get(r.entry);
      if(!latest||latest.kind!=="reply"||(!linked&&(projectFilter.value||filter.value||!inMonth({date:latest.day},month))))continue;
      notify([r.vendor,linked?.title,"입고 예정 "+latest.day,latest.day!==r.day?"요청일 "+r.day+"에서 변경 · 후속 일정 검토":""].filter(Boolean).join(" · "));
    }
  }
  const groupBox=document.querySelector("#sn-groups");
  const clientPanel=document.querySelector("#sn-by-client");
  clientPanel.addEventListener("toggle",()=>{if(clientPanel.open)renderClients()});
  let optionSource=null;
  function syncFilterOptions(){
    if(optionSource===state.entries)return;
    optionSource=state.entries;
    const selectedProject=projectFilter.value;
    projectFilter.replaceChildren(new Option("전체 프로젝트",""),...projectOptions());
    projectFilter.value=selectedProject;
    const previous=filter.value;
    const clients=[...new Set(state.entries.map(clientName))].sort((a,b)=>a.localeCompare(b,"ko"));
    filter.replaceChildren(new Option("전체 거래처",""),...clients.map(n=>new Option(n,n)));
    filter.value=clients.includes(previous)?previous:"";
    const suggestions=new Set(["현빈개발","삼신기업","미경산업",...clients.filter(n=>!["복수 거래처","거래처 미지정"].includes(n))]);
    document.querySelector("#sn-client-options").replaceChildren(...[...suggestions].map(n=>new Option(n,n)));
  }
  function renderClients(){
    if(!teams.dedicated)syncFilterOptions();
    const month=dateKey(state.visibleMonth).slice(0,7);
    const rows=calendarRows().filter(e=>matches(e)&&inMonth(e,month));
    document.querySelector("#sn-count").textContent=Number(month.slice(5))+(teams.dedicated?"월 팀별 일정 · ":"월 거래처별 일정 · ")+rows.length+"건";
    groupBox.replaceChildren();
    if(!clientPanel.open)return;
    const grouped=new Map();
    for(const row of rows){
      const name=row.teamName||clientName(row);
      if(!grouped.has(name))grouped.set(name,[]);
      grouped.get(name).push(row);
    }
    for(const [name,items] of grouped){
      const block=document.createElement("details");
      block.open=!!filter.value;
      const head=document.createElement("summary");
      if(items[0].teamColor)head.dataset.teamColor=items[0].teamColor;
      head.textContent=name+" · "+items.length+"건";block.append(head);
      for(const row of items){
        const btn=document.createElement("button");btn.type="button";btn.textContent=row.title;
        if(row.teamColor)btn.dataset.teamColor=row.teamColor;
        const note=document.createElement("small");
        note.textContent=[row.date+(row.endDate&&row.endDate!==row.date?" ~ "+row.endDate:""),row.prime&&"원청 "+row.prime,row.site].filter(Boolean).join(" · ");
        btn.append(note);btn.onclick=()=>{if(!row.team)return openForm(row);state.selectedDate=firstWork(row,month+"-01",month+"-31");render()};block.append(btn);
      }
      groupBox.append(block);
    }
  }
  filter.addEventListener("change",()=>{
    if(projectFilter.value&&!state.entries.some(matches))projectFilter.value="";
    render();
  });
  function entriesForSelectedDate() {
    return calendarRows()
      .filter((entry) => matches(entry) && spans(entry,state.selectedDate))
      .sort((left, right) => (left.teamOrder??-1)-(right.teamOrder??-1) || left.title.localeCompare(right.title, "ko"));
  }

  function worklogSummary() {
    const today = todayKey();
    const month = today.slice(0, 7);
    return {
      total: state.entries.length,
      today: state.entries.filter((entry) => spans(entry,today)).length,
      month: state.entries.filter((entry) => inMonth(entry,month)).length,
      photos: state.entries.reduce((total, entry) => total + (entry.photos?.length || 0)+(entry.dailyPhotos||0), 0)
    };
  }

  function updateStats(summary = null) {
    const calculated = {...(summary || worklogSummary())};
    const today=todayKey();
    if(!teams.company())Object.assign(calculated,{today:0,total:0,month:0,photos:0});
    for(const e of teams.entries()){
      calculated.total++;
      if(spans(e,today))calculated.today++;
      if(inMonth(e,today.slice(0,7)))calculated.month++;
    }

    for (const [key, value] of Object.entries(calculated)) {
      document.querySelectorAll(`[data-worklog-stat="${key}"]`).forEach((element) => {
        element.textContent = `${value}${key === "photos" ? "장" : "건"}`;
      });
    }
  }

  function renderCalendar() {
    calendar.setAttribute("aria-busy",String(!teams.dedicated&&!state.loaded&&state.loading));
    const year=state.visibleMonth.getFullYear(), month=state.visibleMonth.getMonth();
    const offset=new Date(year,month,1).getDay();
    const start=new Date(year,month,1-offset);
    const size=Math.ceil((offset+new Date(year,month+1,0).getDate())/7)*7;
    const today=todayKey(), gridStart=dateKey(start), gridEnd=addDays(gridStart,size-1);
    renderClients();
    if(!teams.dedicated)drawChart();
    const days=Array.from({length:size},(_,i)=>({
      key:addDays(gridStart,i),items:[],crews:new Map(),total:0,company:false
    }));
    // Only walk the visible part of a schedule. Avoid scanning all records per cell.
    const epoch=Date.parse(gridStart);
    for (const e of calendarRows()) {
      const end=e.endDate||e.date;
      if(e.date>gridEnd||end<gridStart||!matches(e))continue;
      const from=Math.max(0,(Date.parse(e.date)-epoch)/86400000);
      const to=Math.min(size-1,(Date.parse(end)-epoch)/86400000);
      const skip=e.excludedDates?.length ? new Set(e.excludedDates) : null;
      for(let i=from;i<=to;i++){
        const day=days[i];
        if(skip?.has(day.key))continue;
        day.total++;
        if(day.items.length<3)day.items.push(e);
        // Keep all crews visible on small screens and on dates with more than three entries.
        if(e.team&&e.teamColor)day.crews.set(e.team,e);
        else day.company=true;
      }
    }
    monthLabel.textContent=`${year}년 ${month+1}월`;
    calendar.innerHTML=days.map(({key,items,crews,total,company})=>{
      const date=parseDate(key), holiday=holidayName(key), selected=key===state.selectedDate;
      const classes=["worklog-calendar-day"];
      if (date.getMonth()!==month) classes.push("is-outside");
      if (selected) classes.push("is-selected");
      if (key===today) classes.push("is-today");
      if (holiday) classes.push("is-holiday");
      const teamsOnDay=[...crews.values()];
      const teamNames=teamsOnDay.map(e=>e.teamName).join(", ");
      const label=`${date.getFullYear()}년 ${date.getMonth()+1}월 ${date.getDate()}일${holiday?" "+holiday:""}, 일정 ${total}건`+(teamNames?", "+teamNames:"");
      const events=items.map(e=>`<span${teamColorAttribute(e.teamColor)}>${escapeHtml(e.title)}</span>`).join("");
      const marks=teamsOnDay.map(e=>`<i${teamColorAttribute(e.teamColor)} title="${escapeHtml(e.teamName)}"></i>`).join("");
      const countColor=!company&&teamsOnDay.length===1?teamsOnDay[0].teamColor:"";
      return `<button class="${classes.join(" ")}" type="button" data-worklog-date="${key}" role="gridcell"
        aria-selected="${selected}" ${key===today?'aria-current="date"':""} aria-label="${escapeHtml(label)}">
        <span class="worklog-day-number">${date.getDate()}</span>
        ${holiday?`<span class="sn-holiday">${holiday}</span>`:""}
        <span class="sn-indicators">${total?`<span class="sn-day-count"${teamColorAttribute(countColor)}>${total}건</span>`:""}</span>
        ${marks?`<span class="sn-team-marks" aria-hidden="true">${marks}</span>`:""}
        ${events?`<span class="worklog-day-events">${events}</span>`:""}
        ${total>3?`<small class="worklog-more-count">+${total-3}</small>`:""}
      </button>`;
    }).join("");
    markLeaveDays();
  }

  function markLeaveDays(){
    if(teams.dedicated)return;
    const cells=calendar.querySelectorAll("[data-worklog-date]");
    if(!cells.length)return;
    const start=cells[0].dataset.worklogDate, end=cells[cells.length-1].dataset.worklogDate;
    const rows=absences.filter(r=>r.kind==="leave"&&r.day<=end&&r.end>=start);
    for(const cell of cells){
      const key=cell.dataset.worklogDate;
      const away=rows.some(r=>r.day<=key&&r.end>=key);
      if(cell.classList.contains("has-leave")===away)continue;
      cell.classList.toggle("has-leave",away);
      const base=cell.getAttribute("aria-label").replace(/, 휴가·부재 있음$/,"");
      cell.setAttribute("aria-label",base+(away?", 휴가·부재 있음":""));
    }
  }

  function entryMarkup(entry) {
    if(entry.team)return '<article class="worklog-entry-card sn-team-entry"'+teamColorAttribute(entry.teamColor)+'><div class="sn-entry-heading"><h3>'+escapeHtml(entry.title)+'</h3><small>외부 시공팀 · '+escapeHtml(entry.date+(entry.endDate!==entry.date?" ~ "+entry.endDate:""))+'</small></div><div>'+escapeHtml([entry.site,entry.note].filter(Boolean).join("\n"))+'</div></article>';
    const photos = (entry.photos || []).slice(0, 4).map((photo, index) => {
      const url = escapeHtml(photoUrl(photo));
      return `<a href="${url}" target="_blank" rel="noopener" aria-label="${escapeHtml(entry.title)} 사진 ${index + 1}"><img src="${url}" alt="" loading="lazy" decoding="async" /></a>`;
    }).join("");
    const photoCount = entry.photos?.length ? `<span><i data-lucide="image"></i>${entry.photos.length}장</span>` : "";
    const site = entry.site && entry.site!==clientName(entry) ? `<span><i data-lucide="map-pin"></i>${escapeHtml(entry.site)}</span>` : "";
    const dayRoster=roster(entry,state.selectedDate);
    const workers = dayRoster ? `<span><i data-lucide="users"></i>${escapeHtml(dayRoster)}</span>` : "";

    return `<article class="worklog-entry-card">
      <div class="sn-entry-heading"><h3>${escapeHtml(entry.title)}</h3><small>${escapeHtml([entry.projectName,entry.phase,entry.progress].filter(Boolean).join(" · "))}</small></div>
      <button class="icon-button" type="button" data-worklog-edit="${entry.id}" aria-label="일정 수정" title="수정"><i data-lucide="pencil"></i></button>
      <div class="worklog-entry-meta"><span><i data-lucide="clipboard-list"></i>${escapeHtml(clientName(entry))}${entry.prime?" · 원청 "+escapeHtml(entry.prime):""}${entry.endDate&&entry.endDate!==entry.date?" · "+escapeHtml(entry.date+" ~ "+entry.endDate):""}</span>${site}${workers}${photoCount}<button type="button" data-worklog-ics="${entry.id}">캘린더 추가</button></div>
      ${photos ? `<div class="worklog-entry-photos">${photos}</div>` : ""}
      <button type="button" class="sn-bill-btn sn-work-btn" data-tools="daily" data-entry="${escapeHtml(entry.id)}">내 작업일지 · 현장사진 ${entry.dailyPhotos?entry.dailyPhotos+"장":""}</button>
      <button type="button" class="sn-bill-btn" data-bill="${escapeHtml(entry.id)}">영수증 촬영 · 등록 내역</button>
    </article>`;
  }

  let countRequest=0,monthCache=null;
  function monthCounts(month){
    if(monthCache?.month===month&&Date.now()<monthCache.until)return monthCache.promise;
    const batch={month,until:Infinity};
    batch.promise=fetchJson(receiptApi+"&countMonth="+encodeURIComponent(month)).then(data=>{
      batch.until=Date.now()+30000;
      return data.days||{};
    }).catch(error=>{
      if(monthCache===batch)monthCache=null;
      throw error;
    });
    monthCache=batch;
    return batch.promise;
  }
  const billTotals=new Map();
  function paintBillTotals(){
    for(const button of list.querySelectorAll("[data-bill]")){
      const n=billTotals.get(button.dataset.bill);
      button.textContent=(button.dataset.bill==="outing"?"외근·기타 카드 영수증":"영수증 촬영 · 등록 내역")+(n?" "+n+"장":"");
    }
  }
  function syncBillTotal(){
    if(current.entryId==="factory")return;
    if(current.entryId && current.day===state.selectedDate){
      if(monthCache?.month===current.day.slice(0,7)){
        const {day,entryId,rows}=current;
        monthCache.promise.then(days=>{(days[day]??={})[entryId]=rows.length}).catch(()=>{});
      }
      billTotals.set(current.entryId,current.rows.length);
      paintBillTotals();
    }
  }
  async function refreshBillTotals(){
    const version=++countRequest,day=state.selectedDate;
    if(!state.loaded||state.preview||!list.querySelector("[data-bill]"))return;
    try{
      const days=await monthCounts(day.slice(0,7));
      const counts=days[day]||{};
      if(version!==countRequest||day!==state.selectedDate)return;
      billTotals.clear();
      for(const [key,n] of Object.entries(counts))billTotals.set(key,n);
      paintBillTotals();
    }catch(error){console.warn("영수증 수량 조회 실패",error.message)}
  }
  function renderAgenda() {
    billTotals.clear();
    const date = parseDate(state.selectedDate);
    selectedLabel.textContent = new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric", weekday: "short" }).format(date);
    const holiday = holidayName(state.selectedDate);
    selectedLabel.classList.toggle("sn-red-date",!!holiday||date.getDay()===0);
    if (holiday) selectedLabel.textContent += " · " + holiday;
    list.scrollTop=0;
    if(teams.dedicated&&!teams.ready){list.replaceChildren();return}
    if(!teams.dedicated&&!state.loaded)return;
    const entries = entriesForSelectedDate();
    list.innerHTML = entries.length
      ? entries.map(entryMarkup).join("")
      : `<div class="worklog-empty"><i data-lucide="calendar-check-2"></i><strong>등록된 일정이 없습니다.</strong><span>${teams.dedicated?"시공팀이 등록한 일정이 여기에 표시됩니다.":"일정 없이도 위 버튼에서 영수증을 등록할 수 있습니다."}</span></div>`;
    if(!teams.dedicated)list.insertAdjacentHTML("afterbegin",'<button type="button" class="sn-bill-btn" data-bill="outing">외근·기타 카드 영수증</button>');
    refreshIcons(list);
    refreshBillTotals();
  }

  function render() {
    renderCalendar();
    renderAgenda();
    updateStats();
  }

  function setLoading() {
    list.innerHTML = `<div class="worklog-loading"><span>업무일지를 불러오는 중입니다.</span></div>`;
  }

  async function reload({ notify = false } = {}) {
    if(teams.dedicated)return state.preview?undefined:teams.load();
    if (state.loading) return;
    if(!state.preview)teams.load();
    const requestId = ++state.loadRequest;
    state.loading = true;
    monthCache=null;
    ++countRequest;
    if(!state.loaded){
      setLoading();
      renderCalendar();
      renderAgenda();
    }

    try {
      if (state.preview) {
        if (requestId !== state.loadRequest) return;
        state.entries = previewEntries();
        state.loaded = true;
        render();
        if (notify) showToast("업무일지를 새로 확인했습니다.");
        return;
      }
      const payload = await fetchJson("/api/admin/worklog");
      if (requestId !== state.loadRequest) return;
      state.entries = Array.isArray(payload.entries) ? payload.entries : [];
      state.loaded = true;
      renderCalendar();
      renderAgenda();
      updateStats(payload.summary);
      refreshLeave(notify);
      fetchJson("/api/admin/worklog?field=order").then(result=>{
        if(requestId!==state.loadRequest)return;
        orders=result.records||[];
        drawAlerts();
      }).catch(()=>{});
      if (notify) showToast("업무일지를 새로 확인했습니다.");
    } catch (error) {
      if (requestId !== state.loadRequest) return;
      if (error.status === 401) { onUnauthorized?.();return; }
      if (state.loaded) { showToast("새로고침 실패 · 이전 일정을 표시합니다.");return; }
      list.innerHTML = `<div class="worklog-error"><strong>업무일지를 불러오지 못했습니다.</strong><span>${escapeHtml(error.message || "잠시 후 다시 확인해 주세요.")}</span><button class="secondary-button compact-button" type="button" data-worklog-retry>다시 시도</button></div>`;
    } finally {
      if (requestId === state.loadRequest) {
        state.loading=false;
        calendar.setAttribute("aria-busy","false");
      }
    }
  }

  function ignorePendingReload() {
    state.loadRequest += 1;
    state.loading = false;
  }

  function clearPendingPhotos() {
    for (const photo of state.pendingPhotos) URL.revokeObjectURL(photo.previewUrl);
    state.pendingPhotos = [];
  }

  function renderPhotoGrid() {
    const existing = state.formPhotos.map((photo, index) => `<figure class="worklog-photo-item"><img loading="lazy" decoding="async" src="${escapeHtml(photoUrl(photo))}" alt="등록 사진 ${index + 1}" /><button type="button" data-remove-existing-photo="${index}" aria-label="사진 제거"><span aria-hidden="true">×</span></button></figure>`);
    const pending = state.pendingPhotos.map((photo, index) => `<figure class="worklog-photo-item"><img loading="lazy" decoding="async" src="${escapeHtml(photo.previewUrl)}" alt="새 사진 ${index + 1}" /><button type="button" data-remove-pending-photo="${index}" aria-label="사진 제거"><span aria-hidden="true">×</span></button></figure>`);
    photoGrid.innerHTML = existing.length || pending.length
      ? [...existing, ...pending].join("")
      : `<div class="worklog-photo-placeholder"><i data-lucide="camera"></i><span>현장사진을 촬영하거나 선택하세요.</span></div>`;
  }

  let rosterEntry,rosterDay,rosterDirty,baseDirty,rosterDrafts;
  const dailyField=form.elements.workers,baseField=form.elements.baseWorkers;
  function refreshRoster(){
    const date=form.elements.date.value;
    const range={date,endDate:form.elements.endDate.value||date,excludedDates:omitted};
    const d=date&&(spans(range,state.selectedDate)?state.selectedDate:firstWork(range));
    if(!d)return;
    if(d!==rosterDay){
      if(rosterEntry){
        if(rosterDirty)rosterDrafts.set(rosterDay,dailyField.value);
        rosterDirty=rosterDrafts.has(d);
        if(rosterDirty)dailyField.value=rosterDrafts.get(d);
      }
      rosterDay=d;
    }
    if(!rosterDirty)dailyField.value=rosterEntry?.workersByDay?.[d]??baseField.value;
    form.querySelector("[data-roster-label]").textContent=d+" 참여자 · 이날만 적용";
  }
  dailyField.oninput=()=>{rosterDirty=true};
  baseField.oninput=()=>{baseDirty=true;refreshRoster()};
  form.querySelector("[data-use-base]").onclick=()=>{dailyField.value=baseField.value;rosterDirty=true};
  function fillForm(entry = null) {
    clearPendingPhotos();
    form.reset();
    rosterDrafts=new Map();
    rosterEntry=entry;rosterDay="";rosterDirty=baseDirty=false;
    baseField.value=entry?.workers||"";
    form.querySelector("[data-roster-settings]").open=false;
    const fields=form.elements;
    fields.projectId.replaceChildren(new Option("선택 안 함",""),new Option("＋ 새 프로젝트","new"),...projectOptions());
    fields.projectId.value=entry?.projectId||projectFilter.value||"";
    const syncProject=()=>{
      const id=fields.projectId.value;
      document.querySelector("#new-project-label").hidden=id!=="new";
      fields.newProject.required=id==="new";
      fields.beforeId.replaceChildren(new Option("없음",""),...state.entries.filter(e=>id&&e.projectId===id&&e.id!==entry?.id).map(e=>new Option(e.title+" · "+e.date,e.id)));
      const ref=state.entries.find(e=>id&&e.projectId===id);
      if(!entry&&ref&&!fields.directClient.value)fields.directClient.value=clientOf(ref);
    };
    fields.projectId.onchange=syncProject;
    form.querySelector(".sn-project-form").open=!!fields.projectId.value;
    syncProject();
    const values = entry || {
      id: newId(),
      title: "",
      date: state.selectedDate,
      category: "field",
      site: "",
      workers: "",
      description: "",
      photos: []
    };

    for (const [key, value] of Object.entries(values)) {
      const field = form.elements.namedItem(key);
      if (field && typeof value !== "object") field.value = value ?? "";
    }
    form.elements.directClient.value=entry?clientOf(entry):fields.directClient.value||(["거래처 미지정","복수 거래처"].includes(filter.value)?"":filter.value);
    form.elements.endDate.value=values.endDate||values.date;
    form.elements.endDate.min=values.date;
    choices=new Map();
    if(entry&&entry.endDate>entry.date){
      const old=new Set(entry.excludedDates);
      for(let t=Date.parse(entry.date);t<=Date.parse(entry.endDate);t+=86400000){
        const d=new Date(t).toISOString().slice(0,10);choices.set(d,old.has(d));
      }
    }
    drawDays();
    state.formPhotos = [...(values.photos || [])];
    dialog.querySelector("[data-worklog-dialog-title]").textContent = entry ? "일정·업무일지 수정" : "새 일정·업무일지";
    deleteButton.hidden = !entry || state.preview;
    renderPhotoGrid();
    refreshIcons(dialog);
  }

  function openForm(entry = null) {
    fillForm(entry);
    dialog.showModal();
    if(!entry)window.setTimeout(() => form.elements.namedItem("title")?.focus(), 50);
  }

  function closeForm() {
    if(submitButton.disabled)return;
    clearPendingPhotos();
    dialog.close();
  }

  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      const url = URL.createObjectURL(file);
      image.onload = () => {
        URL.revokeObjectURL(url);
        resolve(image);
      };
      image.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("PHOTO_DECODE_FAILED"));
      };
      image.src = url;
    });
  }

  function canvasBlob(canvas, quality) {
    return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  }

  async function optimizePhoto(file) {
    const image = await loadImage(file);
    const longest = Math.max(image.naturalWidth, image.naturalHeight);
    const scale = Math.min(1, 1600 / longest);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d", { alpha: false });
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    let blob = await canvasBlob(canvas, 0.82);
    if (blob?.size > MAX_UPLOAD_BYTES) blob = await canvasBlob(canvas, 0.68);
    if (blob?.size > MAX_UPLOAD_BYTES) blob = await canvasBlob(canvas, 0.54);
    if (!blob || blob.size > MAX_UPLOAD_BYTES) throw new Error("PHOTO_TOO_LARGE");

    const name = `${file.name.replace(/\.[^.]+$/, "").slice(0, 80) || "현장사진"}.jpg`;
    return { blob, name, previewUrl: URL.createObjectURL(blob) };
  }

  function formPayload() {
    const data = new FormData(form);
    const id=data.get("projectId");
    return {
      id: String(data.get("id") || ""),
      revision: rosterEntry?.updatedAt,
      title: String(data.get("title") || "").trim(),
      date: String(data.get("date") || ""),
      projectId:id==="new"?newId():id,
      projectName:id==="new"?String(data.get("newProject")).trim():(new Map(projects()).get(id)||""),
      phase:data.get("phase"),progress:data.get("progress"),beforeId:data.get("beforeId"),
      excludedDates:omitted,
      endDate:String(data.get("endDate")||data.get("date")),
      directClient:String(data.get("directClient")||"").trim(),
      prime:String(data.get("prime")||"").trim(),
      category: String(data.get("category") || "field"),
      site: String(data.get("site") || "").trim(),
      workers:baseField.value.trim(),
      rosterEdit:{day:rosterDay,value:dailyField.value.trim(),daily:rosterDirty,base:baseDirty},
      description: String(data.get("description") || "").trim(),
      photos: [...state.formPhotos]
    };
  }

  function icsEscape(value) {
    return String(value ?? "").replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
  }

  function compactDate(value) {
    return String(value).replace(/-/g, "");
  }

  function downloadIcs(entry) {
    const start=firstWork(entry),startDate=compactDate(start);
    const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//SNPLUS//Field Work Log//KO", "CALSCALE:GREGORIAN", "BEGIN:VEVENT", `UID:${entry.id}@snplus.ai.kr`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")}`];
    lines.push(`DTSTART;VALUE=DATE:${startDate}`, `DTEND;VALUE=DATE:${compactDate(addDays(start, 1))}`);
    if(entry.endDate>start){
      lines.push("RRULE:FREQ=DAILY;UNTIL="+compactDate(entry.endDate));
      for(const d of entry.excludedDates||[])if(d>start)lines.push("EXDATE;VALUE=DATE:"+compactDate(d));
    }
    lines.push(`SUMMARY:${icsEscape(entry.title)}`);
    if (entry.site) lines.push(`LOCATION:${icsEscape(entry.site)}`);
    const dayNames=Object.keys(entry.workersByDay||{}).filter(d=>spans(entry,d)).sort();
    const names=[entry.workers&&(dayNames.length?"기본 참여자: ":"참여자: ")+entry.workers,...dayNames.map(d=>d+" 참여자: "+(roster(entry,d)||"없음"))];
    if(entry.description||names.some(Boolean))lines.push("DESCRIPTION:"+icsEscape([entry.description,...names].filter(Boolean).join("\n")));
    lines.push("END:VEVENT", "END:VCALENDAR");

    const blob = new Blob([lines.join("\r\n")], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${entry.date}_${entry.title.replace(/[\\/:*?"<>|]/g, "-")}.ics`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  calendar.addEventListener("click", (event) => {
    const button = event.target.closest("[data-worklog-date]");
    if (!button) return;
    state.selectedDate = button.dataset.worklogDate;
    const selected = parseDate(state.selectedDate);
    if (selected.getMonth() !== state.visibleMonth.getMonth() || selected.getFullYear() !== state.visibleMonth.getFullYear()) {
      state.visibleMonth = new Date(selected.getFullYear(), selected.getMonth(), 1);
      renderCalendar();
    } else {
      const previous=calendar.querySelector(".is-selected");
      previous?.classList.remove("is-selected");
      previous?.setAttribute("aria-selected","false");
      button.classList.add("is-selected");
      button.setAttribute("aria-selected","true");
      if(!teams.dedicated){if(chart.open)drawChart();else drawAlerts();}
    }
    renderAgenda();
  });

  const pane=document.getElementById("field-tools");
  const esc=escapeHtml;
  const fieldUrl=(area,entry="")=>"/api/admin/worklog?field="+area+"&entry="+encodeURIComponent(entry);
  const board=document.querySelector("#sn-leave-list");
  let boardVersion=0,boardRequest=null,boardUpdated=0,leaveFailed=false;
  const visibleLeave=new Set(["월차","연차","오전 반차","오후 반차","회사 휴가","지각","조퇴"]);
  const leaveType=r=>visibleLeave.has(r.reason)?r.reason:"휴무";
  function paintLeave(records){
    const today=todayKey();
    const checked=new Set(records.filter(r=>r.kind==="review").map(r=>r.parent));
    const active=records.filter(r=>r.kind==="leave"&&r.end>=today).sort((a,b)=>a.day.localeCompare(b.day));
    const fmt=d=>(d.slice(0,4)===today.slice(0,4)?d.slice(5):d).replaceAll("-","/")+" ("+"일월화수목금토"[parseDate(d).getDay()]+")";
    function group(title,items){
      const rows=items.map(r=>{
        const range=fmt(r.day)+(r.end!==r.day?" ~ "+fmt(r.end):"");
        return `<div class="sn-leave-row"><div><strong>${esc(r.name)}</strong> <span>${leaveType(r)}</span><small>${esc(range)}</small></div>
          ${checked.has(r.id)?'<b class="confirmed">확인됨</b>':'<b>신청</b>'}</div>`;
      });
      const extra=rows.length>3?`<details><summary>${rows.length-3}건 더 보기</summary>${rows.slice(3).join("")}</details>`:"";
      return `<section><h3>${title} <span>${items.length}건</span></h3>${rows.slice(0,3).join("")||'<p>등록된 일정이 없습니다.</p>'}${extra}</section>`;
    }
    board.innerHTML=group("오늘",active.filter(r=>r.day<=today))+group("예정",active.filter(r=>r.day>today));
  }
  function applyLeave(records){
    boardUpdated=Date.now();leaveFailed=false;
    absences=records;
    paintLeave(records);
    if(state.loaded||state.loading){markLeaveDays();drawAlerts();}
  }
  function refreshLeave(force=false){
    if(state.preview||!board)return;
    if(boardRequest)return boardRequest;
    if(!force&&!leaveFailed&&boardUpdated&&Date.now()-boardUpdated<30000)return;
    const version=++boardVersion;
    boardRequest=fetchJson(fieldUrl("leave")).then(data=>{
      if(version===boardVersion)applyLeave(data.records);
    }).catch(()=>{
      if(version!==boardVersion)return;
      leaveFailed=true;
      board.textContent="휴가 현황을 불러오지 못했습니다. 새로고침해 주세요.";
      if(state.loaded)drawAlerts();
    }).finally(()=>{if(version===boardVersion)boardRequest=null;});
    return boardRequest;
  }
  document.addEventListener("visibilitychange",()=>{
    if(document.hidden||document.body.dataset.authState!=="authenticated"||state.preview)return;
    if(document.querySelector('[data-module-view="dashboard"].is-active,[data-module-view="tasks"].is-active:not(.teams-view)'))refreshLeave();
  });
  let working=false,screen=0;
  function validFiles(files){
    if(files.length>50)throw Error("한 번에 최대 50장입니다.");
    for(const file of files){
      if(!file.size||file.size>30*1024*1024)throw Error("파일당 최대 30MB입니다.");
      if(!/^(image\/(jpeg|png|webp|heic|heif|avif)|application\/pdf)$/.test(file.type))throw Error("지원 형식은 JPEG, PNG, WebP, HEIC, AVIF, PDF입니다.");
    }
  }
  async function originals(url,files,progress){
    validFiles(files);
    const jobs=[],chunk=3*1024*1024;
    let total=0,done=0,next=0,failure;
    const photos=files.map(file=>{
      const photo={id:crypto.randomUUID(),type:file.type,name:file.name,parts:[]};
      total+=file.size;
      for(let i=0;i*chunk<file.size;i++)jobs.push({photo,file,i});
      return photo;
    });
    const report=()=>progress(files.length+"장 전송 · "+Math.floor(100*done/total)+"%");
    async function worker(){
      while(!failure&&next<jobs.length){
        const {photo,file,i}=jobs[next++];
        try{
          const part=file.slice(i*chunk,(i+1)*chunk);
          const result=await fetchJson(url+"&part="+i+"&id="+photo.id,{method:"POST",headers:{"Content-Type":"application/octet-stream","X-Image-Type":file.type},body:part});
          if(result.size!==part.size)throw Error("전송된 파일 크기가 다릅니다.");
          photo.parts[i]={size:result.size,proof:result.proof};
          done+=part.size;report();
        }catch(e){failure=e}
      }
    }
    if(total)report();
    await Promise.all(Array.from({length:Math.min(3,jobs.length)},worker));
    if(failure)throw failure;
    progress("기록 저장 중");
    return photos;
  }
  const postRecord=(url,body)=>fetchJson(url,{method:"POST",body:JSON.stringify(body)});
  const phoneOption='<label class="sn-phone-copy"><input type="checkbox" data-phone-copy><span>촬영 후 원본 다운로드 요청<small>갤러리에 바로 남기려면 기본 카메라로 찍고 앨범 선택을 이용하세요.</small></span></label>';
  const transfer=document.createElement("dialog");
  transfer.id="sn-transfer";
  transfer.innerHTML='<strong>휴대폰에 사진 저장</strong><p></p><output role="status"></output><button type="button" data-local>저장 위치 선택</button><button type="button" data-share>휴대폰 공유 메뉴 열기</button><a>다운로드</a><small>크롬 ⋮ → 다운로드 또는 삼성 내 파일 → 다운로드에서 파일명을 확인하세요. 갤러리에 안 보이면 내 파일에서 사진을 선택해 내장 저장공간 → Pictures로 이동하세요.</small><button type="button" data-return>돌아가기</button>';
  document.body.append(transfer);
  const download=transfer.querySelector("a"),saveAs=transfer.querySelector("[data-local]"),share=transfer.querySelector("[data-share]"),report=transfer.querySelector("output");
  let transferFile,transferURL;
  function releaseCopy(){
    if(transferURL){const url=transferURL;setTimeout(()=>URL.revokeObjectURL(url),60000)}
    transferURL=null;transferFile=null;
  }
  transfer.onclose=()=>{if(!transfer.open)releaseCopy()};
  transfer.querySelector("[data-return]").onclick=()=>transfer.close();
  download.onclick=()=>{
    report.textContent="다운로드를 요청했습니다. 완료 여부는 브라우저 다운로드 목록에서 확인하세요.";
    download.textContent="다시 다운로드";
  };
  saveAs.onclick=async()=>{
    const file=transferFile;
    try{
      const handle=await window.showSaveFilePicker({suggestedName:file.name});
      const stream=await handle.createWritable();
      await stream.write(file);await stream.close();
      if(file===transferFile)report.textContent="선택한 위치에 저장 완료 · "+handle.name;
    }catch(e){if(file===transferFile)report.textContent=e.name==="AbortError"?"저장을 취소했습니다.":"저장 위치를 선택할 수 없습니다. 다운로드를 이용하세요."}
  };
  share.onclick=async()=>{
    const file=transferFile;
    try{
      await navigator.share({files:[file]});
      if(file===transferFile)report.textContent="선택한 앱에서 저장 여부를 확인하세요.";
    }catch(e){if(file===transferFile)report.textContent=e.name==="AbortError"?"공유를 취소했습니다.":"이 파일은 공유할 수 없습니다. 다운로드를 이용하세요."}
  };
  function offerCopy(blob,automatic=false){
    releaseCopy();
    const ext=({jpeg:"jpg",heic:"heic",heif:"heif",png:"png",webp:"webp",avif:"avif"})[blob.type.slice(6)]||"jpg";
    const name="SN_"+Date.now()+"."+ext;
    transferFile=new File([blob],name,{type:blob.type});
    download.href=transferURL=URL.createObjectURL(transferFile);
    download.download=name;download.textContent="다운로드";
    transfer.querySelector("p").textContent=name+" · "+(blob.size/1048576).toFixed(2)+" MB";
    report.textContent="저장 방법을 선택하세요.";
    saveAs.hidden=typeof window.showSaveFilePicker!=="function";
    share.hidden=true;
    try{share.hidden=!navigator.canShare?.({files:[transferFile]})}catch{}
    transfer.showModal();
    if(automatic)download.click();
  }
  function keepCameraCopy(input,file,scope){
    if(file&&input.hasAttribute("capture")&&scope?.querySelector("[data-phone-copy]")?.checked&&file.type.startsWith("image/"))offerCopy(file,true);
  }
  const viewer=document.createElement("dialog");
  viewer.setAttribute("aria-label","현장사진 확대");
  viewer.style.cssText="background:#102531;color:white;padding:12px;border:0;border-radius:14px;width:min(96vw,980px);max-width:96vw;margin:auto;box-sizing:border-box";
  viewer.innerHTML='<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px"><strong>현장사진</strong><button class="secondary-button" type="button">확대</button><button type="button" class="secondary-button" autofocus>닫기</button></div><div style="overflow:auto;max-height:72dvh"><img alt="현장사진" style="display:block;width:100%;max-width:none;height:70dvh;object-fit:contain"></div><p role="status"></p>';
  document.body.append(viewer);
  const large=viewer.querySelector("img"),[zoom,closePhoto]=viewer.querySelectorAll("button");
  function scalePhoto(on){
    large.style.width=on?"220%":"100%";
    large.style.height=on?"auto":"70dvh";
    zoom.textContent=on?"축소":"확대";
    large.parentElement.scrollTop=large.parentElement.scrollLeft=0;
  }
  zoom.onclick=large.onclick=()=>scalePhoto(zoom.textContent==="확대");
  closePhoto.onclick=()=>viewer.close();
  viewer.onclose=()=>large.removeAttribute("src");
  large.onload=()=>viewer.querySelector("p").textContent="";
  large.onerror=()=>{if(viewer.open)viewer.querySelector("p").textContent="사진을 열 수 없습니다. 원본 받기를 이용해 주세요."};
  const phoneLink=document.createElement("a");
  phoneLink.className="sn-phone-link";phoneLink.textContent="휴대폰에 사진 저장";
  phoneLink.onclick=async e=>{
    e.preventDefault();
    const src=large.src;
    viewer.querySelector("p").textContent="저장할 사진 준비 중…";
    try{
      const response=await fetch(src,{credentials:"same-origin"});
      if(!response.ok)throw Error();
      const blob=await response.blob();
      if(!blob.type.startsWith("image/"))throw Error();
      if(viewer.open&&large.src===src){viewer.querySelector("p").textContent="";offerCopy(blob)}
    }catch{viewer.querySelector("p").textContent="사진을 불러오지 못했습니다. 원본 저장을 이용하세요."}
  };
  viewer.querySelector("div").after(phoneLink);
  const viewerUsage=document.createElement("div");
  viewerUsage.className="usage-preview";
  phoneLink.after(viewerUsage);
  function showPhoto(src,label="현장사진",receipt=null,fileName=""){
    viewerUsage.replaceChildren();
    if(receipt){
      if(receipt.usage===undefined&&!receipt.usagePending)viewerUsage.textContent="사용내역 조회 실패";
      else usageSummary(viewerUsage,receipt);
    }
    viewerPrice.hidden=!(receipt?.canFill&&!receipt.amount);
    viewerPrice.onclick=()=>editPrice(receipt);
    viewer.querySelector("strong").textContent=label;viewer.setAttribute("aria-label",label+" 확대");large.alt=label;
    scalePhoto(false);
    viewer.querySelector("p").textContent="사진 불러오는 중…";
    phoneLink.href=src;
    phoneLink.download="SN_"+Date.now()+".jpg";
    if(fileName||!src.startsWith("blob:")){
      const key=new URLSearchParams(src.split("?")[1]||"").get("key")||"";
      const type=(key||fileName).split(".").pop().toLowerCase();
      const ext=["png","webp","avif"].includes(type)?type:"jpg";
      phoneLink.download="SN_"+Date.now()+"."+ext;
    }
    large.src=src;
    viewer.showModal();
  }
  list.addEventListener("click",event=>{
    const a=event.target.closest(".worklog-entry-photos a");
    if(a){event.preventDefault();showPhoto(a.href)}
  });
  pane.addEventListener("click",event=>{
    const button=event.target.closest("[data-view-photo]");
    if(button){const img=button.querySelector("img");showPhoto(img.src,button.dataset.viewPhoto||"현장사진",null,img.alt)}
  });
  function gallery(items){
    return '<div class="sn-shots">'+items.map(({src,name,download,author,record},i)=>
      '<div style="min-width:0"><button type="button" data-view-photo data-shot-record="'+esc(record||"")+'" style="display:block;padding:0;width:100%;overflow:hidden;border:1px solid #c3d9d8;background:#edf5f5;color:#096559;border-radius:12px"><img decoding="async" loading="'+(i<2?'eager':'lazy')+'" style="display:block;width:100%;height:168px;object-fit:contain" src="'+esc(src)+'" alt="'+esc(name||"현장사진")+'"><span style="display:block;padding:9px">'+(author?esc(author)+' · ':'')+'눌러서 확대</span></button><a style="display:block;text-align:center;padding:10px;color:#246079" href="'+esc(download)+'" download>휴대폰에 원본 저장</a></div>'
    ).join("")+'</div>';
  }
  const recentImages=new Map();
  function rememberImage(key,file){
    if(!file||!/^image\/(jpeg|png|webp|avif)$/.test(file.type)||recentImages.has(key))return;
    if(recentImages.size>=10){
      const oldest=recentImages.keys().next().value;
      URL.revokeObjectURL(recentImages.get(oldest));recentImages.delete(oldest);
    }
    recentImages.set(key,URL.createObjectURL(file));
  }
  function toolsClose(){
    if(viewer.open)viewer.close();
    screen++;
    pane.replaceChildren();
    if(pane.open)pane.close();
  }
  pane.oncancel=e=>{if(working)e.preventDefault();else toolsClose()};
  const toolsButton=(area,label)=>'<button type="button" class="sn-bill-btn" data-tools="'+area+'">'+label+'</button>';
  async function toolsOpen(area,entry="",day=state.selectedDate,filterDate="",snapshot=null){
    if(state.preview)return showToast("로그인 후 사용할 수 있습니다.");
    const token=++screen;
    const task=state.entries.find(e=>e.id===entry);
    const inbound=area==="inbound";
    const url=fieldUrl(inbound?"order":area,entry);
    const daily=area==="daily",order=area==="order",leave=area==="leave",dispatch=area==="dispatch";
    const title={inbound:"입고 관리",daily:"작업일지 · 현장사진",order:"발주 · 입고",leave:"휴가 · 근무",dispatch:"출고 관리"}[area];
    pane.innerHTML='<header><strong>'+title+'</strong><button type="button" class="secondary-button" data-dismiss>닫기</button></header><div class="toolbody">기록 확인 중…</div>';
    pane.querySelector("[data-dismiss]").onclick=()=>{if(!working)toolsClose()};
    if(!pane.open)pane.showModal();
    const body=pane.querySelector(".toolbody");
    let data;
    try{data=snapshot&&Date.now()-snapshot.loadedAt<30000?snapshot:await fetchJson(url);data.loadedAt??=Date.now()}catch(e){if(token===screen)body.textContent=e.message;return}
    if(token!==screen)return;
    const records=data.records;
    const children=new Map(),byId=new Map();
    const tasksById=new Map(order?state.entries.map(e=>[e.id,e]):[]);
    for(const row of records){
      byId.set(row.id,row);
      if(!row.parent)continue;
      if(!children.has(row.parent))children.set(row.parent,[]);
      children.get(row.parent).push(row);
    }
    if(order||inbound){orders=records;drawAlerts();}
    if(leave){boardVersion++;boardRequest=null;applyLeave(records);}
    const relevant=daily?records.filter(r=>r.day===day):records;
    const people=[...new Map(relevant.filter(r=>r.kind==="work").map(r=>[r.actor,r.name])).values()];
    const check=relevant.find(r=>r.kind==="crew");
    const input=(label,key,type="text",value="",attrs="")=>'<label>'+label+'<input name="'+key+'" type="'+type+'" value="'+esc(value)+'" '+attrs+'></label>';
    const dateInput=(label,value=day)=>input(label,"day","date",value,"required");
    const note=label=>'<label>'+label+'<textarea name="text" rows="2" maxlength="2000"></textarea></label>';
    const captureIcon='<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 6h4l2-3h6l2 3h4a1 1 0 0 1 1 1v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="4"/></svg>';
    const albumIcon='<svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m4 19 5-5 3 3 5-6 4 5"/></svg>';
    const mediaPicker=(inbound?'<div class="media-caption">거래명세서 또는 제품 사진</div>':dispatch?'<div class="media-caption">출고 제품 사진</div>':'')+
      phoneOption+'<div class="media-buttons"><button type="button" data-pick="camera">'+captureIcon+'바로 촬영</button>'+
      '<button type="button" data-pick="album">'+albumIcon+(order?'도면 · PDF':'앨범 선택')+'</button></div>'+
      '<input hidden data-source="camera" type="file" accept="image/*" capture="environment">'+
      '<input hidden data-source="album" type="file" accept="image/*'+(order?',application/pdf':'')+'" multiple>'+
      '<small>원본 저장 · 한 번에 50개 · 파일당 30MB</small><div class="pending"></div>';
    const action=(kind,fields,label,media=false)=>'<form data-kind="'+kind+'">'+fields+(media?mediaPicker:'')+'<output role="status"></output><button class="primary-button">'+label+'</button></form>';
    const attach=r=>'<div class="field-pics">'+r.photos.map(f=>{
      const src=url+"&record="+r.id+"&file="+f.id;
      const label=dispatch?"출고 사진":inbound?"입고 사진":"발주 사진";
      const preview=f.type==="application/pdf"
        ?'<a target="_blank" rel="noopener" href="'+esc(src)+'">PDF 도면</a>'
        :'<button type="button" data-view-photo="'+label+'" style="display:block;width:100%;padding:0 0 8px;border:1px solid #bfdbd8;border-radius:9px;background:#edf5f5;color:#086859;cursor:pointer"><img loading="lazy" decoding="async" alt="'+esc(f.name||label)+'" src="'+esc(recentImages.get(f.id)||src+"&preview=1")+'"><span>눌러서 확대</span></button>';
      return '<div>'+preview+'<a href="'+esc(src)+'&amp;download=1" download>휴대폰에 원본 저장</a></div>';
    }).join("")+'</div>';
    const parent=id=>'<input type="hidden" name="parent" value="'+esc(id)+'">';
    const today=todayKey();
    let html="";
    if(daily){
      html='<h3>'+esc(task?.title)+'</h3>'+input("기록 날짜","selectDay","date",day,'min="'+task.date+'" max="'+(task.endDate||task.date)+'"')+
      (roster(task,day)?'<p>배정 인원 · '+esc(roster(task,day))+'</p>':'')+
      '<small>'+esc(data.name)+' · 작업 내용이나 사진을 올리면 투입인원에 포함됩니다.</small>'+
      action("work",note("내가 한 일 (사진만 등록 가능)"),"작업 기록 저장",true)+
      '<p>자동 집계 '+people.length+'명 · '+esc(people.join(", ")||"아직 없음")+'</p>'+
      (check?'<p>확인 명단 · '+esc(check.people||"없음")+' ('+esc(check.name)+')'+(relevant.some(r=>r.kind==="work"&&r.time>check.time)?" · 추가 기록 재확인 필요":"")+'</p>':'')+
      (data.lead?'<details><summary>부서장 인원 추가 · 제외 및 확인</summary>'+action("crew",input("최종 명단 (쉼표로 구분)","people","text",check?.people??people.join(", ")) +note("조정 사유"),"명단 확인")+'</details>':'')+
      '<details><summary>일정 대화 남기기</summary>'+action("chat",note("메시지"),"등록")+'</details>';
      if(!spans(task,day))html='<h3>작업 제외일</h3><p>이전 기록만 표시합니다.</p>';
      const dates=[...new Set(records.map(r=>r.day))];
      if(task.joinedDay?.note&&!dates.includes(task.joinedDay.date)){
        dates.push(task.joinedDay.date);
        dates.sort().reverse();
      }
      html+='<div class="field-actions">'+dates.map(d=>'<button type="button" data-history="'+d+'">'+d.slice(5)+'</button>').join("")+'</div>';
    }
    if(inbound){
      const requests=records.filter(r=>r.kind==="order");
      const options=requests.map(r=>{
        const responses=children.get(r.id)||[];
        const reply=responses.find(x=>x.kind==="reply");
        const count=responses.filter(x=>x.kind==="received").length;
        return '<option value="'+esc(r.id)+'">'+esc([reply?.day||r.day,r.vendor,r.text.slice(0,45),count?"입고 "+count+"회":""].filter(Boolean).join(" · "))+'</option>';
      }).join("");
      html=action("inbound",dateInput("입고일")+(requests.length?'<label>발주 연결 (선택)<select name="parent"><option value="">발주 없이 바로 입고</option>'+options+'</select></label>':"")+input("거래처 (선택)","vendor"),"입고 저장",true);
    }
    if(dispatch)html=action("dispatch",dateInput("출고일")+input("도면번호 (선택)","drawing"),"출고 사진 저장",true);
    if(order)html=action("order",input("거래처","vendor","text","","required")+note("발주 품목 · 요청 사항")+dateInput("입고 요청일")+'<label>관련 일정<select name="entry"><option value="">선택 안 함</option>'+state.entries.slice().reverse().map(t=>'<option value="'+esc(t.id)+'" '+(entry===t.id?"selected":"")+'>'+esc(t.date+" "+t.title)+'</option>').join("")+'</select></label>',"발주 등록",true);
    if(leave)html=action("leave",'<label>종류<select name="reason">'+["연차","월차","오전 반차","오후 반차","회사 휴가","병가","휴무","지각","조퇴"].map(v=>'<option>'+v+'</option>').join("")+'</select></label>'+dateInput("시작일")+input("종료일","end","date",day,"required")+note("인수인계 (선택)")+"<small>이름과 날짜는 전 직원에게 표시됩니다. 병가는 다른 직원에게 휴무로 표시됩니다.</small>","휴가 등록");
    html+='<h3>등록 내역</h3>';
    const names={inbound:"입고",chat:"대화",crew:"명단 확인",work:"작업",reply:"입고 예정",received:"입고 확인",review:"확인",dispatch:"출고",order:"발주",leave:"휴가"};
    const clock=new Intl.DateTimeFormat("ko-KR",{timeZone:"Asia/Seoul",dateStyle:"medium",timeStyle:"medium"});
    const stamp=r=>'<small>'+esc(r.name)+' · '+esc(Number.isFinite(Date.parse(r.time))?clock.format(new Date(r.time)):"")+'</small>';
    const visible=relevant.filter(r=>inbound?["received","inbound"].includes(r.kind):!r.parent&&r.kind!=="inbound");
    const dayNote=daily&&task.joinedDay?.date===day&&task.joinedDay.note;
    if(dayNote)html+='<article><b>'+esc(day)+' 일정 메모</b><p>'+esc(dayNote)+'</p></article>';
    if(!visible.length&&!dayNote)html+='<p>등록 내역이 없습니다.</p>';
    for(const r of visible){
      const replies=children.get(r.id)||[];
      const related=tasksById.get(r.entry);
      const source=inbound&&byId.get(r.parent);
      html+='<article><b>'+esc([r.day,r.end&&"~ "+r.end,names[r.kind],r.reason,r.vendor,r.drawing,r.people].filter(Boolean).join(" "))+'</b>'+stamp(r)+(source?'<p>발주 · '+esc(source.text)+'</p>':'')+(order&&related?'<p>'+esc(related.title)+'</p>':'')+'<p>'+esc(r.text)+'</p>'+(daily?(r.photos?.length?'<button type="button" data-record-view="'+esc(r.id)+'">현장사진 '+r.photos.length+'장 보기</button>':''):attach(r));
      if(leave){
        const collisions=state.entries.filter(t=>assignedDuring(t,r.day,r.end,r.name));
        if(collisions.length)html+='<p>참여자 이름 일치 · 일정 확인 필요 '+esc(collisions.map(t=>t.title).join(", "))+'</p>';
        if(data.lead&&!replies.length)html+=action("review",parent(r.id)+input("","day","hidden",today),"확인 완료");
      }
      for(const reply of replies)html+='<p>'+esc([names[reply.kind],reply.day,reply.text].join(" "))+'</p>'+stamp(reply)+attach(reply);
      if(order){
        html+='<button type="button" class="secondary-button" data-send="'+r.id+'">거래처 작성용 파일 받기</button><small>이 발주와 첨부 도면만 포함됩니다. 직접 전달하세요.</small><details><summary>거래처 회신 · 입고 처리</summary><label>회신 파일 불러오기<input type="file" accept=".json" data-import="'+r.id+'"></label>'+action("reply",parent(r.id)+dateInput("입고 예정일",r.day)+note("거래처 회신 내용"),"회신 기록",true)+action("received",parent(r.id)+dateInput("실제 입고일",today)+note("부분 입고 · 검수 내용"),"입고 확인")+'</details>';
      }
      html+='</article>';
    }
    if(daily){
      const shots=relevant.flatMap(r=>(r.photos||[]).filter(f=>f.type!=="application/pdf").map(f=>{
        const src=url+"&record="+r.id+"&file="+f.id;
        return {record:r.id,src:recentImages.get(f.id)||src+"&preview=1",name:f.name,author:r.name,download:src+"&download=1"};
      }));
      const old=(task.photos||[]).map(f=>({src:photoUrl(f),name:f.name,download:photoUrl(f)}));
      const pictures=(shots.length?'<h4>'+esc(day)+' 현장사진 '+shots.length+'장</h4>'+gallery(shots):"")+
        (old.length?'<h4>일정 공통 사진 '+old.length+'장</h4>'+gallery(old):"");
      if(pictures)html=html.replace("</h3>",()=>'</h3><details class="sn-gallery" open><summary>사진 보기 · '+(shots.length+old.length)+'장</summary>'+pictures+'</details>');
    }
    body.innerHTML=html;
    body.querySelectorAll("[data-record-view]").forEach(b=>b.onclick=()=>{
      const shot=[...body.querySelectorAll("[data-shot-record]")].find(el=>el.dataset.shotRecord===b.dataset.recordView);
      if(shot){
        shot.closest("details").open=true;
        shot.scrollIntoView({block:"center"});
      }
    });
    body.querySelectorAll("[data-view-photo] img").forEach(img=>{
      const failed=()=>{img.nextElementSibling.textContent="미리보기 불가 · 원본 받기 이용"};
      img.onerror=failed;if(img.complete&&!img.naturalWidth)failed();
    });
    pane.scrollTop=0;
    body.querySelectorAll("[data-send]").forEach(b=>b.onclick=async()=>{
      const r=records.find(x=>x.id===b.dataset.send);
      b.disabled=true;
      try{
        let links="";
        for(const file of r.photos){
          const response=await fetch(url+"&record="+r.id+"&file="+file.id,{credentials:"same-origin",cache:"no-store"});
          if(!response.ok)throw Error();
          const blob=await response.blob();
          const src=await new Promise((yes,no)=>{const reader=new FileReader();reader.onload=()=>yes(reader.result);reader.onerror=no;reader.readAsDataURL(blob)});
          links+='<p><a href="'+src+'" download="'+esc(file.name)+'">도면 받기 · '+esc(file.name)+'</a></p>';
        }
        if(token!==screen)return;
        const replyPage='<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>입고일 회신</title><style>body{max-width:520px;margin:auto;padding:24px;line-height:1.65;font:17px sans-serif;color:#183449}input,textarea,button{display:block;box-sizing:border-box;width:100%;padding:14px;margin:10px 0 22px;font:inherit}button{background:#006458;border:0;color:white}p{white-space:pre-wrap}</style><h2>에스앤 · 입고일 회신</h2><b>'+esc(r.vendor)+'</b><p>'+esc(r.text)+'</p><p>입고 요청일 '+r.day+'</p>'+links+'<form><label>담당자<input name="person" required maxlength="50"></label><label>입고 예정일<input type="date" name="arrival" required></label><label>입고 품목 및 내용<textarea name="memo" required maxlength="1400"></textarea></label><button>회신 파일 저장</button></form><p>저장한 파일을 에스앤 담당자에게 보내주세요.</p><script>document.querySelector("form").onsubmit=function(e){e.preventDefault();const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify({order:"'+r.id+'",...Object.fromEntries(new FormData(this))})],{type:"application/json"}));a.download="입고회신.json";a.click()}<\/script></html>';
        const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([replyPage],{type:"text/html"}));a.download="발주-"+r.id+".html";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
      }catch{showToast("도면을 불러오지 못했습니다. 다시 시도하세요.")}
      finally{b.disabled=false}
    });
    body.querySelectorAll("[data-import]").forEach(el=>el.onchange=async()=>{
      const f=el.closest("details").querySelector("form");
      try{
        if(!el.files[0]||el.files[0].size>32768)throw Error();
        const r=JSON.parse(await el.files[0].text());
        if(r.order!==el.dataset.import||!/^\d{4}-\d{2}-\d{2}$/.test(r.arrival)||!r.person||!r.memo)throw Error();
        f.elements.day.value=r.arrival;f.elements.text.value=r.person+" · "+r.memo;
        f.querySelector("output").textContent="회신 내용을 확인하고 기록하세요.";
      }catch{f.querySelector("output").textContent="이 발주의 회신 파일을 선택하세요."}
    });
    if(inbound){
      const vendor=body.querySelector('[name="vendor"]'),link=body.querySelector('[name="parent"]');
      if(link)link.onchange=()=>{
        const selected=records.find(r=>r.id===link.value);
        vendor.readOnly=!!selected;vendor.value=selected?.vendor||"";
      };
    }
    if(leave){
      const fields=body.querySelector('form[data-kind="leave"]').elements;
      const syncDates=()=>{
        const half=fields.reason.value.endsWith("반차");
        fields.end.min=fields.day.value;
        if(half||fields.end.value<fields.day.value)fields.end.value=fields.day.value;
        fields.end.readOnly=half;
      };
      fields.day.onchange=fields.reason.onchange=syncDates;
      syncDates();
    }
    const choose=body.querySelector("[name=selectDay]");
    if(choose)choose.onchange=()=>{if(choose.value&&!spans(task,choose.value)){choose.value=day;return showToast("작업에서 제외된 날짜입니다.");}if(!working&&choose.value&&choose.checkValidity())toolsOpen(area,entry,choose.value,"",data)};
    body.querySelectorAll("[data-history]").forEach(b=>b.onclick=()=>{if(!working)toolsOpen(area,entry,b.dataset.history,"",data)});
    body.querySelectorAll("form").forEach(f=>{
      const files=[],out=f.querySelector("output");
      f.querySelectorAll("button[data-pick]").forEach(button=>{
        button.onclick=()=>f.querySelector('[data-source="'+button.dataset.pick+'"]').click();
      });
      function refresh(){
        const list=f.querySelector(".pending");
        list.replaceChildren();
        files.forEach((file,i)=>{
          const b=document.createElement("button");b.type="button";b.textContent=file.name+" ×";
          if(file.type.startsWith("image/")){
            const img=document.createElement("img"),src=URL.createObjectURL(file);
            img.onload=img.onerror=()=>URL.revokeObjectURL(src);
            img.alt="선택 사진";img.decoding="async";img.src=src;b.prepend(img);
          }
          b.onclick=()=>{files.splice(i,1);refresh()};list.append(b);
        });
      }
      f.querySelectorAll("[type=file]").forEach(el=>el.onchange=()=>{
        try{validFiles([...files,...el.files]);files.push(...el.files);refresh();keepCameraCopy(el,el.files[0],f);out.textContent=files.length+"개 선택됨"}catch(e){out.textContent=e.message}
        el.value="";
      });
      f.onsubmit=async ev=>{
        ev.preventDefault();
        if(working)return;
        const record={day,kind:f.dataset.kind,...Object.fromEntries(new FormData(f))};
        if(dispatch&&!files.length){out.textContent="출고 제품 사진을 촬영하거나 앨범에서 선택하세요.";return;}
        if(inbound&&!files.length){out.textContent="거래명세서 또는 제품 사진을 촬영하거나 앨범에서 선택하세요.";return;}
        if(inbound&&record.parent)record.kind="received";
        working=true;pane.querySelectorAll("button,input,select,textarea").forEach(el=>el.disabled=true);
        try{
          record.photos=await originals(url,files,msg=>out.textContent=msg);
          const savedRecord=await postRecord(url,record);
          if(token===screen){
            savedRecord.item?.photos?.forEach((photo,i)=>rememberImage(photo.id,files[i]));
            if(daily&&record.photos.length){
              task.dailyPhotos=(task.dailyPhotos||0)+record.photos.length;
              renderAgenda();updateStats();
            }
            showToast("저장했습니다.");
            await toolsOpen(area,entry,day,"",savedRecord.item?{...data,records:[savedRecord.item,...records]}:null);
          }
        }catch(e){out.textContent=e.message+" · 입력 내용 확인 후 다시 저장하세요."}
        finally{working=false;pane.querySelectorAll("button,input,select,textarea").forEach(el=>el.disabled=false)}
      };
    });
  }
  document.addEventListener("click",e=>{
    const btn=e.target.closest("[data-tools]");
    if(!btn||working)return;
    toolsOpen(btn.dataset.tools,btn.dataset.entry||"",(btn.hasAttribute("data-home-leave")||["dispatch","inbound"].includes(btn.dataset.tools))?todayKey():state.selectedDate);
  });
  const billEl=id=>document.getElementById("bill-"+id);
  const bills=document.getElementById("sn-bills");
  const receiptApi="/api/admin/worklog-photo?receipt=1";
  let draft, current, busy=false, epoch=0;
  const won=n=>n.toLocaleString("ko-KR")+"원";
  const picker=billEl("usage");
  const newUsage=usageFields(picker,picker.querySelector("summary span"));
  const editor=billEl("usage-editor"),editFields=usageFields(editor);
  const editForm=editor.querySelector("form"),editStatus=editor.querySelector("output");
  let editing=null;
  const amountField=billEl("amount"),padBox=billEl("pad"),money=billEl("money");
  function setMoney(value){
    amountField.value=value;
    money.textContent=value?won(Number(value))+" · 수정":"금액 입력 (선택)";
  }
  function openPad(on){
    padBox.hidden=!on;money.setAttribute("aria-expanded",String(on));
    if(on)money.scrollIntoView({block:"start"});
  }
  money.onclick=()=>openPad(padBox.hidden);
  padBox.onclick=e=>{
    const key=e.target.closest("button")?.textContent;
    if(!key||busy)return;
    if(key==="입력 완료"){
      openPad(false);
      picker.scrollIntoView({block:"start"});
      return;
    }
    const old=amountField.value;
    const value=key==="초기화"?"":key==="지우기"?old.slice(0,-1):(old+key).replace(/^0+(?=\d)/,"");
    if(value.length<=10)setMoney(value);
  };
  const billName=id=>id==="outing"?"외근·기타 카드 영수증":id==="factory"?"공장 카드 영수증":current?.titles?.get(id)||state.entries.find(e=>e.id===id)?.title||"기존 일정 "+id.slice(-6);
  async function cumulative(){
    const target=current,box=billEl("summary"),seq=++target.seq;
    box.hidden=!target.entryId;
    if(box.hidden)return;
    box.textContent="누적 금액 조회 중…";
    try{
      const data=await fetchJson(receiptApi+"&summary=1&entryId="+encodeURIComponent(target.entryId));
      if(target!==current||seq!==target.seq)return;
      box.textContent=(target.entryId==="factory"?"공장 카드":target.entryId==="outing"?"외근·기타":"이 현장")+" 전체 기간 · "+won(data.total)+" ("+data.count+"장"+(data.missing?", 금액 미입력 "+data.missing+"장":"")+")";
    }catch{if(target===current&&seq===target.seq)box.textContent="누적 금액을 불러오지 못했습니다."}
  }
  function clearBill(keepUsage=false){
    if(draft)URL.revokeObjectURL(draft.previewUrl);
    draft=null;
    billEl("draft").hidden=true;
    billEl("draft").querySelector("img").removeAttribute("src");
    setMoney("");openPad(false);billEl("format").hidden=true;
    if(!keepUsage){newUsage.set();picker.open=false}
  }
  function lockBill(v){
    busy=v;
    bills.querySelectorAll("button,input,select").forEach(el=>el.disabled=v);
    editor.querySelectorAll("button,input").forEach(el=>el.disabled=v);
  }
  function editUsage(row){
    if(busy||!row.canFill||!current?.rows.includes(row))return;
    editing=row;
    editFields.set(row.unsaved||row);
    editor.querySelector("p").textContent=row.date+" · "+billName(row.entry)+" · "+(row.amount?won(row.amount):"금액 미입력");
    editStatus.textContent=row.usagePending?"사진은 저장됐습니다. 사용내역만 다시 저장해 주세요.":"";
    editor.showModal();
  }
  editForm.querySelector('footer button[type="button"]').onclick=()=>{if(!busy)editor.close()};
  editor.oncancel=e=>{if(busy)e.preventDefault()};
  editor.onclose=()=>{if(!editor.open){editing=null;editFields.set();editStatus.textContent=""}};
  editForm.onsubmit=async event=>{
    event.preventDefault();
    const row=editing,target=current;
    if(busy||!row||!target?.rows.includes(row))return;
    const body=JSON.stringify({...editFields.read(),usageRevision:row.usageRevision||""});
    lockBill(true);editStatus.textContent="저장 중…";
    try{
      const data=await fetchJson(receiptApi+"&usage=1&key="+encodeURIComponent(row.key),{method:"POST",body});
      if(current!==target||editing!==row)return;
      Object.assign(row,{usage:data.usage,memo:data.memo,usageRevision:data.usageRevision});
      delete row.usagePending;delete row.unsaved;
      editor.close();drawBills();
      billEl("status").textContent="사용내역을 저장했습니다.";
    }catch(error){if(current===target&&editing===row)editStatus.textContent=error.message}
    finally{lockBill(false)}
  };
  const correction=document.createElement("dialog");
  correction.id="sn-fill-price";
  correction.setAttribute("aria-label","영수증 금액 입력");
  correction.innerHTML='<strong>영수증 금액 입력</strong><p></p><output aria-live="polite"></output><div></div><small role="status"></small><footer><button type="button">취소</button><button type="button">금액 저장</button></footer>';
  document.body.append(correction);
  const numberKeys=correction.querySelector("div"),price=correction.querySelector("output"),notice=correction.querySelector("small");
  const [cancelPrice,savePrice]=correction.querySelectorAll("footer button");
  let selectedBill=null,digits="";
  for(const k of ["1","2","3","4","5","6","7","8","9","00","0","지우기"]){
    const key=document.createElement("button");key.type="button";key.textContent=k;
    key.onclick=()=>{
      if(busy)return;
      const next=k==="지우기"?digits.slice(0,-1):(digits+k).replace(/^0+/,"");
      if(next.length<=10)digits=next;
      price.textContent=won(Number(digits));savePrice.disabled=!digits;
    };
    numberKeys.append(key);
  }
  function editPrice(row){
    if(busy||row.amount||!row.canFill)return;
    if(viewer.open)viewer.close();
    selectedBill=row;digits="";price.textContent="0원";savePrice.disabled=true;
    correction.querySelector("p").textContent=row.date+" · "+billName(row.entry)+" · "+row.author;
    notice.textContent="저장 후에는 금액을 변경할 수 없습니다.";
    correction.showModal();
  }
  cancelPrice.onclick=()=>{if(!busy)correction.close()};
  correction.oncancel=e=>{if(busy)e.preventDefault()};
  bills.addEventListener("close",()=>{
    if(correction.open)correction.close();
    if(editor.open)editor.close();
  });
  savePrice.onclick=async()=>{
    if(busy||!digits||!selectedBill)return;
    const row=selectedBill,target=current;
    lockBill(true);savePrice.disabled=true;notice.textContent="저장 중…";
    try{
      const result=await fetchJson(receiptApi+"&key="+encodeURIComponent(row.key),{method:"POST",headers:{"X-Amount":digits},body:"{}"});
      if(current!==target)return;
      row.amount=result.amount;
      correction.close();drawBills();cumulative();
      billEl("status").textContent=won(row.amount)+"을 저장했습니다.";
    }catch(error){notice.textContent=error.message}
    finally{lockBill(false);savePrice.disabled=false}
  };
  const viewerPrice=document.createElement("button");
  viewerPrice.type="button";viewerPrice.className="primary-button";viewerPrice.hidden=true;
  viewerPrice.textContent="금액 입력";viewer.querySelector("div").after(viewerPrice);
  function drawBills(){
    const all=current.rows;
    const box=billEl("list");
    const thumbnails=new Map([...box.querySelectorAll("img")].map(img=>[img.parentElement.href,img]));
    box.replaceChildren();
    const categories=usageGroups(all);
    if(!current.usageAvailable||!categories.some(c=>c.name===current.usageFilter))current.usageFilter=null;
    if(!current.usageAvailable){
      const error=document.createElement("p");
      error.textContent="사용내역을 불러오지 못했습니다. 잠시 후 목록을 다시 열어 주세요.";
      box.append(error);
    }else if(categories.length&&(!current.entryId||categories.length>1)){
      const label=document.createElement("label"),select=document.createElement("select");
      label.className="usage-filter";label.textContent="사용내역별 보기";
      select.add(new Option("전체 사용내역 · "+all.length+"장",""));
      for(const [i,c] of categories.entries()){
        select.add(new Option(usageLabel(c.name)+" · "+c.count+"장 · "+won(c.total),String(i)));
        if(c.name===current.usageFilter)select.selectedIndex=i+1;
      }
      select.onchange=()=>{
        current.usageFilter=select.value===""?null:categories[Number(select.value)].name;
        drawBills();box.querySelector("select")?.focus({preventScroll:true});
      };
      label.append(select);box.append(label);
    }
    const rows=current.usageFilter===null?all:all.filter(r=>(r.usage||"")===current.usageFilter);
    const sum=rows.reduce((n,x)=>n+x.amount,0);
    const total=document.createElement("p");
    const missing=rows.filter(x=>!x.amount).length;
    total.textContent=(current.usageFilter!==null?usageLabel(current.usageFilter):current.entryId?"선택일":current.month+" 전체")+" · "+won(sum)+" ("+rows.length+"장"+(missing?", 금액 미입력 "+missing+"장":"")+")";
    box.append(total);
    if(!current.entryId&&(missing||current.missingOnly)){
      const toggle=document.createElement("button");
      toggle.type="button";
      toggle.className="sn-bill-btn";
      toggle.setAttribute("aria-pressed",String(!!current.missingOnly));
      toggle.textContent=current.missingOnly?"금액 미입력 필터 해제":"금액 미입력 "+missing+"장만 보기";
      toggle.onclick=()=>{current.missingOnly=!current.missingOnly;drawBills();bills.scrollTop=0};
      box.append(toggle);
      if(current.missingOnly){
        const note=document.createElement("p");
        note.textContent=missing?"등록자와 계정 관리자가 금액을 입력할 수 있습니다.":"선택한 영수증은 금액을 모두 입력했습니다.";
        box.append(note);
      }
    }
    if(!current.entryId&&!current.missingOnly&&rows.length){
      const breakdown=document.createElement("details"),summary=document.createElement("summary");
      breakdown.className="usage-site-totals";
      breakdown.open=current.usageFilter===null;
      summary.textContent="현장·공장·외근별 합계";breakdown.append(summary);box.append(breakdown);
      const groups=new Map();
      for(const r of rows)groups.set(r.entry,(groups.get(r.entry)||0)+r.amount);
      const factory=groups.get("factory")||0;
      const line=(label,value)=>{
        const el=document.createElement("div"),num=document.createElement("b");
        el.className="bill-cost";num.textContent=won(value);el.append(label,num);breakdown.append(el);
      };
      const outing=groups.get("outing")||0;
      line("현장 합계",sum-factory-outing);line("공장 카드",factory);line("외근·기타",outing);
      groups.delete("outing");
      groups.delete("factory");
      for(const [id,n] of [...groups].sort((a,b)=>b[1]-a[1])){
        const task=state.entries.find(e=>e.id===id);
        line(billName(id)+(task?" · "+task.date:""),n);
      }
    }
    const visible=rows.filter(r=>!current.missingOnly||!r.amount);
    for(const r of visible.sort((a,b)=>b.date.localeCompare(a.date)||a.author.localeCompare(b.author,"ko"))){
      const link=document.createElement("a");
      link.href=receiptApi+"&key="+encodeURIComponent(r.key);
      link.onclick=e=>{e.preventDefault();showPhoto(image.src,"영수증",r,r.key)};
      const image=thumbnails.get(link.href)||document.createElement("img");
      image.loading="lazy";image.decoding="async";image.alt="영수증 확대";
      if(!image.src)image.src=recentImages.get(r.key)||link.href;
      const title=billName(r.entry);
      const card=document.createElement("article"),info=document.createElement("span"),actions=document.createElement("div");
      card.className="receipt-card";actions.className="receipt-controls";
      const amount=document.createElement("b"),meta=document.createElement("small");
      amount.textContent=r.amount?won(r.amount):"금액 미입력";
      meta.textContent=r.date+" · "+r.author+"\n"+title;
      info.append(amount);
      const usageReady=r.usage!==undefined||r.usagePending;
      if(usageReady)usageSummary(info,r);
      info.append(meta);link.append(image,info);
      const save=document.createElement("a");save.href=link.href+"&download=1";save.download="";save.textContent="휴대폰에 원본 저장";
      if(r.canFill&&usageReady){
        const edit=document.createElement("button");
        edit.type="button";edit.textContent=r.usage||r.memo?"사용내역 수정":"사용내역 입력";
        edit.onclick=()=>editUsage(r);actions.append(edit);
      }
      if(!r.amount&&r.canFill){
        const fill=document.createElement("button");
        fill.className="primary-button sn-price-button";fill.type="button";fill.textContent="금액 입력";
        fill.onclick=()=>editPrice(r);actions.append(fill);
      }
      card.append(link,actions,save);box.append(card);
    }
  }
  const outingBill={id:"outing",title:"외근·기타 카드 영수증"};
  const factoryBill={id:"factory",title:"공장 카드 영수증"};
  document.querySelectorAll("[data-card-expense]").forEach(button=>{
    button.onclick=()=>openBills(button.dataset.cardExpense==="factory"?factoryBill:outingBill,todayKey());
  });
  billEl("factory").onclick=()=>openBills(factoryBill,todayKey());
  billEl("date").onchange=event=>{
    const input=event.target;
    if(busy||!input.value||!input.validity.valid||input.value.length!==10){input.value=current.day;return;}
    if(input.value!==current.day)openBills(current.entryId==="outing"?outingBill:factoryBill,input.value);
  };
  function openMonthBills(month,missingOnly=false,titles,usageFilter=null){
    return openBills(null,null,{month,missingOnly,titles,usageFilter});
  }
  async function openBills(entry,cardDate,options={}){
    if(state.preview)return showToast("로그인 후 영수증을 등록할 수 있습니다.");
    const token=++epoch;
    const standalone=entry===factoryBill||entry===outingBill;
    if(!standalone||!bills.open)clearBill();
    billEl("datewrap").hidden=!standalone;
    if(standalone)billEl("date").value=cardDate;
    const day=standalone?cardDate:state.selectedDate,month=options.month||dateKey(state.visibleMonth).slice(0,7);
    const url=receiptApi+(entry?"&day="+day+"&entryId="+encodeURIComponent(entry.id):"&month="+month);
    current={url,rows:[],entryId:entry?.id,day,month,seq:0,titles:options.titles,missingOnly:!!options.missingOnly,
      usageFilter:options.usageFilter??null,usageAvailable:true};
    bills.scrollTop=0;
    cumulative();
    billEl("title").textContent=standalone?entry.title:entry?"영수증 등록":month+" 영수증";
    billEl("info").textContent=entry?day+" · "+entry.title+" · 로그인한 전 직원이 영수증을 볼 수 있습니다.":"사진을 누르면 크게 볼 수 있습니다.";
    billEl("new").hidden=!entry;
    billEl("list").replaceChildren();
    billEl("status").textContent="조회 중…";
    if(!bills.open)bills.showModal();
    try{
      const data=await fetchJson(url);
      if(token!==epoch)return;
      current.usageAvailable=data.usageAvailable!==false;
      current.rows=[...new Map([...data.rows,...current.rows].map(r=>[r.key,r])).values()];syncBillTotal();
      drawBills();billEl("status").textContent="";
    }catch(error){if(token===epoch)billEl("status").textContent=error.message;}
  }
  billEl("month").onclick=()=>openBills(null);
  billEl("close").onclick=()=>bills.close();
  bills.oncancel=e=>{if(busy)e.preventDefault();};
  bills.onclose=()=>{if(bills.open)return;epoch++;clearBill();current=null;billEl("list").replaceChildren();billEl("info").textContent="";};
  billEl("new").insertAdjacentHTML("afterbegin",phoneOption);
  billEl("new").querySelectorAll('input[type=file]').forEach(input=>{
    input.onchange=async()=>{
      const file=input.files[0];input.value="";
      if(!file||busy)return;
      const token=epoch;
      lockBill(true);clearBill(true);billEl("status").textContent="사진 준비 중…";
      try{
        const heic=/\.hei[cf]$/i.test(file.name)||/^image\/hei[cf]/i.test(file.type);
        const source=heic&&!/^image\/hei[cf]$/.test(file.type)?new File([file],file.name,{type:"image/heic"}):file;
        validFiles([source]);
        if(!source.type.startsWith("image/"))throw Error("사진을 선택하세요.");
        const photo={blob:source,previewUrl:URL.createObjectURL(source)};
        const thumb=billEl("draft").querySelector("img");
        thumb.hidden=heic;billEl("format").hidden=!heic;
        thumb.onerror=()=>{thumb.hidden=true;billEl("format").hidden=false};
        thumb.onclick=()=>showPhoto(photo.previewUrl,"영수증",null,source.name);
        if(epoch!==token){URL.revokeObjectURL(photo.previewUrl);return;}
        draft=photo;
        keepCameraCopy(input,source,billEl("new"));
        billEl("draft").querySelector("img").src=draft.previewUrl;
        billEl("draft").hidden=false;picker.open=true;
        billEl("status").textContent="사용내역과 금액은 나중에 입력할 수 있습니다.";
        picker.scrollIntoView({block:"start"});
      }catch{billEl("status").textContent="사진을 열지 못했습니다. 다른 사진을 선택하세요.";}
      finally{lockBill(false);}
    };
  });
  billEl("save").onclick=async()=>{
    if(busy||!draft||!current)return;
    const amount=billEl("amount").value.trim().replaceAll(",","")||"0";
    if(!/^\d{1,10}$/.test(amount)){billEl("status").textContent="금액은 숫자만 입력하세요.";return;}
    const details=newUsage.read();
    const headers={"X-Amount":amount};
    if(details.usage||details.memo)headers["X-Receipt-Usage"]=encodeURIComponent(JSON.stringify(details));
    const token=epoch;
    let retryRow;
    lockBill(true);billEl("status").textContent="저장 중…";
    try{
      let row;
      if(draft.blob.size<=4*1024*1024){
        row=await fetchJson(current.url+"&direct=1",{method:"POST",headers:{...headers,"Content-Type":"application/octet-stream"},body:draft.blob});
      }else{
        const [file]=await originals(current.url,[draft.blob],msg=>billEl("status").textContent=msg);
        row=await fetchJson(current.url+"&upload="+file.id+"&count="+file.parts.length,{method:"POST",headers,body:"{}"});
      }
      if(token!==epoch)return;
      monthCache=null;
      ++countRequest;
      rememberImage(row.key,draft.blob);
      current.usageFilter=null;
      if(row.usagePending)row.unsaved=details;
      if(!current.rows.some(r=>r.key===row.key))current.rows.unshift(row);syncBillTotal();clearBill();drawBills();cumulative();
      billEl("status").textContent=row.usagePending?"사진 저장 완료 · 사용내역을 다시 저장해 주세요.":"영수증을 저장했습니다.";
      if(row.usagePending)retryRow=row;
    }catch(e){if(token===epoch)billEl("status").textContent=e.message+" · 저장 내역을 확인한 뒤 다시 시도하세요.";}
    finally{lockBill(false);}
    if(retryRow&&token===epoch)editUsage(retryRow);
  };
  list.addEventListener("click", (event) => {
    const bill=event.target.closest("[data-bill]");
    if(bill){
      if(bill.dataset.bill==="outing")return openBills(outingBill,state.selectedDate);
      const row=state.entries.find(e=>e.id===bill.dataset.bill);
      if(row)openBills(row);
      return;
    }
    if (event.target.closest("[data-worklog-retry]")) {
      reload();
      return;
    }
    const edit = event.target.closest("[data-worklog-edit]");
    if (edit) {
      openForm(state.entries.find((entry) => entry.id === edit.dataset.worklogEdit) || null);
      return;
    }
    const ics = event.target.closest("[data-worklog-ics]");
    if (ics) {
      const entry = state.entries.find((item) => item.id === ics.dataset.worklogIcs);
      if (entry) downloadIcs(entry);
    }
  });

  document.querySelectorAll("[data-worklog-month]").forEach((button) => {
    button.addEventListener("click", () => {
      state.visibleMonth = new Date(state.visibleMonth.getFullYear(), state.visibleMonth.getMonth() + (button.dataset.worklogMonth === "next" ? 1 : -1), 1);
      state.selectedDate=dateKey(state.visibleMonth);
      render();
    });
  });

  document.querySelector("[data-worklog-today]")?.addEventListener("click", () => {
    state.selectedDate = todayKey();
    const now = parseDate(state.selectedDate);
    state.visibleMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    render();
  });

  document.querySelectorAll("[data-worklog-new]").forEach((button) => button.addEventListener("click", () => openForm()));
  document.querySelectorAll("[data-worklog-close]").forEach((button) => button.addEventListener("click", closeForm));

  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) closeForm();
  });

  photoGrid.addEventListener("click", (event) => {
    const existing = event.target.closest("[data-remove-existing-photo]");
    if (existing) {
      state.formPhotos.splice(Number(existing.dataset.removeExistingPhoto), 1);
      renderPhotoGrid();
      return;
    }
    const pending = event.target.closest("[data-remove-pending-photo]");
    if (pending) {
      const [removed] = state.pendingPhotos.splice(Number(pending.dataset.removePendingPhoto), 1);
      if (removed) URL.revokeObjectURL(removed.previewUrl);
      renderPhotoGrid();
    }
  });

  const endField=form.elements.endDate,startField=form.elements.date;
  const endNote=form.querySelector("[data-end-note]"),includeEnd=form.querySelector("[data-include-end]");
  function describeEnd(){
    refreshRoster();
    const a=startField.value,b=endField.value||a;
    const excluded=omitted.includes(b),invalid=!a||b<a;
    includeEnd.hidden=!excluded||invalid;
    endNote.classList.toggle("warn",invalid||excluded);
    endNote.textContent=invalid?"종료일은 시작일과 같거나 늦어야 합니다.":a===b?"하루 일정 · "+a:"종료일 "+b+(excluded?" · 작업 제외일이라 달력에 표시되지 않습니다.":" · 작업일 포함");
    if(!invalid){
      const name=holidayName(b);
      if(name)endNote.textContent+=" · "+name;
    }
  }
  includeEnd.onclick=()=>{choices.set(endField.value,false);drawDays()};
  form.querySelectorAll("[data-end-shift]").forEach(button=>button.onclick=()=>{
    const a=startField.value,n=Number(button.dataset.endShift);
    if(!a)return startField.reportValidity();
    const next=n?addDays(endField.value||a,n):a;
    endField.value=next<a?a:next;
    drawDays();
  });
  const skipBox=form.querySelector("#skip-days");
  let choices=new Map(), omitted=[];
  const weekend=d=>[0,6].includes(new Date(d).getUTCDay());
  function drawDays(){
    const a=form.elements.date.value,b=form.elements.endDate.value;
    omitted=[];skipBox.hidden=!a||!b||b<=a;
    if(skipBox.hidden){describeEnd();return;}
    const grid=skipBox.querySelector("[data-days]"),head=skipBox.querySelector("strong");
    grid.replaceChildren();
    const days=[];
    for(let t=Date.parse(a);t<=Date.parse(b);t+=86400000)days.push(new Date(t).toISOString().slice(0,10));
    function count(){
      omitted=days.filter(d=>choices.get(d));describeEnd();
      head.textContent="작업 "+(days.length-omitted.length)+"일 · 제외 "+omitted.length+"일";
    }
    const paint=[];
    for(const d of days){
      if(!choices.has(d))choices.set(d,weekend(d));
      const label=document.createElement("label"),box=document.createElement("input");
      const name=holidayName(d);
      label.className="sn-skip-date";
      const caption=document.createElement("span");
      caption.textContent=d.slice(5).replace("-","/")+" ("+"일월화수목금토"[new Date(d).getUTCDay()]+")";
      if(name||parseDate(d).getDay()===0)caption.className="sn-red-date";
      if(name){
        const holiday=document.createElement("small");
        holiday.textContent=name;
        caption.append(holiday);
      }
      box.type="checkbox";
      box.setAttribute("aria-label",d+" 제외");
      label.append(box,caption);
      const update=()=>{box.checked=choices.get(d);label.classList.toggle("is-skipped",box.checked)};
      update();paint.push(update);
      box.onchange=()=>{choices.set(d,box.checked);update();count()};
      grid.append(label);
    }
    function omitWhen(test){
      days.forEach(d=>{if(test(d))choices.set(d,true)});
      paint.forEach(fn=>fn());count();
    }
    skipBox.querySelector("[data-weekends]").onclick=()=>omitWhen(weekend);
    const holidays=skipBox.querySelector("[data-holidays]");
    holidays.disabled=!days.some(holidayName);
    holidays.onclick=()=>omitWhen(holidayName);
    count();
  }
  startField.onchange=()=>{
    const previous=endField.min;
    if(!endField.value||endField.value===previous||endField.value<startField.value)endField.value=startField.value;
    endField.min=startField.value;drawDays();
  };
  endField.onchange=drawDays;
  photoInput.closest(".worklog-photo-field")?.insertAdjacentHTML("afterbegin",phoneOption);
  for(const picker of [photoInput,document.querySelector("#sn-album")]) picker.addEventListener("change",()=>{
    try{
      const files=Array.from(picker.files||[]);
      validFiles([...state.pendingPhotos.map(p=>p.file),...files]);
      if(files.length)keepCameraCopy(picker,files[0],form);
      for(const file of files)state.pendingPhotos.push({file,previewUrl:URL.createObjectURL(file)});
      renderPhotoGrid();
    }catch(e){showToast(e.message)}
    picker.value="";
  });
  dialog.oncancel=e=>{if(submitButton.disabled)e.preventDefault()};
  form.addEventListener("submit",async event=>{
    event.preventDefault();
    if(!form.reportValidity()||submitButton.disabled)return;
    if(state.preview)return showToast("미리보기에서는 저장하지 않습니다.");
    drawDays();
    const payload=formPayload();
    if(!firstWork(payload))return showToast("작업일을 하루 이상 남겨주세요.");
    const url=fieldUrl("daily",payload.id);
    const text=msg=>submitButton.querySelector("span").textContent=msg;
    const files=state.pendingPhotos.map(p=>p.file);
    if(files.length&&!spans(payload,state.selectedDate)&&!window.confirm("선택한 날짜가 작업일에서 빠졌습니다. 사진을 "+firstWork(payload)+"에 등록할까요?"))return;
    let saved=false;
    form.querySelectorAll("button,input,textarea").forEach(el=>el.disabled=true);
    text("저장 중");
    try{
      const photos=await originals(url,files,text);
      const result=await fetchJson("/api/admin/worklog",{method:"POST",body:JSON.stringify(payload)});
      if((result.entry.endDate||result.entry.date)!==payload.endDate)throw Error("종료일이 반영되지 않았습니다.");
      saved=true;
      ignorePendingReload();
      if(!matches(result.entry)){filter.value="";projectFilter.value=result.entry.projectId||"";}
      if(!spans(result.entry,state.selectedDate))state.selectedDate=firstWork(result.entry);
      state.visibleMonth=parseDate(state.selectedDate);state.visibleMonth.setDate(1);
      result.entry.dailyPhotos=state.entries.find(e=>e.id===payload.id)?.dailyPhotos||0;
      state.entries=[result.entry,...state.entries.filter(e=>e.id!==result.entry.id)].sort((a,b)=>a.date.localeCompare(b.date));
      if(photos.length){
        const savedRecord=await postRecord(url,{kind:"work",day:state.selectedDate,photos,text:""});
        savedRecord.item?.photos?.forEach((photo,i)=>rememberImage(photo.id,files[i]));
      }
      result.entry.dailyPhotos+=photos.length;
      clearPendingPhotos();
      dialog.close();
      if (result.entry && state.loaded) render();
      else await reload();
      showToast(photos.length?"저장 완료 · 작업일지에서 원본 사진을 확인하세요.":"저장 완료 · 종료일 "+payload.endDate);
    }catch(error){
      if(error.status===401)onUnauthorized?.();
      else window.alert((saved?"일정은 저장됐습니다. 사진 연결 실패 · ":"")+error.message+" · 다시 저장해 주세요.");
    }finally{
      form.querySelectorAll("button,input,textarea").forEach(el=>el.disabled=false);
      text("저장");
    }
  });

  deleteButton.addEventListener("click", async () => {
    const id = String(form.elements.namedItem("id")?.value || "");
    if (!id || !window.confirm("일정과 기존 첨부사진을 삭제할까요? 날짜별 기록과 영수증이 있는 일정은 삭제하지 마세요.")) return;
    deleteButton.disabled = true;
    try {
      await fetchJson(`/api/admin/worklog?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      const hadSnapshot = state.loaded;
      ignorePendingReload();
      closeForm();
      if (hadSnapshot) {
        state.entries = state.entries.filter((entry) => entry.id !== id);
        render();
      } else {
        await reload();
      }
      showToast("업무일지를 삭제했습니다.");
    } catch (error) {
      if (error.status === 401) onUnauthorized?.();
      showToast(error.message || "업무일지를 삭제하지 못했습니다.");
    } finally {
      deleteButton.disabled = false;
    }
  });

  return {
    async activate(teamOnly=false) {
      const changed=teams.dedicated!==teamOnly;
      teams.setMode(teamOnly);
      if(teamOnly){
        if(state.loading)ignorePendingReload();
        render();
        if(!state.preview)await teams.load();
        return;
      }
      if(changed&&state.loaded)render();
      if (!state.loaded) await reload();
      else {refreshBillTotals();refreshLeave();if(!state.preview)teams.load();}
    },
    reload,refreshLeave,openMonthBills,
    enablePreview() {
      state.preview = true;
      state.loaded = false;
    },
    reset() {
      teams.reset();
      ignorePendingReload();
      if(transfer.open)transfer.close();if(viewer.open)viewer.close();toolsClose();epoch++;if(bills.open)bills.close();
      for(const href of recentImages.values())URL.revokeObjectURL(href);
      recentImages.clear();
      state.entries = [];
      list.replaceChildren();
      state.formPhotos=[];
      photoGrid.replaceChildren();
      state.loaded = false;
      monthCache=null;
      boardVersion++;boardRequest=null;boardUpdated=0;leaveFailed=false;board.replaceChildren();
      orders=[];absences=[];projectFilter.value="";filter.value="";render();
      clearPendingPhotos();
      if (dialog.open) dialog.close();
    }
  };
}

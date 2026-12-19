import {storagePanel,refreshStorage} from "./admin-storage.js";
import {
  ArrowRight,
  Building2,
  Ban,
  Boxes,
  CalendarPlus,
  CalendarCheck2,
  CalendarDays,
  Camera,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleCheckBig,
  CircleDollarSign,
  ClipboardList,
  Clock3,
  createIcons,
  Copy,
  DatabaseZap,
  Download,
  ExternalLink,
  Eye,
  Factory,
  FilePlus2,
  FileCheck2,
  FileDown,
  FileSpreadsheet,
  FileText,
  Files,
  FolderLock,
  Inbox,
  Landmark,
  LayoutDashboard,
  ListChecks,
  LoaderCircle,
  HardHat,
  LockKeyhole,
  LockKeyholeOpen,
  LogOut,
  MapPin,
  Menu,
  MessageCircle,
  Package,
  PackageMinus,
  PackagePlus,
  Plus,
  PlugZap,
  Printer,
  ReceiptText,
  RefreshCw,
  Save,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  SquarePen,
  Smartphone,
  Trash2,
  Truck,
  UserCheck,
  UserPlus,
  UserRound,
  Users,
  UsersRound,
  KeyRound,
  Pencil,
  Workflow,
  X
} from "lucide";
import { setupDocumentEditor } from "./admin-document.js";
import { setupOperations } from "./admin-operations.js";
import { setupUserManagement } from "./admin-users.js";
import { setupWorklog } from "./admin-worklog.js";
import { usageGroups, usageLabel } from "./admin-receipt-usage.js";

const iconSet = {
  ArrowRight,
  Ban,
  Boxes,
  Building2,
  CalendarPlus,
  CalendarCheck2,
  CalendarDays,
  Camera,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleCheckBig,
  CircleDollarSign,
  ClipboardList,
  Clock3,
  Copy,
  DatabaseZap,
  Download,
  ExternalLink,
  Eye,
  Factory,
  FilePlus2,
  FileCheck2,
  FileDown,
  FileSpreadsheet,
  FileText,
  Files,
  FolderLock,
  Inbox,
  Landmark,
  LayoutDashboard,
  ListChecks,
  LoaderCircle,
  HardHat,
  LockKeyhole,
  LockKeyholeOpen,
  LogOut,
  MapPin,
  Menu,
  MessageCircle,
  Package,
  PackageMinus,
  PackagePlus,
  Plus,
  PlugZap,
  Printer,
  ReceiptText,
  RefreshCw,
  Save,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  SquarePen,
  Smartphone,
  Trash2,
  Truck,
  UserCheck,
  UserPlus,
  UserRound,
  Users,
  UsersRound,
  KeyRound,
  Pencil,
  Workflow,
  X
};

const integrationMeta = {
  estimate: {
    title: "견적 ERP",
    copy: "견적, 거래처, 수주 데이터를 확인하려면 사용 중인 견적 ERP를 연결해야 합니다.",
    requirement: "서비스 이름, 접속 주소, API 제공 여부, 담당자 계정 정책"
  },
  tax: {
    title: "세무·회계 업무대장",
    copy: "같은 업무포털 안에서 입출금, 증빙과 세무 일정을 직접 관리합니다.",
    requirement: "직원별 세무·회계 권한이 필요합니다."
  }
};

const previewOverview = {
  ok: true,
  generatedAt: new Date().toISOString(),
  user: {
    id: "01000000000",
    phone: "01000000000",
    name: "총책임자",
    title: "총책임자",
    role: "owner",
    status: "active",
    permissions: ["worklog", "production", "inventory", "estimate", "tax", "clients", "documents"]
  },
  company: { name: "주식회사 에스앤", phone: "031-852-2918", fax: "031-852-2919" },
  summary: {
    tasks: { value: "3건", label: "오늘 1건 · 이번 달 3건" },
    production: { value: "1건", label: "오늘 1건 · 생산완료 0건" },
    inventory: { value: "1종", label: "전체 수량 24" },
    estimates: { value: "1건", label: "오늘 1건 · 이번 달 1건" }
  },
  recentEstimates: [
    { date: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date()), clientName: "거래처 예시", title: "디자인난간 제작·설치" }
  ],
  integrations: {
    estimate: { name: "견적 ERP", connected: false, status: "연결 전", url: null },
    tax: { name: "세무·회계 업무대장", connected: true, status: "사용 가능", url: "/admin/tax", internal: true }
  },
  session: { expiresAt: new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString() }
};

const state = {
  overview: previewOverview,
  user: previewOverview.user,
  currentModule: "dashboard",
  toastTimer: null
};

let worklog;
let operations;
let userManagement;

const body = document.body;
const loginForm = document.querySelector("[data-login-form]");
const loginMessage = document.querySelector("[data-login-message]");
const activationForm = document.querySelector("[data-activation-form]");
const activationMessage = document.querySelector("[data-activation-message]");
const sidebar = document.querySelector("[data-sidebar]");
const dialog = document.querySelector("[data-integration-dialog]");
const toast = document.querySelector("[data-toast]");
const sidebarScrim = document.querySelector("[data-sidebar-scrim]");
const mobileMoreButton = document.querySelector("[data-mobile-more]");
const mobileQuickModules = new Set(["dashboard", "tasks"]);
const installHelpDialog = document.querySelector("[data-install-help-dialog]");
const openChromeButton = document.querySelector("[data-open-chrome]");
let deferredInstallPrompt = null;

function isStandaloneApp() {
  return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
}

function updateInstallUi() {
  const installed = isStandaloneApp();
  const promptReady = Boolean(deferredInstallPrompt);
  body.classList.toggle("is-standalone", installed);
  document.querySelectorAll("[data-install-app]").forEach((button) => {
    button.hidden = installed;
    button.dataset.installReady = promptReady ? "true" : "false";
    button.title = promptReady ? "업무앱 설치" : "업무앱 설치 방법";
    const label = button.querySelector("[data-install-label]");
    if (label) label.textContent = promptReady ? "앱 설치" : "설치 안내";
  });
  const installCard = document.querySelector("[data-app-install-card]");
  if (installCard) installCard.hidden = installed;
}

function setInstallHelpSteps(steps) {
  const list = installHelpDialog?.querySelector("[data-install-help-steps]");
  if (!list) return;
  list.replaceChildren(...steps.map((step, index) => {
    const item = document.createElement("li");
    const number = document.createElement("strong");
    const copy = document.createElement("span");
    number.textContent = String(index + 1);
    copy.textContent = step;
    item.append(number, copy);
    return item;
  }));
}

function openInstallHelp() {
  if (!installHelpDialog) {
    showToast("Chrome 메뉴에서 '앱 설치' 또는 '홈 화면에 추가'를 선택하세요.");
    return;
  }

  const userAgent = navigator.userAgent.toLowerCase();
  const isIos = /iphone|ipad|ipod/.test(userAgent);
  const isAndroid = /android/.test(userAgent);
  const isEmbedded = /(kakaotalk|naver|daumapps|instagram|fban|fbav|line\/|; wv\))/.test(userAgent);
  const title = installHelpDialog.querySelector("[data-install-help-title]");
  const copy = installHelpDialog.querySelector("[data-install-help-copy]");
  const note = installHelpDialog.querySelector("[data-install-help-note]");

  if (isIos) {
    title.textContent = "iPhone에 업무앱 설치";
    copy.textContent = "Safari에서 SN 업무포털을 연 뒤 홈 화면에 추가해 주세요.";
    setInstallHelpSteps(["Safari에서 snplus.ai.kr/admin을 엽니다.", "화면 아래 공유 버튼을 누릅니다.", "홈 화면에 추가를 선택합니다."]);
    note.textContent = "iPhone은 Safari의 홈 화면에 추가 기능으로 설치합니다.";
  } else if (isAndroid) {
    title.textContent = "Android에 업무앱 설치";
    copy.textContent = isEmbedded
      ? "현재 열린 앱 안의 브라우저는 웹앱 설치를 지원하지 않습니다. Chrome에서 다시 열어 주세요."
      : "Chrome에서 SN 업무포털을 연 뒤 앱 설치를 선택해 주세요.";
    setInstallHelpSteps(["아래 버튼으로 Chrome에서 업무포털을 엽니다.", "오른쪽 위 점 3개 메뉴를 누릅니다.", "앱 설치 또는 홈 화면에 추가를 선택합니다."]);
    note.textContent = "현재 Play 스토어 등록 전이며, Chrome에서 안전하게 바로 설치하는 웹앱입니다.";
  } else {
    title.textContent = "컴퓨터에 업무앱 설치";
    copy.textContent = "Chrome 또는 Edge에서 SN 업무포털을 독립 앱처럼 설치할 수 있습니다.";
    setInstallHelpSteps(["Chrome 또는 Edge에서 업무포털을 엽니다.", "주소창의 설치 아이콘 또는 브라우저 메뉴를 누릅니다.", "SN 업무포털 설치를 선택합니다."]);
    note.textContent = "설치 메뉴가 바로 보이지 않으면 페이지를 한 번 새로고침해 주세요.";
  }

  if (openChromeButton) openChromeButton.hidden = !isAndroid;
  installHelpDialog.showModal();
}

async function installWorkspaceApp() {
  if (isStandaloneApp()) {
    showToast("이미 SN 업무앱으로 실행 중입니다.");
    return;
  }

  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    const choice = await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    if (choice?.outcome === "accepted") showToast("SN 업무앱 설치를 시작했습니다.");
    updateInstallUi();
    return;
  }

  openInstallHelp();
}

function syncMobileMoreState(menuOpen = sidebar?.classList.contains("is-open")) {
  const representsCurrentModule = !mobileQuickModules.has(state.currentModule);
  mobileMoreButton?.classList.toggle("is-active", Boolean(menuOpen));
  mobileMoreButton?.classList.toggle("is-current", representsCurrentModule);
  mobileMoreButton?.setAttribute("aria-current", representsCurrentModule ? "page" : "false");
  mobileMoreButton?.setAttribute("aria-expanded", menuOpen ? "true" : "false");
}

function closeMobileMenu() {
  sidebar?.classList.remove("is-open");
  body.classList.remove("mobile-menu-open");
  syncMobileMoreState(false);
}

function toggleMobileMenu() {
  const isOpen = !sidebar?.classList.contains("is-open");
  sidebar?.classList.toggle("is-open", isOpen);
  body.classList.toggle("mobile-menu-open", isOpen);
  syncMobileMoreState(isOpen);
}

function initializeMobileApp() {
  updateInstallUi();

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    updateInstallUi();
  });
  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    updateInstallUi();
    showToast("SN 업무앱 설치가 완료되었습니다.");
  });
  window.matchMedia("(display-mode: standalone)").addEventListener?.("change", updateInstallUi);

  document.querySelectorAll("[data-install-app]").forEach((button) => {
    button.addEventListener("click", installWorkspaceApp);
  });

  document.querySelectorAll("[data-install-help-close]").forEach((button) => {
    button.addEventListener("click", () => installHelpDialog?.close());
  });
  installHelpDialog?.addEventListener("click", (event) => {
    if (event.target === installHelpDialog) installHelpDialog.close();
  });

  if (import.meta.env.PROD && "serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).then((registration) => {
      registration.update().catch(() => undefined);
    }).catch((error) => {
      console.warn("SN workspace service worker registration failed", error);
    });
  }
}

// Render a single SVG per distinct symbol. Existing SVGs stay attached.
const iconTemplates = new Map();
function refreshIcons(root = document) {
  const placeholders = root.querySelectorAll("i[data-lucide]");
  const staging = document.createElement("div");
  for (const tag of placeholders) {
    const name = tag.dataset.lucide;
    if (iconTemplates.has(name)) continue;
    const marker = document.createElement("i");
    marker.dataset.lucide = name;
    staging.append(marker);
    iconTemplates.set(name, null);
  }
  if (staging.childElementCount) {
    createIcons({root:staging,icons:iconSet,attrs:{"aria-hidden":"true","stroke-width":2}});
    for (const svg of staging.querySelectorAll("svg")) iconTemplates.set(svg.dataset.lucide,svg);
  }
  for (const tag of placeholders) {
    const icon = iconTemplates.get(tag.dataset.lucide)?.cloneNode(true);
    if (!icon) continue;
    if (tag.attributes.length > 1) for (const attr of tag.attributes) {
      if (attr.name === "class") icon.classList.add(...tag.classList);
      else icon.setAttribute(attr.name,attr.value);
    }
    tag.replaceWith(icon);
  }
}

refreshIcons();

const modulePermissions = {
  dashboard: "",
  production: "production",
  office: "worklog",
  inventory: "inventory",
  estimate: "estimate",
  tax: "tax",
  clients: "clients",
  tasks: "worklog",
  teams: "worklog",
  "document-editor": "estimate",
  templates: "documents",
  documents: "documents",
  users: "owner",
  settings: "owner"
};

function setAuthState(value) {
  storagePanel(value==="authenticated"&&state.overview!==previewOverview?state.user:null);
  const leaving=body.dataset.authState==="authenticated"&&value!=="authenticated";
  body.dataset.authState = value;
  if(leaving){
    worklog?.reset();
    operations?.reset();
    userManagement?.reset();
    showModule("dashboard");
  }
  if(value!=="authenticated"){
    costRequest++;costLast=0;costPending=false;costByUsage=false;spending=[];costBody.replaceChildren();costMonth.value="";costs.hidden=true;
    costObserver?.disconnect();
  } else scheduleCosts();
}

function canUsePermission(permission) {
  if (!permission) return true;
  if (state.user?.role === "owner") return true;
  if (permission === "owner") return false;
  return Array.isArray(state.user?.permissions) && state.user.permissions.includes(permission);
}

function canUseModule(moduleName) {
  return canUsePermission(modulePermissions[moduleName] ?? "");
}

function setAccessHidden(element, hidden) {
  if (!element) return;
  if (hidden) element.dataset.accessHidden = "true";
  else delete element.dataset.accessHidden;
}

function applyAccessControls() {
  document.querySelectorAll("[data-module]").forEach((element) => {
    setAccessHidden(element, !canUseModule(element.dataset.module));
  });
  document.querySelectorAll("[data-module-view]").forEach((element) => {
    setAccessHidden(element, !canUseModule(element.dataset.moduleView));
  });
  document.querySelectorAll("[data-go-module]").forEach((element) => {
    setAccessHidden(element, !canUseModule(element.dataset.goModule));
  });
  document.querySelectorAll("[data-open-settings], [data-owner-only]").forEach((element) => {
    setAccessHidden(element, state.user?.role !== "owner");
  });
  document.querySelectorAll("[data-integration]").forEach((element) => {
    setAccessHidden(element, !canUsePermission(element.dataset.integration));
  });
  document.querySelectorAll("[data-create-document]").forEach((element) => {
    setAccessHidden(element, !canUsePermission("estimate"));
  });
  document.querySelectorAll('a[href^="/api/admin/template"]').forEach((element) => {
    setAccessHidden(element, !canUsePermission("documents"));
  });
  setAccessHidden(document.querySelector("[data-staff-create]"), !state.user?.canCreateStaff && state.user?.role!=="owner");
  if (!canUseModule(state.currentModule)) showModule("dashboard");
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, {
    credentials: "same-origin",
    cache: "no-store",
    ...options,
    headers: {
      Accept: "application/json",
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.headers ?? {})
    }
  });

  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) {
    throw new Error("ADMIN_API_UNAVAILABLE");
  }

  const payload = await response.json();
  if (!response.ok) {
    const error = new Error(payload.message || "요청을 처리하지 못했습니다.");
    error.status = response.status;
    error.payload = payload;
    throw error;
  }
  if(options.method && options.method!=="GET" && (url==="/api/admin/worklog" || url.startsWith("/api/admin/worklog?id=") || url.startsWith("/api/admin/worklog-photo?receipt=1")) && !url.includes("&part=")){
    costLast=0;
    if(costPending){costRequest++;costPending=false}
    if(state.currentModule==="dashboard")scheduleCosts();
  }
  return payload;
}

function formatDate(date, options) {
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    ...options
  }).format(date);
}

function showToast(message) {
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add("is-visible");
  window.clearTimeout(state.toastTimer);
  state.toastTimer = window.setTimeout(() => toast.classList.remove("is-visible"), 2600);
}

function setPill(element, integration) {
  element.textContent = integration.status || (integration.connected ? "연결됨" : "연결 전");
  element.classList.toggle("is-connected", integration.connected);
  element.classList.toggle("is-pending", !integration.connected);
}

function applyOverviewSummary(key, summary = {}) {
  const safeSummary = summary || {};
  document.querySelectorAll(`[data-summary="${key}"]`).forEach((element) => {
    element.textContent = safeSummary.value ?? "상세 확인";
  });
  document.querySelectorAll(`[data-summary-note="${key}"]`).forEach((element) => {
    element.textContent = safeSummary.label || "해당 업무 화면에서 확인해 주세요.";
  });
}

function applyOverview(overview) {
  state.overview = overview;
  state.user = overview.user || state.user;
  document.querySelectorAll("[data-user-name]").forEach((element) => {
    element.textContent = state.user?.name || "관리자";
  });
  document.querySelectorAll("[data-user-role]").forEach((element) => {
    element.textContent = state.user?.role === "owner"
      ? "총책임자 · 모든 권한"
      : `${state.user?.title || "직원"} · 모든 업무`;
  });
  applyAccessControls();

  const today = new Date();
  document.querySelectorAll("[data-today-label]").forEach((element) => {
    element.textContent = `${formatDate(today, { year: "numeric", month: "long", day: "numeric", weekday: "long" })}`;
  });

  for (const [key, summary] of Object.entries(overview.summary ?? {})) {
    applyOverviewSummary(key, summary);
  }

  const recentEstimateBody = document.querySelector("[data-recent-estimates]");
  if (recentEstimateBody) {
    const entries = Array.isArray(overview.recentEstimates) ? overview.recentEstimates : [];
    const emptyTitle = overview.summaryMode === "detail-only"
      ? "사용량 보호를 위해 견적 관리에서 확인하세요."
      : "등록된 견적 일정이 없습니다.";
    const emptyCopy = overview.summaryMode === "detail-only"
      ? "견적 관리 화면을 열면 필요한 자료만 불러옵니다."
      : "견적 관리에서 첫 일정을 등록해 주세요.";
    recentEstimateBody.innerHTML = entries.length
      ? entries.map((entry) => `<tr><td>${String(entry.date || "").replaceAll("-", ".")}</td><td>${escapeTableText(entry.clientName || "미지정")}</td><td>${escapeTableText(entry.title || "")}</td></tr>`).join("")
      : `<tr class="empty-row"><td colspan="3"><i data-lucide="database-zap"></i><strong>${emptyTitle}</strong><span>${emptyCopy}</span></td></tr>`;
    refreshIcons(recentEstimateBody);
  }

  for (const [key, integration] of Object.entries(overview.integrations ?? {})) {
    document.querySelectorAll(`[data-integration-pill="${key}"]`).forEach((element) => setPill(element, integration));
    document.querySelectorAll(`[data-nav-status="${key}"]`).forEach((element) => {
      element.textContent = integration.status || (integration.connected ? "연결됨" : "연결 전");
      element.classList.toggle("is-connected", integration.connected);
    });
    document.querySelectorAll(`[data-integration-title="${key}"]`).forEach((element) => {
      element.textContent = integration.status;
    });
    document.querySelectorAll(`[data-integration-copy="${key}"]`).forEach((element) => {
      element.textContent = integration.connected
        ? (integration.internal ? "같은 업무포털 안에서 바로 사용할 수 있습니다." : "연결 주소가 등록되었습니다. 외부 ERP는 새 창에서 열립니다.")
        : integrationMeta[key].copy;
    });
    document.querySelectorAll(`[data-integration-action="${key}"]`).forEach((element) => {
      element.textContent = integration.internal ? "업무대장 열기" : (integration.connected ? "ERP 열기" : "ERP 연결 준비");
    });
  }

  const expiry = overview.session?.expiresAt ? new Date(overview.session.expiresAt) : null;
  document.querySelectorAll("[data-session-expiry]").forEach((element) => {
    element.textContent = expiry && !Number.isNaN(expiry.getTime())
      ? `현재 세션 만료: ${formatDate(expiry, { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })}`
      : "세션 만료 시간을 확인할 수 없습니다.";
  });
}

function escapeTableText(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

const costs=document.querySelector("#sn-costs");
const costBody=costs.querySelector("[data-cost-body]"),costMonth=costs.querySelector("input");
let spending=[],costRequest=0,costByUsage=false;
function koreaMonth(){
  return new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Seoul",year:"numeric",month:"2-digit"}).format(new Date()).slice(0,7);
}
async function paintUsageCosts(panel,month,showReceipts){
  panel.textContent="사용내역을 불러오는 중…";
  try{
    const result=await fetchJson("/api/admin/worklog-photo?receipt=1&month="+encodeURIComponent(month));
    if(!panel.isConnected)return;
    if(result.usageAvailable===false)throw Error("USAGE_UNAVAILABLE");
    const groups=usageGroups(result.rows);
    panel.replaceChildren();
    if(!groups.length)panel.textContent="이번 달에 등록된 영수증이 없습니다.";
    for(const group of groups){
      const button=document.createElement("button"),label=document.createElement("span");
      const count=document.createElement("small"),amount=document.createElement("b");
      label.textContent=usageLabel(group.name);
      count.textContent=group.count+"장"+(group.missing?" · 금액 미입력 "+group.missing+"장":"");
      amount.textContent=group.total.toLocaleString("ko-KR")+"원";
      button.type="button";label.append(count);button.append(label,amount);
      button.onclick=()=>showReceipts(false,group.name);
      panel.append(button);
    }
  }catch{
    const retry=document.createElement("button");retry.type="button";retry.textContent="사용내역 다시 불러오기";
    retry.onclick=()=>paintUsageCosts(panel,month,showReceipts);
    panel.replaceChildren(retry);
  }
}
function paintCosts(){
  const month=costMonth.value||koreaMonth();
  costMonth.value=month;
  const money=n=>n.toLocaleString("ko-KR");
  const rows=spending.map(s=>({...s,selected:s.months[month]?.sum||0,all:Object.values(s.months).reduce((n,b)=>n+b.sum,0)}));
  const sites=rows.filter(s=>!["factory","outing"].includes(s.id)).sort((a,b)=>b.selected-a.selected||b.all-a.all);
  const sum=(arr,k)=>arr.reduce((n,r)=>n+r[k],0);
  const missing=rows.reduce((n,r)=>n+(r.months[month]?.missing||0),0);
  const missingAll=rows.reduce((n,r)=>n+Object.values(r.months).reduce((v,b)=>v+b.missing,0),0);
  const line=(name,x,y,detail="",cls="")=>'<tr class="'+cls+'"><td>'+escapeTableText(name)+(detail?'<small>'+escapeTableText(detail)+'</small>':'')+'</td><td>'+money(x)+'</td><td>'+money(y)+'</td></tr>';
  let html='<div class="cost-totals"><div>선택 월 합계<strong>'+money(sum(rows,"selected"))+'원</strong></div><div>전체 기간 누적<strong>'+money(sum(rows,"all"))+'원</strong></div></div>';
  html+='<div class="cost-view" role="group" aria-label="지출 구분"><button type="button" aria-pressed="'+!costByUsage+'">현장별</button><button type="button" aria-pressed="'+costByUsage+'">사용내역별</button></div>';
  html+='<table'+(costByUsage?' hidden':'')+'><thead><tr><th>현장별 지출 (원)</th><th>'+Number(month.slice(5))+'월</th><th>전체 누적</th></tr></thead><tbody>';
  for(const site of sites)html+=line(site.title,site.selected,site.all,site.detail);
  html+=line("현장 소계",sum(sites,"selected"),sum(sites,"all"),"","cost-sub");
  for(const [id,label] of [["factory","공장 카드"],["outing","외근·기타"]]){
    const r=rows.find(x=>x.id===id);
    html+=line(label,r?.selected||0,r?.all||0);
  }
  const monthlyActions='<div class="sn-expense-actions"><button type="button" data-cost-all>월별 영수증 보기</button>'+
    (missing?'<button type="button" data-cost-missing>금액 미입력 '+missing+'장</button>':'')+'</div>';
  costBody.innerHTML=html+'</tbody></table>'+(costByUsage?'<div class="cost-usage"></div>':'')+monthlyActions+'<p>입력한 금액 기준입니다. 전체 기간 중 금액이 없는 영수증은 '+missingAll+'장입니다.</p>';
  if((state.user?.role==="owner"||state.user?.canCreateStaff)&&!costByUsage){
    const panel=document.createElement("section"),preview=document.createElement("button");
    const url="/api/admin/worklog-photo?receipt=1&adjust=1",headers={"X-SN-Adjust":"reviewed"};
    preview.className="secondary-button";preview.type="button";preview.textContent="영수증 정리 검토";
    panel.append(preview);costBody.append(panel);
    preview.onclick=async()=>{
      preview.disabled=true;
      try{
        const data=await fetchJson(url,{headers});
        if(data.done){panel.textContent="영수증 정리 완료";return}
        panel.innerHTML='<h3>영수증 정리 검토</h3><p></p><label class="worklog-field">첫 영수증의 실제 결제액 (원)<input name="adjusted" inputmode="numeric" /></label><p></p><label class="worklog-field">통합 현장명<input name="combined" /></label><p>작업 일정과 원본은 유지하고 지출만 합칩니다.</p><button type="button" class="primary-button">금액 정정 · 이동 · 합산 적용</button><output role="status"></output>';
        const [move,group]=panel.querySelectorAll("p");
        move.textContent=data.date+" 외근·기타 "+data.amounts.map(a=>money(a)+"원").join(", ")+" → "+data.destination;
        group.textContent=data.sites.map(s=>s.title+" "+s.count+"장 "+money(s.sum)+"원").join(" + ");
        const apply=panel.querySelector("button"),out=panel.querySelector("output");
        apply.onclick=async()=>{
          apply.disabled=true;out.textContent="저장 확인 중…";
          const [price,name]=panel.querySelectorAll("input");
          try{
            await fetchJson(url,{method:"POST",headers,body:JSON.stringify({version:data.version,amount:Number(price.value),title:name.value.trim()})});
            panel.textContent="영수증 정리 완료";await loadCosts(true);
          }catch(e){out.textContent=e.message;apply.disabled=false}
        };
      }catch(e){preview.disabled=false;panel.append(e.message)}
    };
  }
  const showReceipts=(missingOnly,usage=null)=>worklog.openMonthBills(month,missingOnly,new Map(sites.map(site=>[site.id,site.title])),usage);
  costBody.querySelectorAll(".cost-view button").forEach((button,index)=>{
    button.onclick=()=>{
      if(costByUsage===(index===1))return;
      costByUsage=index===1;paintCosts();
      costBody.querySelector('.cost-view [aria-pressed="true"]').focus({preventScroll:true});
    };
  });
  if(costByUsage)paintUsageCosts(costBody.querySelector(".cost-usage"),month,showReceipts);
  costBody.querySelector("[data-cost-all]").onclick=()=>showReceipts(false);
  const pending=costBody.querySelector("[data-cost-missing]");
  if(pending)pending.onclick=()=>showReceipts(true);
}
costMonth.onchange=paintCosts;
let costPending=false,costLast=0;
const costObserver=typeof IntersectionObserver==="function"?new IntersectionObserver(items=>{
  if(items.some(i=>i.isIntersecting)&&state.currentModule==="dashboard"){
    costObserver.disconnect();
    loadCosts();
  }
},{rootMargin:"240px"}):null;
function scheduleCosts(){
  costs.hidden=body.dataset.authState!=="authenticated"||state.overview===previewOverview||!canUseModule("tasks");
  if(costs.hidden||state.currentModule!=="dashboard")return;
  if(!costMonth.value)costMonth.value=koreaMonth();
  if(costLast&&Date.now()-costLast<30000)return;
  if(!costLast){costMonth.disabled=true;costBody.textContent="영수증 집계 준비 중…"}
  if(costObserver)costObserver.observe(costs);
  else loadCosts();
}
async function loadCosts(force=false){
  if(!force&&(costPending||(costLast&&Date.now()-costLast<30000)))return;
  const seq=++costRequest;
  costs.hidden=body.dataset.authState!=="authenticated"||state.overview===previewOverview||!canUseModule("tasks");
  if(costs.hidden){costMonth.value="";return}
  if(!costMonth.value)costMonth.value=koreaMonth();
  costPending=true;costMonth.disabled=true;costBody.textContent="영수증 집계 중…";
  try{
    const data=await fetchJson("/api/admin/worklog-photo?receipt=1&dashboard=1");
    if(seq!==costRequest)return;
    spending=data.sites;paintCosts();costMonth.disabled=false;costLast=Date.now();
  }catch{
    if(seq!==costRequest)return;
    costBody.innerHTML='<button type="button" class="secondary-button">지출 내역 다시 불러오기</button>';
    costLast=0;costBody.querySelector("button").onclick=()=>loadCosts(true);
  }finally{if(seq===costRequest)costPending=false}
}
function showModule(moduleName) {
  if (moduleName === "tax") {
    if (!canUseModule("tax")) {
      showToast("세무·회계 업무를 사용할 권한이 없습니다. 총책임자에게 문의해 주세요.");
      return;
    }
    const isPreview = import.meta.env.DEV && new URLSearchParams(window.location.search).has("ui-preview");
    window.location.assign(isPreview ? "/tax-dashboard.html?ui-preview=1" : "/admin/tax");
    return;
  }
  // The staff team view reuses the field calendar, with its own navigation and filters.
  const requested = moduleName === "teams" || document.querySelector(`[data-module-view="${moduleName}"]`) ? moduleName : "dashboard";
  const viewName = requested === "teams" ? "tasks" : requested;
  if (!canUseModule(requested)) {
    showToast("이 업무를 사용할 권한이 없습니다. 총책임자에게 문의해 주세요.");
    return;
  }
  state.currentModule = requested;
  document.querySelectorAll("[data-module-view]").forEach((view) => {
    view.classList.toggle("is-active", view.dataset.moduleView === viewName);
  });
  document.querySelectorAll("[data-module]").forEach((button) => {
    const active = button.dataset.module === requested;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-current", active ? "page" : "false");
  });
  closeMobileMenu();
  document.querySelector("#admin-main")?.focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: "instant" });
  if (requested === "dashboard") {scheduleCosts();refreshStorage();if(body.dataset.authState==="authenticated")worklog?.refreshLeave();}
  if (viewName === "tasks") worklog?.activate(requested === "teams");
  if (["estimate", "production", "office", "inventory"].includes(requested)) operations?.activate(requested);
  if (requested === "users") userManagement?.activate();
}

const documentEditor = setupDocumentEditor({
  fetchJson,
  showModule,
  showToast,
  onEstimateSaved: (entry) => operations?.applyEstimate(entry),
  onUnauthorized: () => {
    setAuthState("login");
    showToast("보안 세션이 만료되었습니다.");
  }
});
worklog = setupWorklog({
  fetchJson,
  showToast,
  onReceiptSaved: row => operations?.receiptSaved(row),
  onUnauthorized: () => {
    setAuthState("login");
    showToast("보안 세션이 만료되었습니다.");
  },
  refreshIcons
});
operations = setupOperations({
  fetchJson,
  showToast,
  refreshIcons,
  openFactoryBills: worklog.openFactoryBills,
  canReadReceipts: () => canUsePermission("worklog"),
  openEstimateDocument: (entry) => documentEditor.open("estimate", entry.document),
  onUnauthorized: (error) => {
    if (error?.status === 401) {
      setAuthState("login");
      showToast("보안 세션이 만료되었습니다.");
    } else {
      showModule("dashboard");
      showToast("이 업무를 사용할 권한이 없습니다.");
    }
  }
});
userManagement = setupUserManagement({
  fetchJson,
  showToast,
  refreshIcons,
  onUnauthorized: (error) => {
    if (error?.status === 401) {
      setAuthState("login");
      showToast("보안 세션이 만료되었습니다.");
    } else {
      showModule("dashboard");
      showToast("직원·권한 관리는 총책임자만 사용할 수 있습니다.");
    }
  }
});

function openIntegrationDialog(key) {
  if (key === "tax") {
    showModule("tax");
    return;
  }
  const meta = integrationMeta[key];
  const integration = state.overview.integrations?.[key];
  if (!meta || !integration || !dialog) return;

  dialog.querySelector("[data-dialog-title]").textContent = meta.title;
  dialog.querySelector("[data-dialog-copy]").textContent = integration.connected
    ? "등록된 ERP로 이동할 수 있습니다. 로그인 정보는 해당 ERP에서 직접 입력합니다."
    : meta.copy;
  dialog.querySelector("[data-dialog-requirement]").textContent = meta.requirement;
  dialog.querySelector("[data-dialog-status]").textContent = integration.status;

  const openLink = dialog.querySelector("[data-dialog-open]");
  if (integration.connected && integration.url) {
    openLink.href = integration.url;
    openLink.hidden = false;
  } else {
    openLink.removeAttribute("href");
    openLink.hidden = true;
  }

  dialog.showModal();
}

async function loadOverview({ notify = false } = {}) {
  const overview = await fetchJson("/api/admin/overview");
  applyOverview(overview);
  if(state.currentModule==="dashboard") worklog?.refreshLeave(notify);
  if(body.dataset.authState==="authenticated"&&state.currentModule==="dashboard")await loadCosts(true);
  if (notify) showToast("업무 현황을 새로 확인했습니다.");
}

async function initialize() {
  const previewParams = new URLSearchParams(window.location.search);
  const isLocalPreview = import.meta.env.DEV && previewParams.has("ui-preview");
  if (isLocalPreview) {
    applyOverview(previewOverview);
    setAuthState("authenticated");
    worklog.enablePreview();
    operations.enablePreview();
    userManagement.enablePreview();
    if (previewParams.get("module") === "document-editor") {
      documentEditor.open(previewParams.get("doc") || "estimate");
    } else {
      showModule(previewParams.get("module") || "dashboard");
    }
    return;
  }

  try {
    // Overview already validates the session and reads the active employee.
    await loadOverview();
    setAuthState("authenticated");
  } catch (error) {
    if (error.status === 503 && error.payload?.configured === false) {
      setAuthState("setup");
      return;
    }
    setAuthState("login");
    if (loginMessage && error.status !== 401) {
      loginMessage.textContent = error.message === "ADMIN_API_UNAVAILABLE"
        ? "관리자 API를 확인할 수 없습니다. 배포 환경에서 다시 접속해 주세요."
        : "관리자 세션을 확인하지 못했습니다. 다시 로그인해 주세요.";
    }
  }
}

function setAuthMode(mode) {
  const requested = mode === "activate" ? "activate" : "login";
  body.dataset.authMode = requested;
  document.querySelectorAll("[data-auth-mode]").forEach((button) => {
    const active = button.dataset.authMode === requested;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-selected", active ? "true" : "false");
  });
  document.querySelectorAll("[data-auth-panel]").forEach((panel) => {
    panel.hidden = panel.dataset.authPanel !== requested;
  });
  loginMessage.textContent = "";
  activationMessage.textContent = "";
}

loginForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  loginMessage.textContent = "";
  const submitButton = loginForm.querySelector("button[type='submit']");
  const formData = new FormData(loginForm);
  const payload = {
    username: String(formData.get("username") ?? "").trim(),
    password: String(formData.get("password") ?? "")
  };

  if (!payload.username || payload.password.length < 10) {
    loginMessage.textContent = "아이디와 비밀번호를 확인해 주세요.";
    return;
  }

  submitButton.disabled = true;
  submitButton.querySelector("span").textContent = "확인 중";
  try {
    await fetchJson("/api/admin/login", { method: "POST", body: JSON.stringify(payload) });
    loginForm.reset();
    await loadOverview();
    setAuthState("authenticated");
  } catch (error) {
    if (error.status === 503 && error.payload?.configured === false) {
      setAuthState("setup");
    } else if (error.payload?.activationRequired) {
      const phone = payload.username.replace(/\D/g, "");
      setAuthMode("activate");
      activationForm.elements.username.value = phone;
      activationMessage.textContent = error.message;
      activationForm.elements.activationCode.focus();
    } else {
      loginMessage.textContent = error.message || "로그인하지 못했습니다.";
    }
  } finally {
    submitButton.disabled = false;
    submitButton.querySelector("span").textContent = "로그인";
  }
});

activationForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  activationMessage.textContent = "";
  const submitButton = activationForm.querySelector("button[type='submit']");
  const formData = new FormData(activationForm);
  const payload = {
    username: String(formData.get("username") ?? "").replace(/\D/g, ""),
    activationCode: String(formData.get("activationCode") ?? "").trim().toUpperCase(),
    password: String(formData.get("password") ?? ""),
    passwordConfirm: String(formData.get("passwordConfirm") ?? "")
  };
  const passwordValid = payload.password.length >= 10
    && /[A-Za-z가-힣]/.test(payload.password)
    && /\d/.test(payload.password);
  if (!payload.username || payload.activationCode.length !== 10 || !passwordValid || payload.password !== payload.passwordConfirm) {
    activationMessage.textContent = "전화번호, 등록코드와 비밀번호 확인란을 확인해 주세요.";
    return;
  }

  submitButton.disabled = true;
  submitButton.querySelector("span").textContent = "등록 중";
  try {
    await fetchJson("/api/admin/activate", { method: "POST", body: JSON.stringify(payload) });
    activationForm.reset();
    await loadOverview();
    setAuthState("authenticated");
    showModule("dashboard");
    showToast("비밀번호 등록이 완료되었습니다.");
  } catch (error) {
    activationMessage.textContent = error.message || "비밀번호를 등록하지 못했습니다.";
  } finally {
    submitButton.disabled = false;
    submitButton.querySelector("span").textContent = "비밀번호 만들고 시작";
  }
});

document.querySelectorAll("[data-auth-mode]").forEach((button) => {
  button.addEventListener("click", () => setAuthMode(button.dataset.authMode));
});

document.querySelectorAll("[data-password-toggle]").forEach((button) => {
  button.addEventListener("click", () => {
    const form = button.dataset.passwordToggle === "activate" ? activationForm : loginForm;
    const inputs = form?.querySelectorAll('input[name="password"], input[name="passwordConfirm"]');
    if (!inputs?.length) return;
    const reveal = inputs[0].type === "password";
    inputs.forEach((input) => { input.type = reveal ? "text" : "password"; });
    button.setAttribute("aria-label", reveal ? "비밀번호 숨기기" : "비밀번호 보기");
    button.classList.toggle("is-visible", reveal);
  });
});

document.querySelectorAll("[data-module]").forEach((button) => {
  button.addEventListener("click", () => showModule(button.dataset.module));
});

document.querySelectorAll("[data-go-module]").forEach((button) => {
  button.addEventListener("click", () => showModule(button.dataset.goModule));
});

document.querySelectorAll("[data-create-document]").forEach((button) => {
  button.addEventListener("click", () => documentEditor.open(button.dataset.createDocument));
});

document.querySelectorAll("[data-open-settings]").forEach((button) => {
  button.addEventListener("click", () => showModule("settings"));
});

document.querySelectorAll("[data-integration]").forEach((button) => {
  button.addEventListener("click", () => openIntegrationDialog(button.dataset.integration));
});

document.querySelectorAll("[data-dialog-close]").forEach((button) => {
  button.addEventListener("click", () => dialog?.close());
});

dialog?.addEventListener("click", (event) => {
  if (event.target === dialog) dialog.close();
});

document.querySelector("[data-menu-toggle]")?.addEventListener("click", toggleMobileMenu);
mobileMoreButton?.addEventListener("click", toggleMobileMenu);
document.querySelectorAll(".portal-nav[data-tools]").forEach(button=>button.addEventListener("click",closeMobileMenu));
document.querySelector("[data-staff-create]")?.addEventListener("click",()=>{
  closeMobileMenu();
  document.querySelector("[data-user-new]")?.click();
});
sidebarScrim?.addEventListener("click", closeMobileMenu);

document.querySelector("[data-refresh]")?.addEventListener("click", async (event) => {
  const button = event.currentTarget;
  if (button.disabled) return;
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  button.classList.add("is-spinning");
  try {
    if (state.currentModule === "dashboard") {
      await loadOverview({ notify: true });
      refreshStorage(true);
    } else if (state.currentModule === "tasks" || state.currentModule === "teams") {
      await worklog.reload({ notify: true });
    } else if (["estimate", "production", "office", "inventory"].includes(state.currentModule)) {
      const refreshed = await operations.reload(state.currentModule);
      if (refreshed) showToast("현재 업무를 새로 확인했습니다.");
    } else if (state.currentModule === "users") {
      document.querySelector("[data-user-refresh]")?.click();
    } else {
      showToast("현재 화면은 별도로 새로 불러올 자료가 없습니다.");
    }
  } catch (error) {
    if (error.status === 401) {
      setAuthState("login");
      showToast("보안 세션이 만료되었습니다.");
    } else {
      showToast("업무 현황을 새로 확인하지 못했습니다.");
    }
  } finally {
    button.classList.remove("is-spinning");
    button.disabled = false;
    button.removeAttribute("aria-busy");
  }
});

document.querySelector("[data-logout]")?.addEventListener("click", async () => {
  try {
    await fetchJson("/api/admin/logout", { method: "POST" });
  } catch {
    // The local state is cleared even if the network request fails.
  }
  state.overview = previewOverview;
  state.user = previewOverview.user;
  setAuthState("login");
  setAuthMode("login");
});

window.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (dialog?.open) dialog.close();
  closeMobileMenu();
});

initializeMobileApp();
initialize();

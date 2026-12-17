(()=>{
const $=id=>document.getElementById(id);
const today=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Seoul"}).format(new Date());
let key=location.hash.slice(1),session="";
let selected=today(),rows=[],draft=null,version=0,busy=false;
function store(name,value){
  try{
    if(value)sessionStorage.setItem(name,value);
    else sessionStorage.removeItem(name);
  }catch{}
}
if(key){
  history.replaceState(null,"",location.pathname);
  store("teamSession","");
  store("myTeam","");
}else{
  try{
    key=sessionStorage.getItem("myTeam")||"";
    session=sessionStorage.getItem("teamSession")||"";
  }catch{}
}
function notice(message,error=false){
  $("notice").textContent=message;
  $("notice").classList.toggle("error",error);
}
function showEntry(connected,message="",error=false){
  version++;
  if(!connected)key="";
  session="";rows=[];draft=null;
  store("myTeam",key);store("teamSession","");
  $("editor").close();$("form").reset();
  $("invite").value=$("pass").value="";
  if(!error||!connected)$("user").value="";
  $("name").textContent="시공팀 일정";
  delete document.body.dataset.teamColor;
  $("view").hidden=$("exit").hidden=$("retry").hidden=true;
  $("list").replaceChildren();$("grid").replaceChildren();
  $("access").hidden=!connected;
  $("connect").hidden=connected;
  $("remember-row").hidden=!key;
  notice(message,error);
}
async function request(body){
  const generation=version;
  const response=await fetch("/api/admin/worklog?calendar=external",{
    credentials:"same-origin",cache:"no-store",method:body?"POST":"GET",
    headers:{"X-SN-Session":session,"X-SN-Team":key,"X-SN-Calendar":"1","Content-Type":"application/json"},
    body:body?JSON.stringify(body):undefined
  });
  const data=await response.json();
  if(generation===version){
    if(response.status===403)showEntry(false,data.message,true);
    if(response.status===401)showEntry(true,data.message,true);
  }
  if(!data.ok)throw Error(data.message||"다시 확인하세요.");
  return data;
}
async function start(){
  $("retry").hidden=true;
  if(session)return refresh();
  const generation=++version;
  $("join").disabled=true;
  notice("팀 연결을 확인하는 중입니다.");
  try{
    const data=await request({action:"connection"});
    if(generation===version)showEntry(data.connected);
  }catch{
    if(generation!==version)return;
    notice("팀에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.",true);
    $("retry").hidden=false;
  }finally{$("join").disabled=false}
}
$("invite-form").onsubmit=e=>{
  e.preventDefault();
  try{
    const url=new URL($("invite").value.trim());
    if(url.origin!==location.origin||!["/team","/team/","/team.html"].includes(url.pathname)||
       !/^#[a-f0-9-]{36}\.[\w-]{43}$/.test(url.hash))throw Error();
    key=url.hash.slice(1);
    $("invite").value="";
    start();
  }catch{notice("에스앤에서 받은 초대 링크 전체를 붙여넣어 주세요.",true)}
};
$("retry").onclick=start;
function el(parent,tag,value){
  const n=document.createElement(tag);n.textContent=value;parent.append(n);return n;
}
const onDay=d=>rows.filter(r=>r.date<=d&&d<=r.endDate);
function draw(){
  const [year,m,d]=selected.split("-").map(Number),grid=$("grid"),list=$("list");
  $("month").textContent=year+"년 "+m+"월";$("selected").textContent=m+"월 "+d+"일";
  grid.replaceChildren();list.replaceChildren();
  for(const w of "일월화수목금토")el(grid,"small",w);
  for(let i=0;i<new Date(year,m-1,1).getDay();i++)el(grid,"span","");
  for(let i=1;i<=new Date(year,m,0).getDate();i++){
    const date=selected.slice(0,8)+String(i).padStart(2,"0");
    const b=el(grid,"button",i),n=onDay(date).length;
    b.setAttribute("aria-label",date+" 일정 "+n+"건");
    b.setAttribute("aria-pressed",String(date===selected));
    if(date===today())b.setAttribute("aria-current","date");
    el(b,"span",n?n+"건":"");b.onclick=()=>{selected=date;draw()};
  }
  for(const row of onDay(selected)){
    const a=el(list,"article",""),h=el(a,"header","");
    el(h,"h2",row.title);el(h,"button","수정").onclick=()=>edit(row);
    el(a,"small",row.date+(row.date===row.endDate?"":" ~ "+row.endDate));
    if(row.site)el(a,"p",row.site);if(row.note)el(a,"p",row.note);
  }
  if(!list.childElementCount)el(list,"p","이날은 등록된 일정이 없습니다.").id="empty";
}
async function refresh(){
  if(!session)return;
  const generation=++version;
  try{
    const data=await request();
    if(generation!==version)return;
    $("access").hidden=$("connect").hidden=$("retry").hidden=true;
    $("name").textContent=data.name;$("view").hidden=$("exit").hidden=false;
    if(data.color)document.body.dataset.teamColor=data.color;
    notice("");rows=data.entries;draw();
  }catch{
    if(generation===version){
      notice("일정을 불러오지 못했습니다. 다시 시도해 주세요.",true);
      $("retry").hidden=false;
    }
  }
}
function edit(row){
  draft=row;$("mode").textContent=row?"일정 수정":"일정 등록";
  $("cancel").hidden=!row;$("err").textContent="";
  for(const id of ["title","site","note"])$(id).value=row?.[id]||"";
  $("start").value=row?.date||selected;$("end").min=$("start").value;
  $("end").value=row?.endDate||selected;$("editor").showModal();
}
$("start").onchange=()=>{const old=$("end").min;$("end").min=$("start").value;
  if($("end").value===old||$("end").value<$("start").value)$("end").value=$("start").value};
async function save(cancel){
  if(busy||!session)return;
  if(cancel&&(!draft||!confirm("이 일정을 취소할까요? 에스앤 달력에서도 사라집니다.")))return;
  busy=true;version++;$("save").disabled=$("cancel").disabled=$("close").disabled=true;
  try{
    await request({action:cancel?"cancel":draft?"edit":"add",id:draft?.id,revision:draft?.revision,
      date:$("start").value,endDate:$("end").value,title:$("title").value,site:$("site").value,note:$("note").value});
    if(!cancel)selected=$("start").value;$("editor").close();await refresh();
  }catch(e){$("err").textContent=e.message+" 저장 내역을 확인하세요."}
  finally{busy=false;$("save").disabled=$("cancel").disabled=$("close").disabled=false}
}
$("form").onsubmit=e=>{e.preventDefault();save(false)};
$("cancel").onclick=()=>save(true);$("close").onclick=()=>$("editor").close();
$("editor").oncancel=e=>{if(busy)e.preventDefault()};
$("new").onclick=()=>edit(null);
$("exit").onclick=async()=>{
  showEntry(false);
  $("connect").hidden=true;
  await start();
  if(!$("retry").hidden||session)return;
  notice("로그아웃했습니다.");
};
$("sync").onclick=refresh;$("today").onclick=()=>{selected=today();draw()};
function step(delta){
  const [y,m]=selected.split("-").map(Number);
  selected=new Date(Date.UTC(y,m-1+delta,1)).toISOString().slice(0,10);draw();
}
$("prev").onclick=()=>step(-1);$("next").onclick=()=>step(1);
window.addEventListener("hashchange",()=>location.reload());
window.addEventListener("pageshow",event=>{if(event.persisted)location.reload()});
function poll(){
  if(!document.hidden&&session&&!busy)refresh();
}
document.addEventListener("visibilitychange",poll);
setInterval(poll,60000);
const disconnect=document.querySelectorAll("[data-disconnect]");
function lock(locked){
  busy=locked;
  $("enter").disabled=$("exit").disabled=locked;
  for(const button of disconnect)button.disabled=locked;
}
for(const button of disconnect)button.onclick=async()=>{
  if(busy||!confirm("이 브라우저의 팀 연결을 해제할까요? 다시 로그인하려면 초대 링크가 필요합니다."))return;
  lock(true);version++;
  try{
    await request({action:"forget"});
    showEntry(false,"이 브라우저에서 팀 연결을 해제했습니다.");
  }catch{notice("연결을 해제하지 못했습니다. 다시 시도해 주세요.",true)}
  finally{lock(false)}
};
$("login").onsubmit=async e=>{
  e.preventDefault();
  if(busy)return;
  lock(true);version++;
  notice("로그인하는 중입니다.");
  try{
    const data=await request({action:"login",name:$("user").value,password:$("pass").value,
      remember:!!key&&$("remember").checked});
    session=data.session;
    $("login").reset();$("access").hidden=true;
    store("teamSession",session);
    await refresh();
  }catch(err){notice(err.message,true)}
  finally{$("pass").value="";lock(false)}
};
start();
})();

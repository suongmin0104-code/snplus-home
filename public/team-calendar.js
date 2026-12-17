(()=>{
const $=id=>document.getElementById(id);
let session="",key=location.hash.slice(1);
if(key)history.replaceState(null,"",location.pathname);
try{if(key){sessionStorage.removeItem("teamSession");sessionStorage.setItem("myTeam",key)}else{key=sessionStorage.getItem("myTeam");session=sessionStorage.getItem("teamSession")||""}}catch{}
const today=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Seoul"}).format(new Date());
let selected=today(),rows=[],draft=null,version=0,busy=false;
function clear(message,keep=false){
  version++;if(!keep)key="";session="";$("login").hidden=!keep;$("pass").value="";rows=[];draft=null;
  try{sessionStorage.removeItem("teamSession");if(!keep)sessionStorage.removeItem("myTeam")}catch{}
  $("editor").close();$("form").reset();$("name").textContent="팀 일정";
  $("view").hidden=$("exit").hidden=true;$("list").replaceChildren();$("grid").replaceChildren();
  $("notice").textContent=message;
}
async function request(body){
  const response=await fetch("/api/admin/worklog?calendar=external",{credentials:"omit",cache:"no-store",
    method:body?"POST":"GET",headers:{"X-SN-Session":session,"X-SN-Team":key,"X-SN-Calendar":"1","Content-Type":"application/json"},
    body:body?JSON.stringify(body):undefined});
  const data=await response.json();
  if(response.status===401)clear(data.message,true);
  if(response.status===403)clear(data.message);
  if(!data.ok)throw Error(data.message||"다시 확인하세요.");
  return data;
}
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
  if(!key)return clear("에스앤에서 받은 팀 전용 링크로 열어 주세요.");
  const generation=++version;
  try{
    const data=await request();
    if(generation!==version)return;
    $("name").textContent=data.name;$("view").hidden=$("exit").hidden=false;
    $("notice").textContent="";rows=data.entries;draw();
  }catch(e){if(generation===version)$("notice").textContent="일정을 불러오지 못했습니다. 화면을 새로고침해 주세요."}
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
  if(busy||!key)return;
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
$("new").onclick=()=>edit(null);$("exit").onclick=()=>clear("로그아웃했습니다.",true);
$("sync").onclick=refresh;$("today").onclick=()=>{selected=today();draw()};
function step(delta){
  const [y,m]=selected.split("-").map(Number);
  selected=new Date(Date.UTC(y,m-1+delta,1)).toISOString().slice(0,10);draw();
}
$("prev").onclick=()=>step(-1);$("next").onclick=()=>step(1);
window.addEventListener("hashchange",()=>location.reload());
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&key&&session&&!busy)refresh()});
setInterval(()=>{if(!document.hidden&&key&&session&&!busy)refresh()},60000);
$("login").onsubmit=async e=>{
  e.preventDefault();$("enter").disabled=true;
  try{
    const data=await request({action:"login",name:$("user").value,password:$("pass").value});
    session=data.session;$("pass").value="";$("login").hidden=true;
    try{sessionStorage.setItem("teamSession",session)}catch{}
    await refresh();
  }catch(err){$("notice").textContent=err.message}
  finally{$("enter").disabled=false}
};
refresh();
})();

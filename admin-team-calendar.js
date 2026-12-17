export function setupTeamCalendar(fetchJson,update){
  const root=document.querySelector("#team-schedules");
  const select=root.querySelector("select"),status=root.querySelector("output");
  const manage=root.querySelector("details"),form=root.querySelector("form"),list=root.querySelector(".team-list");
  const url="/api/admin/worklog?calendar=staff";
  let sequence=0,snapshot="",busy=false,enabled=false,rows=[];
  const post=payload=>fetchJson(url,{method:"POST",headers:{"X-SN-Calendar":"1"},body:JSON.stringify(payload)});
  function button(parent,label,action){
    const b=document.createElement("button");b.type="button";b.textContent=label;
    b.className="secondary-button compact-button";b.onclick=action;parent.append(b);
  }
  async function change(payload){
    if(busy)return;
    if(payload.action==="disable"&&!confirm("이 팀의 기존 링크를 차단할까요? 작성한 일정은 보존됩니다."))return;
    if(payload.action==="rotate"&&!confirm("이 팀의 이전 링크가 무효가 됩니다. 새 링크를 발급할까요?"))return;
    busy=true;status.textContent="처리 중…";const generation=++sequence;
    try{
      const data=await post(payload);
      if(generation!==sequence)return;
      if(payload.action==="link"){
        const link=location.origin+"/team.html#"+data.key;
        try{await navigator.clipboard.writeText(link);status.textContent="링크 복사 완료 · 해당 팀에만 전달하세요."}
        catch{window.prompt("이 팀에만 보낼 전용 링크를 복사하세요.",link);status.textContent=""}
        return;
      }
      form.reset();await load();
    }catch(e){if(generation===sequence)status.textContent=e.message}
    finally{busy=false}
  }
  form.onsubmit=e=>{e.preventDefault();change({action:"create",name:form.elements.teamName.value.trim()})};
  function display(data){
    const current=select.value;
    select.replaceChildren(new Option("회사 + 전체 시공팀",""),new Option("회사 일정만","company"),
      new Option("외부 시공팀만","external"),...data.teams.map(t=>new Option(t.name,t.id)));
    select.value=current;if(select.selectedIndex<0)select.value="";
    manage.hidden=!data.manage;list.replaceChildren();
    if(data.manage)for(const team of data.teams){
      const line=document.createElement("div"),name=document.createElement("strong");
      name.textContent=team.name+(team.active?"":" · 차단됨");line.append(name);
      const act=action=>()=>change({id:team.id,action});
      if(team.active)button(line,"링크 복사",act("link"));
      button(line,team.active?"재발급":"링크 활성화",act("rotate"));
      if(team.active)button(line,"차단",act("disable"));
      list.append(line);
    }
    rows=data.entries.map(e=>({...e,title:e.teamName+" · "+e.title}));
    update();
  }
  async function load(){
    enabled=true;
    const n=++sequence;
    try{
      const data=await fetchJson(url);
      if(n!==sequence)return;
      const tag=JSON.stringify(data);
      if(tag!==snapshot){snapshot=tag;display(data)}
      status.textContent="시공팀 "+data.teams.length+"팀";
    }catch(e){if(n===sequence)status.textContent="시공팀 일정 조회 실패 · 새로고침해 주세요."}
  }
  function poll(){if(enabled&&!busy&&!document.hidden&&root.closest(".is-active"))load()}
  setInterval(poll,60000);document.addEventListener("visibilitychange",poll);
  select.onchange=()=>{
    if(!select.value||select.value==="company")return update();
    document.querySelector("#sn-filter").value="";
    document.querySelector("#project-select").value="";
    update();
  };
  return {load,company:()=>!select.value||select.value==="company",
    entries:()=>rows.filter(r=>!select.value||select.value==="external"||select.value===r.team),
    reset(){sequence++;enabled=false;rows=[];snapshot="";form.reset();manage.open=false;manage.hidden=true;
      list.replaceChildren();select.replaceChildren(new Option("회사 + 전체 시공팀",""));status.textContent=""}
  };
}

export function setupTeamCalendar(fetchJson,update,onUnauthorized){
  const root=document.querySelector("#team-schedules");
  const picker=root.querySelector(".team-picker"),panel=root.closest("[data-module-view]");
  const legend=panel.querySelector(".sn-team-key");
  const select=root.querySelector("select"),status=root.querySelector("output");
  const manage=root.querySelector("details"),form=root.querySelector("form"),list=root.querySelector(".team-list");
  const url="/api/admin/worklog?calendar=staff";
  let sequence=0,snapshot="",busy=false,enabled=false,rows=[];
  let dedicated=false,chosen="";
  function setMode(teamOnly){
    dedicated=teamOnly;
    panel.classList.toggle("teams-view",dedicated);
    const title=dedicated?"시공팀 일정":"현장 일정";
    document.getElementById("tasks-title").textContent=title;
    document.getElementById("calendar-kind").textContent=title;
    showChoice();
  }
  function showChoice(){
    for(const button of picker.children)button.setAttribute("aria-pressed",String(chosen===button.dataset.team));
    const filter=dedicated?chosen:select.value;
    for(const label of legend.children)label.hidden=!!filter&&filter!=="external"&&filter!==label.dataset.team;
    const color=select.selectedOptions[0]?.dataset.teamColor;
    if(color)select.dataset.teamColor=color;
    else delete select.dataset.teamColor;
  }
  function drawPicker(teams){
    if(!teams.some(team=>team.id===chosen))chosen="";
    picker.replaceChildren();
    legend.replaceChildren();
    for(const team of [{id:"",name:"전체"},...teams]){
      const tab=document.createElement("button");
      tab.type="button";
      tab.dataset.team=team.id;
      tab.textContent=team.name;
      if(team.color){
        tab.dataset.teamColor=team.color;
        const label=document.createElement("span");
        label.dataset.team=team.id;
        label.dataset.teamColor=team.color;
        label.textContent=team.name;
        legend.append(label);
      }
      tab.onclick=()=>{chosen=team.id;showChoice();update()};
      picker.append(tab);
    }
    showChoice();
  }
  const post=payload=>fetchJson(url,{method:"POST",headers:{"X-SN-Calendar":"1"},body:JSON.stringify(payload)});
  function button(parent,label,action){
    const b=document.createElement("button");b.type="button";b.textContent=label;
    b.className="secondary-button compact-button";b.onclick=action;parent.append(b);
    return b;
  }
  async function change(payload){
    if(busy)return;
    if(payload.action==="disable"&&!confirm("이 팀의 기존 링크를 차단할까요? 작성한 일정은 보존됩니다."))return;
    if(payload.action==="rotate"&&!confirm("이전 링크와 기기 연결이 해제됩니다. 새 링크를 발급할까요?"))return;
    busy=true;status.textContent="처리 중…";const generation=++sequence;
    try{
      const data=await post(payload);
      if(generation!==sequence)return;
      if(payload.action==="link"){
        const link=location.origin+"/team#"+data.key;
        try{await navigator.clipboard.writeText(link);status.textContent="링크 복사 완료 · 해당 팀에만 전달하세요."}
        catch{window.prompt("이 팀에만 보낼 전용 링크를 복사하세요.",link);status.textContent=""}
        return;
      }
      form.reset();snapshot="";await load();
    }catch(e){if(generation===sequence)status.textContent=e.message}
    finally{busy=false}
  }
  form.onsubmit=e=>{e.preventDefault();change({action:"create",name:form.elements.teamName.value.trim()})};
  function display(data){
    const current=select.value;
    const colors=["red","yellow","blue"];
    data.teams.sort((a,b)=>colors.indexOf(a.color)-colors.indexOf(b.color)||a.name.localeCompare(b.name,"ko"));
    const order=new Map(data.teams.map((t,index)=>[t.id,index]));
    select.replaceChildren(new Option("회사 + 전체 시공팀",""),new Option("회사 일정만","company"),
      new Option("외부 시공팀만","external"),...data.teams.map(t=>{
        const option=new Option(t.name,t.id);
        if(t.color)option.dataset.teamColor=t.color;
        return option;
      }));
    select.value=current;if(select.selectedIndex<0)select.value="";
    drawPicker(data.teams);
    manage.hidden=!data.manage;list.replaceChildren();
    if(data.manage&&data.teams.some(t=>t.active&&!t.configured)){
      const box=document.createElement("textarea");box.placeholder="초기 설정용 공개키 목록";
      list.append(box);
      button(list,"팀 로그인 설정 가져오기",async()=>{
        if(busy)return;
        busy=true;
        try{
          const keys=JSON.parse(box.value);
          for(const t of data.teams){
            const name=t.name.replace(/팀$/,"")||t.name;
            if(t.active&&!t.configured&&keys[name])await post({action:"setup",id:t.id,name,record:keys[name]});
          }
          await load();
        }catch(e){status.textContent=e.message}finally{busy=false}
      });
    }
    if(data.manage)for(const team of data.teams){
      const line=document.createElement("div"),name=document.createElement("strong");
      if(team.color)name.dataset.teamColor=team.color;
      name.textContent=team.name+(team.active?"":" · 차단됨");line.append(name);
      const act=action=>()=>change({id:team.id,action});
      if(team.active){
        const user=team.name.replace(/팀$/,"")||team.name;
        name.textContent+=team.configured?" · 로그인 설정 완료":" · 설정 필요";
        if(team.configured){
          const copy=button(line,"초대 링크 복사",act("link"));
          copy.className="primary-button compact-button";
          copy.setAttribute("aria-label",team.name+" 초대 링크 복사");
        }
        button(line,team.configured?"비밀번호 변경":"비밀번호 설정",()=>{
          const pass=document.createElement("input");pass.type="password";pass.inputMode="numeric";
          pass.autocomplete="new-password";pass.placeholder="휴대전화 번호";
          line.replaceChildren(name,pass);
          button(line,"저장",()=>{const password=pass.value;pass.value="";change({action:"setup",id:team.id,name:user,password})});
          button(line,"취소",()=>display(data));pass.focus();
        });
      }
      button(line,team.active?"재발급":"링크 활성화",act("rotate"));
      if(team.active)button(line,"차단",act("disable"));
      list.append(line);
    }
    rows=data.entries.map(e=>({...e,teamOrder:order.get(e.team),title:e.teamName+" · "+e.title}))
      .sort((a,b)=>a.teamOrder-b.teamOrder);
    update();
  }
  async function load(){
    enabled=true;
    const n=++sequence;
    if(!snapshot)status.textContent="시공팀 일정을 불러오는 중…";
    try{
      const data=await fetchJson(url);
      if(n!==sequence)return;
      const tag=JSON.stringify(data);
      if(tag!==snapshot){snapshot=tag;display(data)}
      status.textContent="시공팀 "+data.teams.length+"팀";
    }catch(e){
      if(n!==sequence)return;
      if(e.status===401)return onUnauthorized?.();
      status.textContent="시공팀 일정을 불러오지 못했습니다. 새로고침해 주세요.";
    }
  }
  function poll(){if(enabled&&!busy&&!document.hidden&&root.closest(".is-active"))load()}
  setInterval(poll,60000);document.addEventListener("visibilitychange",poll);
  select.onchange=()=>{
    showChoice();
    if(!select.value||select.value==="company")return update();
    document.querySelector("#sn-filter").value="";
    document.querySelector("#project-select").value="";
    update();
  };
  return {load,setMode,get dedicated(){return dedicated},get ready(){return !!snapshot},
    company:()=>!dedicated&&(!select.value||select.value==="company"),
    entries:()=>dedicated?rows.filter(r=>!chosen||chosen===r.team):
      rows.filter(r=>!select.value||select.value==="external"||select.value===r.team),
    reset(){sequence++;enabled=false;rows=[];snapshot="";form.reset();manage.open=false;manage.hidden=true;
      chosen="";picker.replaceChildren();legend.replaceChildren();list.replaceChildren();
      select.replaceChildren(new Option("회사 + 전체 시공팀",""));status.textContent="";setMode(false)}
  };
}

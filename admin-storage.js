let session=0,last=0,check=null;
export function refreshStorage(force=false){
 if(check&&(force||Date.now()-last>300000))check();
}
const url='/api/admin/storage';
const size=n=>n>=1e9?(n/1e9).toFixed(2)+' GB':n>=1e6?(n/1e6).toFixed(1)+' MB':Math.ceil(n/1000)+' KB';
const date=n=>new Date(n).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul'});
export function storagePanel(user){
 const root=document.getElementById('sn-storage'),version=++session;
 check=null;last=0;
 document.getElementById('sn-cost-warning')?.remove();
 root.replaceChildren();
 root.hidden=!(user?.role==='owner'||user?.canCreateStaff);
 if(root.hidden)return;
 root.innerHTML='<div class="vault-head"><h2>SN 저장공간</h2><button type="button">새로고침</button></div><div class="vault-summary"></div><p role="status">저장 용량 확인 중…</p><details><summary>현장별 사용량 · 백업 관리</summary><div class="vault-body"></div></details>';
 const [refresh,total,status,details,body]=['button','.vault-summary','[role=status]','details','.vault-body'].map(q=>root.querySelector(q));
 let busy=false,expanded=false;
 function el(parent,type,text){
  const node=document.createElement(type);node.textContent=text;parent.append(node);return node;
 }
 function button(parent,name,run){
  const b=el(parent,'button',name);b.type='button';b.onclick=run;return b;
 }
 function link(parent,name,day=''){
  const a=el(parent,'a',name);a.href=url+'?action=zip&day='+encodeURIComponent(day);a.download='';return a;
 }
 function draw(data){
  total.replaceChildren();
  last=Date.now();
  const ratio=data.estimate/data.limit;
  document.getElementById('sn-cost-warning')?.remove();
  if(ratio>=0.8){
   const warning=document.createElement('button');
   warning.type='button';warning.id='sn-cost-warning';
   warning.textContent='저장 비용 알림 · 월 보관료 추정액이 기준의 '+Math.floor(ratio*100)+'%입니다. 상세 보기';
   warning.setAttribute('role','alert');
   warning.onclick=()=>root.scrollIntoView({block:'center'});
   root.parentElement.prepend(warning);
  }
  el(total,'strong',size(data.total)+' 사용 중');
  el(total,'div','업무 '+size(data.work)+' · 백업·휴지통 '+size(data.archive)+' · 기타 '+size(Math.max(0,data.total-data.archive-data.work)));
  el(total,'div','월 보관료 추정 $'+data.estimate.toFixed(3)+' / 알림 기준 $'+data.limit);
  const meter=el(total,'progress','');meter.max=1;meter.value=Math.min(1,ratio);meter.setAttribute('aria-label','월 보관료 기준 대비');
  if(ratio>=0.8)el(total,'b',ratio>=1?'보관료 기준 초과 · 용량을 확인하세요':'보관료 기준의 80%에 도달했습니다');
  el(total,'small','저장소 전체 · 1GB당 월 $0.023 가정 · 전송료, 요청 비용, 기본료 제외');
  el(total,'div',data.snapshots.length?'최근 백업 '+data.snapshots[0]:'아직 완료된 백업이 없습니다.');
  if(!expanded)return;
  body.replaceChildren();
  el(body,'h3','SN 회사 · 사진 사용량');
  const sums=data.photos.reduce((a,b)=>[a[0]+b.count,a[1]+b.bytes],[0,0]);
  el(body,'strong',sums[0]+'장 · '+size(sums[1]));
  for(const group of data.photos){
   const line=el(body,'div','');line.className='vault-line';
   el(line,'span',group.name);el(line,'strong',group.count+'장 · '+size(group.bytes));
  }
  if(!data.owner)return;
  el(body,'h3','월 보관료 알림 기준');
  const form=el(body,'form','');const label=el(form,'label','미국 달러 ');
  const input=el(label,'input','');input.type='number';input.step='0.01';input.min='0.01';input.max='100000';input.required=true;input.value=data.limit;
  el(form,'button','저장').type='submit';
  form.onsubmit=e=>{e.preventDefault();load('limit&limit='+encodeURIComponent(input.value),'알림 기준을 저장했습니다.')};
  el(body,'small','기준의 80%부터 관리자 홈에 표시합니다. 결제 한도는 변경되지 않습니다.');
  el(body,'h3','회사 자료 내려받기');
  el(body,'p','사진 원본과 업무 기록(JSON)이 포함됩니다. 로그인 정보는 제외됩니다. 개인정보가 포함된 파일은 안전한 곳에 보관하세요.');
  link(body,'현재 업무 자료 ZIP 다운로드');
  el(body,'h3','매일 새벽 3시 10분 자동 백업');
  el(body,'p','같은 비공개 저장소 안에 일별 사본을 30일 보관합니다. 하루 한 번 완료된 사본은 유지됩니다.');
  button(body,'오늘 백업 확인 · 없으면 만들기',()=>load('backup','오늘 백업을 확인했습니다.'));
  for(const day of data.snapshots)link(body,day+' 백업 ZIP',day);
  el(body,'h3','휴지통 · 30일 보관');
  if(!data.removed.length)el(body,'p','복구할 자료가 없습니다.');
  for(const item of data.removed){
   const line=el(body,'div','');line.className='vault-line';
   el(line,'span',item.title+' · '+date(item.time)+' 삭제 · '+new Date(item.until).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})+'까지');
   button(line,'복구',()=>{if(confirm(item.title+' 자료를 원래 위치에 복구할까요?'))load('restore&id='+encodeURIComponent(item.id),'복구했습니다. 해당 메뉴에서 새로고침하세요.')});
  }
 }
 async function request(path,post=false){
  const res=await fetch(url+path,{cache:'no-store',...(post?{method:'POST',headers:{'X-SN-Vault':'1'}}:{})});
  const data=await res.json();
  if(!res.ok)throw Error(data.message||'관리자 로그인 상태를 확인하세요.');
  return data;
 }
 async function load(action='',message=''){
  if(busy||version!==session)return;
  busy=true;refresh.disabled=true;status.textContent=action?'작업 중…':'사용량 확인 중…';
  body.inert=true;
  try{
   if(action)await request('?action='+action,true);
   if(version!==session)return;
   expanded=details.open;
   const data=await request(expanded?'?details=1':'');
   if(version!==session)return;
   draw(data);status.textContent=message;
  }catch(e){status.textContent=e.message||'다시 시도하세요.'}
  finally{
   busy=false;refresh.disabled=false;body.inert=false;
   if(details.open&&!expanded&&version===session){expanded=true;load()}
  }
 }
 details.ontoggle=()=>{if(details.open&&!expanded)load()};
 check=()=>load();refresh.onclick=check;
 load();
}

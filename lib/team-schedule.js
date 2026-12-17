import {promisify} from "node:util";
import {scrypt,createPrivateKey,createPublicKey,randomBytes,randomUUID, createHmac, timingSafeEqual, createHash} from "node:crypto";
import {list, get, put} from "@vercel/blob";
import {readJsonBody, sendJson, getAdminConfig, isAdminConfigured} from "./admin-auth.js";
import {mapLimited, listedRecord} from "./portal-records.js";

const directory="sn-team-access/v1/";
const events="sn-field-v2/team-calendar/";
const idOK=id=>typeof id==="string"&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id);
const text=(v,n)=>typeof v==="string"?v.trim().slice(0,n):"";
const date=v=>typeof v==="string"&&/^20\d\d-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const accessPath=id=>directory+id+".json";
// The first 32 bits of the permanent team ID keep colors independent of
// list order, filters, and invitation or password changes.
const palette=["yellow","blue","red"];
const teamColor=id=>palette[parseInt(id.slice(0,8),16)%palette.length];
const sign=(team,secret)=>createHmac("sha256",secret).update("sn-team-v1/"+team.id+"/"+team.version).digest("base64url");
const save=(path,row,etag)=>put(path,JSON.stringify(row),{access:"private",contentType:"application/json",
  addRandomSuffix:false,allowOverwrite:!!etag,...(etag?{ifMatch:etag}:{})});
async function read(path){
  const file=await get(path,{access:"private",useCache:false});
  if(!file?.stream)return null;
  return {row:await new Response(file.stream).json(),etag:file.blob?.etag};
}
async function rows(prefix){
  let cursor;const all=[];
  do{
    const page=await list({prefix,limit:1000,cursor});
    all.push(...page.blobs);cursor=page.hasMore?page.cursor:undefined;
  }while(cursor);
  return (await mapLimited(all,blob=>listedRecord(blob,async()=> (await read(blob.pathname))?.row))).filter(Boolean);
}
const publicEvent=({id,date,endDate,title,site,note,revision})=>({id,date,endDate,title,site,note,revision});
const bad=(res,message,status=400)=>sendJson(res,status,{ok:false,message});
const ok=(res,data)=>sendJson(res,200,{ok:true,...data});
const validPost=req=>req.method==="POST"&&/^application\/json\b/i.test(req.headers["content-type"]||"")&&req.headers["x-sn-calendar"]==="1";

const derive=promisify(scrypt), attempts=new Map();
const username=t=>t.name.replace(/팀$/,"")||t.name;
const phone=v=>typeof v==="string"?v.replace(/[-\s]/g,""):"";
async function publicKey(number,salt){
  const seed=await derive(number,Buffer.from(salt,"hex"),32,{N:32768,r:8,p:3,maxmem:134217728});
  const key=createPrivateKey({format:"der",type:"pkcs8",key:Buffer.concat([Buffer.from("302e020100300506032b657004220420","hex"),seed])});
  return createPublicKey(key).export({format:"der",type:"spki"}).subarray(-32).toString("hex");
}
const mac=(secret,...parts)=>createHmac("sha256",secret).update(JSON.stringify(parts)).digest("hex");
const equal=(a,b)=>typeof a==="string"&&/^[a-f0-9]{64}$/.test(a)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
export async function staffCalendar(req,res,auth){
  const manage=auth.user.role==="owner"||auth.user.canCreateStaff===true;
  if(req.method==="GET"){
    const [teams,items]=await Promise.all([rows(directory),rows(events)]);
    const names=new Map(teams.map(t=>[t.id,t.name]));
    return ok(res,{manage,teams:teams.map(t=>({id:t.id,name:t.name,color:teamColor(t.id),active:t.active,configured:!!t.login})),
      entries:items.filter(e=>!e.cancelled&&names.has(e.team)).map(e=>({...publicEvent(e),team:e.team,
        teamName:names.get(e.team),teamColor:teamColor(e.team)}))});
  }
  if(!manage||!validPost(req))return bad(res,"관리자 권한이 필요합니다.",403);
  const {action,id,name,password,record}=await readJsonBody(req);
  if(action==="create"){
    const label=text(name,32);
    if(!label||label!==name||/[\x00-\x1f]/.test(label))return bad(res,"팀 이름을 확인하세요.");
    const key=createHash("sha256").update(label.normalize("NFC").replace(/\s/g,"")).digest("hex").slice(0,32);
    const uid=[key.slice(0,8),key.slice(8,12),key.slice(12,16),key.slice(16,20),key.slice(20)].join("-");
    if(await read(accessPath(uid)))return bad(res,"이미 등록된 팀입니다.",409);
    await save(accessPath(uid),{id:uid,name:label,active:true,version:randomUUID()});
    return ok(res,{});
  }
  if(!idOK(id))return bad(res,"팀을 확인하세요.");
  const current=await read(accessPath(id));
  if(!current||current.row.id!==id)return bad(res,"팀을 찾을 수 없습니다.",404);
  const team=current.row;
  if(action==="setup"&&current.etag&&team.active&&name===username(team)){
    let salt,key;
    if(typeof record==="string"&&/^[a-f0-9]{32}\.[a-f0-9]{64}$/.test(record)&&!team.login){
      [salt,key]=record.split(".");
    }else{
      if(!/^010\d{8}$/.test(phone(password)))return bad(res,"휴대전화 번호를 확인하세요.");
      salt=randomBytes(16).toString("hex");key=await publicKey(phone(password),salt);
    }
    const login={salt,check:mac(auth.config.sessionSecret,"check",id,salt,key),revision:randomUUID()};
    await save(accessPath(id),{...team,login},current.etag);
    return ok(res,{});
  }
  if(action==="link"&&team.active)return ok(res,{key:id+"."+sign(team,auth.config.sessionSecret)});
  if(!["rotate","disable"].includes(action)||!current.etag)return bad(res,"팀 상태를 다시 확인하세요.");
  await save(accessPath(id),{...team,active:action==="rotate",version:randomUUID()},current.etag);
  return ok(res,{});
}

// A remembered browser replaces only the invitation. It never grants calendar access.
const deviceCookie="__Secure-sn_team_device";
const deviceLifetime=90*24*3600;
function saveDevice(res,value){
  res.setHeader("Set-Cookie",deviceCookie+"="+value+"; Path=/api/admin/worklog; Max-Age="+
    (value?deviceLifetime:0)+"; Secure; HttpOnly; SameSite=Strict");
}
function readDevice(req){
  const pair=(req.headers.cookie||"").split(";").map(s=>s.trim()).find(s=>s.startsWith(deviceCookie+"="));
  return pair?.slice(deviceCookie.length+1)||"";
}
const deviceProof=(team,secret,expires)=>mac(secret,"team-device",team.id,team.version,team.login.revision,expires);

// This branch never uses an employee cookie or accepts a caller-selected team.
export async function externalCalendar(req,res){
  const config=getAdminConfig();
  const b=validPost(req)?await readJsonBody(req):{};
  if(b.action==="forget"){
    saveDevice(res,"");
    return ok(res,{});
  }
  const raw=req.headers["x-sn-team"];
  const deny=()=>b.action==="connection"&&!raw
    ?ok(res,{connected:false})
    :bad(res,"팀 연결을 확인할 수 없습니다. 에스앤에서 받은 최신 초대 링크를 열어 주세요.",403);
  if(!isAdminConfigured(config))return deny();
  const credential=raw||readDevice(req);
  if(typeof credential!=="string")return deny();
  const [id,proof,expires]=credential.split(".");
  if(!idOK(id))return deny();
  if(raw){
    if(!/^[\da-f-]{36}\.[\w-]{43}$/.test(raw))return deny();
  }else if(!/^[\da-f-]{36}\.[a-f0-9]{64}\.\d{13}$/.test(credential)||Number(expires)<=Date.now())return deny();
  const team=(await read(accessPath(id)))?.row;
  if(!team?.active||team.id!==id)return deny();
  const login=team.login,secret=config.sessionSecret;
  if(raw){
    if(!timingSafeEqual(Buffer.from(proof),Buffer.from(sign(team,secret))))return deny();
  }else if(!login||!equal(proof,deviceProof(team,secret,expires)))return deny();
  if(!login)return bad(res,"에스앤에 로그인 설정을 요청하세요.",401);
  if(b.action==="connection")return ok(res,{connected:true});
  const session=until=>mac(secret,"session",id,team.version,login.revision,until);
  if(b.action==="login"){
    const now=Date.now();
    let limit=attempts.get(id);
    if(!limit||now>=limit.until)attempts.set(id,limit={count:0,until:now+60000});
    if(++limit.count>6)return bad(res,"1분 후 다시 시도하세요.",429);
    const number=phone(b.password);
    if(text(b.name,64)!==username(team)||!/^010\d{8}$/.test(number)||
      !equal(login.check,mac(secret,"check",id,login.salt,await publicKey(number,login.salt))))
      return bad(res,"아이디와 비밀번호를 확인하세요.",401);
    attempts.delete(id);
    if(raw&&b.remember===true){
      const expires=String(Date.now()+deviceLifetime*1000);
      saveDevice(res,id+"."+deviceProof(team,secret,expires)+"."+expires);
    }else if(raw&&b.remember===false&&readDevice(req)){
      saveDevice(res,"");
    }
    const until=String(now+8*3600000);
    return ok(res,{session:until+"."+session(until)});
  }
  const token=req.headers["x-sn-session"]||"";
  if(!/^\d{13}\.[a-f0-9]{64}$/.test(token)||Number(token.slice(0,13))<=Date.now()||
    !equal(token.slice(14),session(token.slice(0,13))))return bad(res,"팀 아이디와 비밀번호로 로그인하세요.",401);
  const prefix=events+id+"/";
  if(req.method==="GET"){
    const records=await rows(prefix);
    return ok(res,{name:team.name,color:teamColor(id),entries:records.filter(r=>r.team===id&&!r.cancelled).map(publicEvent)});
  }
  if(!validPost(req))return bad(res,"지원하지 않는 요청입니다.",405);

  if(!["add","edit","cancel"].includes(b.action))return bad(res,"작업을 확인하세요.");
  const eventId=b.action==="add"?randomUUID():b.id;
  if(!idOK(eventId))return bad(res,"일정을 확인하세요.");
  const path=prefix+eventId+".json";
  const prev=b.action==="add"?null:await read(path);
  if(b.action!=="add"&&(!prev?.etag||prev.row.team!==id||prev.row.cancelled||prev.row.revision!==b.revision))
    return bad(res,"변경된 일정입니다. 새로고침 후 확인하세요.",409);
  let row;
  if(b.action==="cancel")row={...prev.row,cancelled:true};
  else {
    if(!date(b.date)||!date(b.endDate)||b.date>b.endDate||!text(b.title,90))return bad(res,"작업명과 기간을 확인하세요.");
    row={id:eventId,team:id,date:b.date,endDate:b.endDate,title:text(b.title,90),site:text(b.site,120),note:text(b.note,800)};
  }
  row.revision=randomUUID();row.updatedAt=new Date().toISOString();
  await save(path,row,prev?.etag);
  return ok(res,{});
}

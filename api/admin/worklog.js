import { fieldRecords, dailyIndex, dailyCounts, hasLogs } from "../../lib/field-records.js";
import { canJoin, matchDays, joinWorkday } from "../../lib/join-workday.js";
import { deleteWorklog, listWorklogs, saveWorklog, summarizeWorklogs } from "../../lib/worklog-store.js";
import { readJsonBody, requireAdmin, sendJson } from "../../lib/admin-auth.js";

function errorMessage(error) {
  if (error?.message === "WORKLOG_LINK_CONFLICT") return "합쳐졌거나 변경된 일정입니다. 새로고침 후 다시 확인해 주세요.";
  if (error?.message === "WORKLOG_JOINED_DAY") return "영수증이 있는 병합일은 일정에서 제외할 수 없습니다.";
  if (error?.message === "WORKLOG_TITLE_REQUIRED") return "일정 제목을 입력해 주세요.";
  if (error?.message === "WORKLOG_DATE_INVALID") return "올바른 날짜를 선택해 주세요.";
  if (error?.message === "WORKLOG_ID_INVALID") return "삭제할 업무일지 정보가 올바르지 않습니다.";
  if (error?.message === "REQUEST_BODY_TOO_LARGE") return "업무일지 내용이 너무 깁니다.";
  return "업무일지를 처리하지 못했습니다.";
}

export default async function handler(req, res) {
  const auth = await requireAdmin(req, res, req.query?.field==="dispatch"?"inventory":"worklog");
  if (!auth) return;

  try {
    if(req.query?.field)return await fieldRecords(req,res,auth);
    if (req.method === "GET") {
      const [entries, counts] = await Promise.all([
        listWorklogs(),
        dailyCounts().catch(() => { console.warn("DAILY_COUNT_FAILED"); return new Map(); })
      ]);
      await dailyIndex(entries,counts);
      if(canJoin(auth.user)) {
        const matches=matchDays(entries,counts);
        for(const entry of entries)if(matches.has(entry.id))entry.joinTarget=matches.get(entry.id);
      }
      const summary=summarizeWorklogs(entries);
      summary.photos+=entries.reduce((n,e)=>n+(e.dailyPhotos||0),0);
      return sendJson(res,200,{ok:true,entries,summary});
    }

    if (req.method === "POST") {
      const payload = await readJsonBody(req);
      if(payload.action==="joinWorkday"){
        if(!canJoin(auth.user)||req.headers["x-sn-workday"]!=="join"||
           !/^application\/json\b/i.test(req.headers["content-type"]||""))
          return sendJson(res,403,{ok:false,message:"관리자만 일정을 합칠 수 있습니다."});
        return sendJson(res,200,await joinWorkday(payload,auth.user));
      }
      const entry = await saveWorklog(payload, auth.user.id);
      return sendJson(res, 200, { ok: true, entry });
    }

    if (req.method === "DELETE") {
      const id = String(req.query?.id ?? "").trim();
      if(await hasLogs(id))return sendJson(res,409,{ok:false,message:"작업 기록이나 영수증이 있는 일정은 삭제할 수 없습니다."});
      await deleteWorklog(id);
      return sendJson(res, 200, { ok: true });
    }

    res.setHeader("Allow", "GET, POST, DELETE");
    return sendJson(res, 405, { ok: false, message: "Method Not Allowed" });
  } catch (error) {
    console.error("ADMIN_WORKLOG_FAILED", error?.message ?? error);
    return sendJson(res, 400, { ok: false, message: errorMessage(error) });
  }
}

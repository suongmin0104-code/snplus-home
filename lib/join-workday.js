import { get, list, put } from "@vercel/blob";
import { createHash } from "node:crypto";
import { JOIN_ROOT, worklogLinks } from "./worklog-links.js";
import { isWorklogId, readWorklog, listWorklogs } from "./worklog-store.js";
import { dailyCounts } from "./field-records.js";
import { mapLimited } from "./portal-records.js";

const compact = text => String(text || "").normalize("NFC").replace(/\s/g, "");
const client = item => compact(item.directClient || item.site);
const changed = () => { throw Error("WORKLOG_LINK_CONFLICT"); };
// Maintenance window for a single approved pair only. Do not publish customer data.
const approvedPair = "9cbc6f65b0369ba80518a76fe8756f45ae878854950a428edbf414f82778c64d";
const inScope = (from, to) => createHash("sha256").update(from+"."+to).digest("hex") === approvedPair;

export function canJoin(user) {
  return user.status === "active" && (user.role === "owner" || user.canCreateStaff === true);
}

// Only a single, otherwise independent day inside a matching excluded date.
// Never auto-merge schedules based on their titles.
export function matchDays(entries, counts) {
  const candidates = new Map();
  const dependencies = new Set(entries.map(e => e.beforeId).filter(Boolean));
  const periods = entries.filter(e => !e.joinedDay && e.date < e.endDate && e.excludedDates?.length);
  for (const day of entries) {
    if (day.joinedDay || (day.endDate && day.endDate !== day.date) || day.excludedDates?.includes(day.date) ||
        !day.title || !client(day) || day.beforeId || dependencies.has(day.id) || day.photos?.length ||
        counts.has(day.id) || !isWorklogId(day.id)) continue;
    const targets = periods.filter(p => p.id !== day.id && p.date <= day.date && day.date <= p.endDate &&
      p.excludedDates.includes(day.date) && compact(p.title) === compact(day.title) &&
      client(p) === client(day) && (!day.prime || day.prime === p.prime) &&
      (!day.projectId || day.projectId === p.projectId) && (!day.phase || day.phase === p.phase));
    if (targets.length === 1 && inScope(day.id,targets[0].id)) candidates.set(day.id, targets[0].id);
  }
  return candidates;
}

async function checkReferences(id, date) {
  let count = 0;
  for (const prefix of ["admin-receipts/v1/", "sn-field-v2/logs/order/"]) {
    let cursor;
    do {
      const page = await list({prefix, cursor, limit: 1000});
      if (prefix.startsWith("admin-")) {
        for (const file of page.blobs) {
          const [, , day, site] = file.pathname.split("/");
          if (site !== id) continue;
          if (day !== date) changed();
          count++;
        }
      } else {
        await mapLimited(page.blobs, async file => {
          const record = await get(file.pathname, {access:"private",useCache:false});
          if (!record?.stream || (await new Response(record.stream).json()).entry === id) changed();
        });
      }
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
  }
  if (!count) changed();
  return count;
}

export async function joinWorkday(request, user) {
  const {source, target, sourceVersion, targetVersion} = request;
  if (!canJoin(user) || typeof source !== "string" || typeof target !== "string" ||
      !isWorklogId(source) || !isWorklogId(target) || source === target || !inScope(source,target)) changed();
  const [entries, counts] = await Promise.all([listWorklogs(),dailyCounts()]);
  if (matchDays(entries, counts).get(source) !== target) changed();
  const day = entries.find(e => e.id === source);
  const period = entries.find(e => e.id === target);
  if (!sourceVersion || !targetVersion || day.updatedAt !== sourceVersion || period.updatedAt !== targetVersion) changed();
  const receipts = await checkReferences(source,day.date);
  const [a,b,links,logs] = await Promise.all([
    readWorklog(source), readWorklog(target), worklogLinks(),
    list({prefix:"sn-field-v2/logs/daily/"+source+"/",limit:1})
  ]);
  if (!a || !b || a.updatedAt !== sourceVersion || b.updatedAt !== targetVersion || logs.blobs.length ||
      links.joined.has(source) || links.joined.has(target) || matchDays([a,b],new Map()).get(source) !== target) changed();
  const date = a.date;
  const note = a.description || "";
  const description = [b.description, note && "[" + date + "] " + note].filter(Boolean).join("\n");
  if (description.length > 5000) changed();
  const now = new Date().toISOString();
  const combined = {
    ...b, description,
    excludedDates: b.excludedDates.filter(d => d !== date),
    workersByDay: {...b.workersByDay, [date]: a.workersByDay?.[date] ?? a.workers ?? ""},
    joinedDay: {date, note, at:now, by:user.id, source, sourceVersion, targetVersion},
    updatedAt: now, updatedBy:user.id
  };
  // A single create, with no overwrites or deletes. Retries cannot duplicate receipts.
  await put(JOIN_ROOT + source + "." + target + ".json", JSON.stringify(combined), {
    access:"private", contentType:"application/json", addRandomSuffix:false, allowOverwrite:false
  });
  return {ok:true,receipts};
}

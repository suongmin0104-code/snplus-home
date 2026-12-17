import {recycle} from "./sn-vault.js";
import { ENTRY_ROOT, indexWorklogs, worklogLinks } from "./worklog-links.js";
import {listedRecord, mapLimited} from "./portal-records.js";
function firstWork(e,from=e.date,to=e.endDate||e.date){
  let d=from>e.date?from:e.date;
  const end=to<(e.endDate||e.date)?to:(e.endDate||e.date);
  const skip=new Set(e.excludedDates);
  while(d<=end){
    if(!skip.has(d))return d;
    if(d===end)break;
    d=new Date(Date.parse(d)+86400000).toISOString().slice(0,10);
  }
  return "";
}
import { randomUUID } from "node:crypto";

import { del, get, list, put } from "@vercel/blob";

export const WORKLOG_ENTRY_PREFIX = ENTRY_ROOT;
export const WORKLOG_PHOTO_PREFIX = "admin-worklog/photos/";

const ID_PATTERN = /^[A-Za-z0-9_-]{8,80}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const CATEGORY_VALUES = new Set(["field", "delivery", "inspection", "office", "other"]);
const PHOTO_PATTERN = /^admin-worklog\/photos\/[A-Za-z0-9_-]{8,80}\/[A-Za-z0-9-]+\.(?:jpg|png|webp)$/;

function cleanText(value, maximumLength) {
  return String(value ?? "").replace(/\u0000/g, "").trim().slice(0, maximumLength);
}

function validDate(value) {
  if (!DATE_PATTERN.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

async function streamToText(stream) {
  const chunks = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

function normalizePhoto(photo, entryId) {
  const path = cleanText(photo?.path, 300);
  if (!PHOTO_PATTERN.test(path) || !path.startsWith(`${WORKLOG_PHOTO_PREFIX}${entryId}/`)) {
    return null;
  }

  const contentType = cleanText(photo?.contentType, 50);
  if (!["image/jpeg", "image/png", "image/webp"].includes(contentType)) {
    return null;
  }

  return {
    id: cleanText(photo?.id, 80) || path.split("/").pop().split(".")[0],
    path,
    name: cleanText(photo?.name, 120) || "현장사진",
    contentType,
    size: Number.isFinite(Number(photo?.size)) ? Math.max(0, Math.round(Number(photo.size))) : 0,
    uploadedAt: cleanText(photo?.uploadedAt, 40) || new Date().toISOString()
  };
}

export function normalizeWorklog(input, existing = null, actorId = "") {
  const proposedId = cleanText(input?.id, 80);
  const id = ID_PATTERN.test(proposedId) ? proposedId : randomUUID();
  const title = cleanText(input?.title, 120);
  const date = cleanText(input?.date, 10);

  if (!title) {
    throw new Error("WORKLOG_TITLE_REQUIRED");
  }
  const endDate = cleanText(input?.endDate ?? existing?.endDate,10) || date;
  if (!validDate(date) || !validDate(endDate) || endDate < date) {
    throw new Error("WORKLOG_DATE_INVALID");
  }

  const raw=input?.excludedDates??existing?.excludedDates??[];
  if(!Array.isArray(raw)||raw.some(d=>typeof d!=="string"||!validDate(d)))throw new Error("WORKLOG_DATE_INVALID");
  const excludedDates=[...new Set(raw.filter(d=>date<=d&&d<=endDate))].sort();
  if(!firstWork({date,endDate,excludedDates}))throw new Error("WORKLOG_DATE_INVALID");
  const edit=input?.rosterEdit;
  const workers=cleanText(existing&&edit?.base!==true?existing.workers:input?.workers,200);
  const workersByDay={...(existing?.workersByDay||{})};
  if(edit?.daily===true){
    const d=edit.day;
    if(typeof d!=="string"||!validDate(d)||d<date||d>endDate||excludedDates.includes(d))throw new Error("WORKLOG_DATE_INVALID");
    const value=cleanText(edit.value,200);
    if(value===workers)delete workersByDay[d];
    else workersByDay[d]=value;
  }
  const now = new Date().toISOString();
  const photos = Array.isArray(input?.photos)
    ? input.photos.map((photo) => normalizePhoto(photo, id)).filter(Boolean).slice(0, 6)
    : [];

  return {
    id,
    title,
    date,
    ...(existing?.joinedDay ? {joinedDay: existing.joinedDay} : {}),
    endDate, excludedDates,
    projectId: isWorklogId(input?.projectId??existing?.projectId)?(input?.projectId??existing.projectId):"",
    projectName: cleanText(input?.projectName??existing?.projectName,100),
    phase: cleanText(input?.phase??existing?.phase,30),
    progress: cleanText(input?.progress??existing?.progress,20),
    beforeId: cleanText(input?.beforeId??existing?.beforeId,80),
    directClient: cleanText(input?.directClient ?? existing?.directClient,100),
    prime: cleanText(input?.prime ?? existing?.prime,100),
    category: CATEGORY_VALUES.has(input?.category) ? input.category : "field",
    site: cleanText(input?.site, 160),
    workers, workersByDay,
    description: cleanText(input?.description, 5000),
    photos,
    createdAt: existing?.createdAt || now,
    createdBy: existing?.createdBy || actorId,
    updatedAt: now,
    updatedBy: actorId
  };
}

export function isWorklogId(value) {
  return ID_PATTERN.test(String(value ?? ""));
}

export function isWorklogPhotoPath(value) {
  return PHOTO_PATTERN.test(String(value ?? ""));
}

async function readPath(path) {
  if (!path) return null;
  const result = await get(path, { access: "private", useCache: false });
  if (!result?.stream) return null;

  try {
    return JSON.parse(await streamToText(result.stream));
  } catch {
    return null;
  }
}

export async function readWorklog(id) {
  if (!isWorklogId(id)) return null;
  return readPath((await worklogLinks()).path(id));
}

export async function listWorklogs(onlyIds = null) {
  const blobs = [];
  let cursor;

  do {
    const result = await list({ prefix: WORKLOG_ENTRY_PREFIX, limit: 1000, cursor });
    blobs.push(...result.blobs);
    cursor = result.hasMore ? result.cursor : undefined;
  } while (cursor);

  const links = indexWorklogs(blobs);
  const entries = await mapLimited(blobs, async blob => {
    const id = links.activeId(blob.pathname);
    if (!id || (onlyIds && !onlyIds.has(id))) return null;
    const record = await listedRecord(blob, () => readPath(blob.pathname));
    if (links.joined.has(id) && record?.id !== id) throw Error("WORKLOG_LINK_CONFLICT");
    return record;
  }, 40);

  return entries
    .filter(Boolean)
    .sort((left, right) => `${left.date} ${left.title}`.localeCompare(`${right.date} ${right.title}`, "ko"));
}

export async function saveWorklog(input, actorId = "") {
  const requestedId = cleanText(input?.id, 80);
  const links = await worklogLinks();
  if (links.canonical(requestedId) !== requestedId) throw Error("WORKLOG_LINK_CONFLICT");
  const existing = isWorklogId(requestedId) ? await readPath(links.path(requestedId)) : null;
  if (links.joined.has(requestedId) && (!existing || input.revision !== existing.updatedAt)) {
    throw Error("WORKLOG_LINK_CONFLICT");
  }
  const entry = normalizeWorklog(input, existing, actorId);
  if (entry.joinedDay && !firstWork(entry,entry.joinedDay.date,entry.joinedDay.date)) {
    throw Error("WORKLOG_JOINED_DAY");
  }

  await put(links.path(entry.id), JSON.stringify(entry), {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "application/json",
    cacheControlMaxAge: 60
  });

  const retainedPaths = new Set(entry.photos.map((photo) => photo.path));
  const removedPaths = (existing?.photos ?? [])
    .map((photo) => photo.path)
    .filter((path) => isWorklogPhotoPath(path) && !retainedPaths.has(path));
  if (removedPaths.length) {
    await recycle(removedPaths);
  }

  return entry;
}

export async function deleteWorklog(id) {
  if (!isWorklogId(id)) {
    throw new Error("WORKLOG_ID_INVALID");
  }

  const links = await worklogLinks();
  if (!links.path(id) || links.joined.has(id)) throw Error("WORKLOG_LINK_CONFLICT");
  const existing = await readPath(links.path(id));
  const paths = [links.path(id), ...(existing?.photos ?? []).map((photo) => photo.path).filter(isWorklogPhotoPath)];
  await recycle(paths);
}

export function summarizeWorklogs(entries, today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" })) {
  const month = today.slice(0, 7);

  return {
    total: entries.length,
    today: entries.filter((entry) => firstWork(entry,today,today)).length,
    month: entries.filter((entry) => firstWork(entry,month+"-01",month+"-31")).length,
    photos: entries.reduce((total, entry) => total + (entry.photos?.length || 0), 0)
  };
}

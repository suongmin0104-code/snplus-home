import {recycle} from "./sn-vault.js";
import {listedRecord, mapLimited} from "./portal-records.js";
import { randomUUID } from "node:crypto";

import { del, get, list, put } from "@vercel/blob";

const TENANT_KEY = "snplus";
const ROOT_PREFIX = `admin-operations/${TENANT_KEY}/`;
export const ESTIMATE_PREFIX = `${ROOT_PREFIX}estimates/`;
export const ESTIMATE_PDF_PREFIX = `${ROOT_PREFIX}estimate-pdfs/`;
export const PRODUCTION_PREFIX = `${ROOT_PREFIX}production/`;
export const OFFICE_PREFIX = `${ROOT_PREFIX}office/`;
export const INVENTORY_PREFIX = `${ROOT_PREFIX}inventory/`;
export const INVENTORY_MOVEMENT_PREFIX = `${ROOT_PREFIX}inventory-movements/`;
export const INVENTORY_PHOTO_PREFIX = `${ROOT_PREFIX}inventory-photos/`;

const ID_PATTERN = /^[A-Za-z0-9_-]{8,80}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MOVEMENT_TYPES = new Set(["in", "out"]);
const PHOTO_PATTERN = /^admin-operations\/snplus\/inventory-photos\/[A-Za-z0-9_-]{8,80}\/[A-Za-z0-9-]+\.(?:jpg|png|webp)$/;

function cleanText(value, maximumLength) {
  return String(value ?? "").replace(/\u0000/g, "").trim().slice(0, maximumLength);
}

function validDate(value) {
  if (!DATE_PATTERN.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function positiveNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.round(number * 1000) / 1000) : fallback;
}

function makeId(value) {
  const proposed = cleanText(value, 80);
  return ID_PATTERN.test(proposed) ? proposed : randomUUID();
}

function itemPath(prefix, id) {
  return `${prefix}${id}.json`;
}

async function streamToText(stream) {
  const chunks = [];
  for await (const chunk of stream) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}

async function readEntry(prefix, id) {
  if (!ID_PATTERN.test(String(id ?? ""))) return null;
  const result = await get(itemPath(prefix, id), { access: "private", useCache: false });
  if (!result?.stream) return null;
  try {
    return JSON.parse(await streamToText(result.stream));
  } catch {
    return null;
  }
}

async function listEntries(prefix, limit = 1000) {
  const blobs = [];
  let cursor;
  do {
    const result = await list({ prefix, limit: 1000, cursor });
    blobs.push(...result.blobs);
    cursor = result.hasMore ? result.cursor : undefined;
  } while (cursor && blobs.length < limit);

  const entries = await mapLimited(blobs.slice(0, limit), blob => {
    const id = blob.pathname.slice(prefix.length).replace(/\.json$/, "");
    return listedRecord(blob, () => readEntry(prefix, id));
  });
  return entries.filter(Boolean);
}

async function writeEntry(prefix, entry) {
  await put(itemPath(prefix, entry.id), JSON.stringify(entry), {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "application/json",
    cacheControlMaxAge: 60
  });
  return entry;
}

function auditFields(existing, actorId) {
  const now = new Date().toISOString();
  return {
    createdAt: existing?.createdAt || now,
    createdBy: existing?.createdBy || cleanText(actorId, 40),
    updatedAt: now,
    updatedBy: cleanText(actorId, 40)
  };
}

function cleanEstimateDocument(input, existing, id) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return existing ?? null;
  const vatMode = ["separate", "included", "exempt"].includes(input.vatMode) ? input.vatMode : "separate";
  const items = (Array.isArray(input.items) ? input.items : []).slice(0, 60).map((item) => ({
    item: cleanText(item?.item, 160),
    specification: cleanText(item?.specification, 160),
    unit: cleanText(item?.unit, 30),
    quantity: cleanText(item?.quantity, 40),
    unitPrice: cleanText(item?.unitPrice, 40),
    note: cleanText(item?.note, 200)
  }));
  return {
    type: "estimate",
    estimateId: id,
    date: cleanText(input.date, 10),
    client: cleanText(input.client, 120),
    project: cleanText(input.project, 140),
    documentNumber: cleanText(input.documentNumber, 100),
    vatMode,
    managerName: cleanText(input.managerName, 60),
    managerTitle: cleanText(input.managerTitle, 60),
    managerPhone: cleanText(input.managerPhone, 30),
    notes: cleanText(input.notes, 3000),
    items
  };
}

export function isOperationId(value) {
  return ID_PATTERN.test(String(value ?? ""));
}

export function estimatePdfPath(id) {
  return isOperationId(id) ? `${ESTIMATE_PDF_PREFIX}${id}.pdf` : "";
}

export function isInventoryPhotoPath(value) {
  return PHOTO_PATTERN.test(String(value ?? ""));
}

export async function listEstimates() {
  return (await listEntries(ESTIMATE_PREFIX)).sort((left, right) => `${left.date}${left.title}`.localeCompare(`${right.date}${right.title}`, "ko"));
}

export async function saveEstimate(input, actorId = "") {
  const id = makeId(input?.id);
  const existing = await readEntry(ESTIMATE_PREFIX, id);
  const title = cleanText(input?.title, 140);
  const date = cleanText(input?.date, 10);
  if (!title) throw new Error("ESTIMATE_TITLE_REQUIRED");
  if (!validDate(date)) throw new Error("OPERATION_DATE_INVALID");

  return writeEntry(ESTIMATE_PREFIX, {
    id,
    tenantId: TENANT_KEY,
    title,
    date,
    clientName: cleanText(input?.clientName, 120),
    contactName: cleanText(input?.contactName, 60),
    contactPhone: cleanText(input?.contactPhone, 30),
    memo: cleanText(input?.memo ?? existing?.memo, 3000),
    documentNumber: cleanText(input?.documentNumber ?? existing?.documentNumber, 100),
    supplyAmount: positiveNumber(input?.supplyAmount, existing?.supplyAmount ?? 0),
    vatAmount: positiveNumber(input?.vatAmount, existing?.vatAmount ?? 0),
    totalAmount: positiveNumber(input?.totalAmount, existing?.totalAmount ?? 0),
    itemCount: positiveNumber(input?.itemCount, existing?.itemCount ?? 0),
    source: input?.source === "document-editor" ? "document-editor" : (existing?.source || "manual"),
    document: cleanEstimateDocument(input?.document, existing?.document, id),
    ...(existing?.documentFile ? { documentFile: existing.documentFile } : {}),
    ...auditFields(existing, actorId)
  });
}

export async function saveEstimatePdf(id, content, filename, actorId = "") {
  if (!isOperationId(id)) throw new Error("OPERATION_ID_INVALID");
  const existing = await readEntry(ESTIMATE_PREFIX, id);
  if (!existing?.document) throw new Error("ESTIMATE_NOT_FOUND");
  const body = Buffer.isBuffer(content) ? content : Buffer.from(content);
  const path = estimatePdfPath(id);
  const name = cleanText(filename, 120).replace(/\.pdf$/i, "") || `견적서_${existing.documentNumber || id}`;
  const uploadedAt = new Date().toISOString();

  await put(path, body, {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "application/pdf",
    cacheControlMaxAge: 60
  });

  const documentFile = {
    path,
    name: `${name}.pdf`,
    contentType: "application/pdf",
    size: body.length,
    uploadedAt
  };
  const entry = {
    ...existing,
    documentFile,
    ...auditFields(existing, actorId)
  };
  await writeEntry(ESTIMATE_PREFIX, entry);
  return { entry, documentFile };
}

export async function readEstimatePdf(id) {
  if (!isOperationId(id)) throw new Error("OPERATION_ID_INVALID");
  const entry = await readEntry(ESTIMATE_PREFIX, id);
  const path = String(entry?.documentFile?.path ?? "");
  if (!entry || path !== estimatePdfPath(id)) return null;
  const result = await get(path, { access: "private", useCache: false });
  if (!result?.stream) return null;
  return { entry, documentFile: entry.documentFile, blob: result.blob, stream: result.stream };
}

export async function deleteEstimate(id) {
  if (!isOperationId(id)) throw new Error("OPERATION_ID_INVALID");
  await recycle([itemPath(ESTIMATE_PREFIX, id), estimatePdfPath(id)]);
}

export function summarizeEstimates(entries) {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });
  return {
    total: entries.length,
    today: entries.filter((entry) => entry.date === today).length,
    month: entries.filter((entry) => entry.date?.startsWith(today.slice(0, 7))).length
  };
}

async function calendarEntries(prefix) {
  return (await listEntries(prefix, Infinity)).sort((a,b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title,"ko"));
}

export const listProduction = () => calendarEntries(PRODUCTION_PREFIX);
export const listOffice = () => calendarEntries(OFFICE_PREFIX);

// Use the original production records for both the calendar and the full list.
// The office calendar has its own private prefix, even for matching IDs.
async function calendarRecord(prefix, id, revision) {
  const file = await get(itemPath(prefix,id), { access: "private", useCache: false });
  const existing = file ? JSON.parse(await streamToText(file.stream)) : null;
  if (revision !== undefined && (existing?.updatedAt || "") !== revision) throw Error("CALENDAR_CONFLICT");
  if (file && !file.blob?.etag) throw Error("CALENDAR_CONFLICT");
  return { existing, etag: file?.blob?.etag };
}

async function saveCalendarEntry(prefix, input, actorId) {
  const factory = prefix === PRODUCTION_PREFIX;
  const id = makeId(input?.id);
  const title = cleanText(input?.title, 140);
  const date = String(input?.date || "");
  if (!title) throw new Error(factory ? "PRODUCTION_TITLE_REQUIRED" : "OFFICE_TITLE_REQUIRED");
  if (!validDate(date)) throw new Error("OPERATION_DATE_INVALID");
  const { existing, etag } = await calendarRecord(prefix, id, input.revision);
  const endDate = input.endDate === undefined && existing?.endDate > existing?.date
    ? existing.endDate : String(input.endDate || date);
  if (!validDate(endDate) || endDate < date) throw new Error("CALENDAR_END_INVALID");
  const time = cleanText(input.time, 8);
  if (!factory && time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw Error("OFFICE_TIME_INVALID");
  const fields = factory ? {
    drawingNumber: cleanText(input.drawingNumber, 100),
    shipped: Boolean(input.shipped),
    shippedAt: input.shipped ? (existing?.shippedAt || new Date().toISOString()) : null
  } : {
    category: cleanText(input.category, 30) || "일반 업무",
    location: cleanText(input.location, 140),
    time,
    done: Boolean(input.done)
  };
  const entry = {
    id, tenantId: TENANT_KEY, title, date, endDate, ...fields,
    workers: cleanText(input?.workers, 160),
    memo: cleanText(input?.memo, 3000),
    ...auditFields(existing, actorId)
  };
  // The browser returns updatedAt as its revision, even for rapid successive edits.
  if (Date.parse(existing?.updatedAt) >= Date.parse(entry.updatedAt)) {
    entry.updatedAt = new Date(Date.parse(existing.updatedAt) + 1).toISOString();
  }
  const path = itemPath(prefix,id);
  try {
    await put(path, JSON.stringify(entry), {
      access:"private", addRandomSuffix:false, contentType:"application/json",
      cacheControlMaxAge:60, allowOverwrite:!!etag, ...(etag ? {ifMatch:etag} : {})
    });
  } catch (error) {
    const latest = await calendarRecord(prefix,id);
    if (latest.etag !== etag) throw Error("CALENDAR_CONFLICT");
    throw error;
  }
  return entry;
}

export const saveProduction = (input, actorId = "") => saveCalendarEntry(PRODUCTION_PREFIX,input,actorId);
export const saveOffice = (input, actorId = "") => saveCalendarEntry(OFFICE_PREFIX,input,actorId);

async function removeCalendarEntry(prefix,id,revision) {
  if (!isOperationId(id)) throw new Error("OPERATION_ID_INVALID");
  const { existing, etag } = await calendarRecord(prefix,id,revision);
  if (!existing) throw Error("CALENDAR_CONFLICT");
  await recycle(itemPath(prefix,id), etag);
}

export const deleteProduction = (id,revision) => removeCalendarEntry(PRODUCTION_PREFIX,id,revision);
export const deleteOffice = (id,revision) => removeCalendarEntry(OFFICE_PREFIX,id,revision);

export function summarizeProduction(entries) {
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
  return {
    total: entries.length,
    today: entries.filter((entry) => entry.date <= today && today <= (entry.endDate || entry.date)).length,
    waiting: entries.filter((entry) => !entry.shipped).length,
    shipped: entries.filter((entry) => entry.shipped).length
  };
}

function normalizeInventoryPhoto(photo, itemId) {
  const path = cleanText(photo?.path, 320);
  if (!PHOTO_PATTERN.test(path) || !path.startsWith(`${INVENTORY_PHOTO_PREFIX}${itemId}/`)) return null;
  const contentType = cleanText(photo?.contentType, 50);
  if (!["image/jpeg", "image/png", "image/webp"].includes(contentType)) return null;
  return {
    id: cleanText(photo?.id, 80) || path.split("/").pop().split(".")[0],
    path,
    name: cleanText(photo?.name, 120) || "제품사진",
    contentType,
    size: positiveNumber(photo?.size),
    uploadedAt: cleanText(photo?.uploadedAt, 40) || new Date().toISOString()
  };
}

export async function listInventory() {
  return (await listEntries(INVENTORY_PREFIX)).sort((left, right) => left.name.localeCompare(right.name, "ko"));
}

export async function listInventoryMovements() {
  return (await listEntries(INVENTORY_MOVEMENT_PREFIX, 2000)).sort((left, right) => right.createdAt.localeCompare(left.createdAt));
}

export function summarizeDeletedInventoryMovements(movements, today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" })) {
  const currentMonth = String(today).slice(0, 7);
  const entries = Array.isArray(movements) ? movements : [];
  return {
    total: entries.length,
    monthIn: entries.filter((movement) => movement.type === "in" && movement.createdAt?.startsWith(currentMonth)).length,
    monthOut: entries.filter((movement) => movement.type === "out" && movement.createdAt?.startsWith(currentMonth)).length
  };
}

export function calculateInventoryQuantity(currentValue, movementType, quantityValue) {
  const type = MOVEMENT_TYPES.has(movementType) ? movementType : "";
  const quantity = positiveNumber(quantityValue);
  const previousQuantity = positiveNumber(currentValue);
  if (!type || quantity <= 0) throw new Error("INVENTORY_MOVEMENT_INVALID");
  if (type === "out" && quantity > previousQuantity) throw new Error("INVENTORY_QUANTITY_SHORT");
  return {
    type,
    quantity,
    previousQuantity,
    nextQuantity: positiveNumber(type === "in" ? previousQuantity + quantity : previousQuantity - quantity)
  };
}

export async function saveInventory(input, actorId = "") {
  const id = makeId(input?.id);
  const existing = await readEntry(INVENTORY_PREFIX, id);
  const name = cleanText(input?.name, 120);
  if (!name) throw new Error("INVENTORY_NAME_REQUIRED");
  const photo = input?.photo ? normalizeInventoryPhoto(input.photo, id) : null;
  const entry = {
    id,
    tenantId: TENANT_KEY,
    name,
    spec: cleanText(input?.spec, 160),
    quantity: existing ? positiveNumber(existing.quantity) : positiveNumber(input?.quantity),
    unit: cleanText(input?.unit, 20) || "개",
    location: cleanText(input?.location, 120),
    photo,
    memo: cleanText(input?.memo, 2000),
    ...auditFields(existing, actorId)
  };
  await writeEntry(INVENTORY_PREFIX, entry);
  if (existing?.photo?.path && existing.photo.path !== photo?.path && isInventoryPhotoPath(existing.photo.path)) {
    await recycle(existing.photo.path);
  }
  return entry;
}

export async function moveInventory(input, actorId = "") {
  const itemId = cleanText(input?.itemId, 80);
  const item = await readEntry(INVENTORY_PREFIX, itemId);
  if (!item) throw new Error("INVENTORY_NOT_FOUND");
  const { type, quantity, previousQuantity, nextQuantity } = calculateInventoryQuantity(
    item.quantity,
    input?.movementType,
    input?.quantity
  );
  const movement = {
    id: randomUUID(),
    tenantId: TENANT_KEY,
    itemId,
    itemName: item.name,
    type,
    quantity,
    unit: item.unit,
    previousQuantity,
    nextQuantity,
    note: cleanText(input?.note, 500),
    createdAt: new Date().toISOString(),
    createdBy: cleanText(actorId, 40)
  };

  await writeEntry(INVENTORY_MOVEMENT_PREFIX, movement);
  await writeEntry(INVENTORY_PREFIX, {
    ...item,
    quantity: nextQuantity,
    updatedAt: movement.createdAt,
    updatedBy: cleanText(actorId, 40)
  });
  return { item: { ...item, quantity: nextQuantity, updatedAt: movement.createdAt, updatedBy: cleanText(actorId, 40) }, movement };
}

export async function deleteInventory(id) {
  if (!isOperationId(id)) throw new Error("OPERATION_ID_INVALID");
  const item = await readEntry(INVENTORY_PREFIX, id);
  const movements = (await listInventoryMovements()).filter((movement) => movement.itemId === id);
  const paths = [itemPath(INVENTORY_PREFIX, id), ...movements.map((movement) => itemPath(INVENTORY_MOVEMENT_PREFIX, movement.id))];
  if (item?.photo?.path && isInventoryPhotoPath(item.photo.path)) paths.push(item.photo.path);
  await recycle(paths);
  return { deletedMovements: summarizeDeletedInventoryMovements(movements) };
}

export function summarizeInventory(items, movements) {
  const currentMonth = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" }).slice(0, 7);
  return {
    items: items.length,
    totalQuantity: items.reduce((sum, item) => sum + positiveNumber(item.quantity), 0),
    monthIn: movements.filter((movement) => movement.type === "in" && movement.createdAt.startsWith(currentMonth)).length,
    monthOut: movements.filter((movement) => movement.type === "out" && movement.createdAt.startsWith(currentMonth)).length
  };
}
